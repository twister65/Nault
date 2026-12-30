'use strict';

// Cryptographic compatibility checks for Nault's use of nanocurrency-web.
// Public upstream test vectors only: never use these keys for real funds.
const test = require('node:test');
const assert = require('node:assert/strict');
const { wallet, tools, block } = require('nanocurrency-web');
const lock = require('../package-lock.json');

const bip39Seed = '0dc285fde768f7ff29b66ce7252d56ed92fe003b605907f7a4f683c3dc8586d34a914d3c71fc099bb38ee4a59e5b081a3497b7a323e90cc68f67b5837690310c';
const expectedAccount0 = {
  privateKey: '3be4fc2ef3f3b7374e6fc4fb6e7bb153f8a2998b3b3dab50853eabe128024143',
  publicKey: '5b65b0e8173ee0802c2c3e6c9080d1a16b06de1176c938a924f58670904e82c4',
  address: 'nano_1pu7p5n3ghq1i1p4rhmek41f5add1uh34xpb94nkbxe8g4a6x1p69emk8y1d',
};

test('derive the same Nano BIP39 account 0 as Nault did before the dependency upgrade', () => {
  const accounts = wallet.accounts(bip39Seed, 0, 0);
  assert.equal(accounts.length, 1);
  for (const [field, expected] of Object.entries(expectedAccount0)) {
    assert.equal(accounts[0][field], expected);
  }
});

test('derive an unchanged higher-index Nano BIP39 account', () => {
  const accounts = wallet.accounts(bip39Seed, 14, 14);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].accountIndex, 14);
  assert.equal(accounts[0].privateKey, '5f12e37c64daf2501c6a6a20614fd8d977fed65b5b5f0b045ec997f2ed2f53ca');
  assert.equal(accounts[0].publicKey, 'f93a61018e07825a095e8cf7bdce9242e9c12c5c41a55de597a2be93fa41306b');
});

test('verify and reject a state block signature through Nault\'s verification API', () => {
  const sendBlock = block.send({
    walletBalanceRaw: '5618869000000000000000000000000',
    fromAddress: expectedAccount0.address,
    toAddress: 'nano_1q3hqecaw15cjt7thbtxu3pbzr1eihtzzpzxguoc37bj1wc5ffoh7w74gi6p',
    representativeAddress: 'nano_1stofnrxuz3cai7ze75o174bpm7scwj9jn3nxsn8ntzg784jf1gzn1jjdkou',
    frontier: '92BA74A7D6DC7557F3EDA95ADC6341D51AC777A0A6FF0688A5C492AB2B2CB40D',
    amountRaw: '2000000000000000000000000000000',
  }, expectedAccount0.privateKey);
  assert.equal(tools.verifyBlock(expectedAccount0.publicKey, sendBlock), true);
  assert.equal(tools.verifyBlock(expectedAccount0.publicKey, {...sendBlock, balance: '0'}), false);
});

test('production dependency graph contains no crypto-js 3.1.9-1', () => {
  assert.equal(lock.packages['node_modules/nanocurrency-web'].version, '2.0.0');
  assert.ok(!lock.packages['node_modules/nanocurrency-web/node_modules/crypto-js']);
  assert.ok(!lock.dependencies['nanocurrency-web'].requires['crypto-js']);
  for (const [path, metadata] of Object.entries(lock.packages)) {
    if (path.endsWith('/crypto-js')) assert.notEqual(metadata.version, '3.1.9-1', path);
  }
});


// The temporary upstream compatibility patch must be narrowly scoped,
// idempotent and reject a changed/ambiguous dependency instead of guessing.
test('replace only the pinned dynamic Node crypto loader and reject drift', () => {
  const { patchSource } = require('./prepare-nanocurrency-web-compat.cjs');
  const before = "const nodeCrypto = eval('require')('crypto');";
  const after = 'const nodeCrypto = process.getBuiltinModule("node:crypto");';
  assert.equal(patchSource(before), after);
  assert.equal(patchSource(after), after);
  assert.throws(() => patchSource(before + before), /Unexpected/);
  assert.throws(() => patchSource('const nodeCrypto = otherLoader();'), /Unexpected/);
  const installed = require('node:fs').readFileSync(require.resolve('nanocurrency-web'), 'utf8');
  assert.ok(installed.includes('process.getBuiltinModule("node:crypto")'));
  assert.equal(patchSource(installed), installed);
});

function withDynamicCodeDisabled(code) {
  require('node:child_process').execFileSync(process.execPath, [
    '--disallow-code-generation-from-strings', '-e', code
  ], { cwd: require('node:path').resolve(__dirname, '..'), stdio: 'pipe' });
}

test('wallet generation prefers Web Crypto and never invokes the Node fallback when available', () => {
  withDynamicCodeDisabled(
    "const assert = require('node:assert/strict');" +
    "const { wallet } = require('nanocurrency-web');" +
    "const entropy = '5a'.repeat(32);" +
    "let calls = 0;" +
    "Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {" +
    "getRandomValues(array) { calls++; return array.fill(0x5a); } }});" +
    "process.getBuiltinModule = () => { throw new Error('Node fallback must not be used'); };" +
    "assert.deepEqual(wallet.generateLegacy(), wallet.generateLegacy(entropy));" +
    "assert.deepEqual(wallet.generate(), wallet.generate(entropy));" +
    "assert.equal(calls, 2);"
  );
});

test('native Node crypto fallback works with dynamic code generation disabled', () => {
  withDynamicCodeDisabled(
    "const assert = require('node:assert/strict');" +
    "const { wallet } = require('nanocurrency-web');" +
    "Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });" +
    "const nativeGet = process.getBuiltinModule.bind(process);" +
    "let calls = 0;" +
    "process.getBuiltinModule = id => { assert.equal(id, 'node:crypto'); calls++; return nativeGet(id); };" +
    "const generated = wallet.generateLegacy();" +
    "assert.match(generated.seed, /^[0-9a-f]{64}$/i);" +
    "assert.equal(calls, 1);"
  );
});

test('browser-like runtime fails closed without secure entropy', () => {
  withDynamicCodeDisabled(
    "const assert = require('node:assert/strict');" +
    "const { wallet } = require('nanocurrency-web');" +
    "Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });" +
    "const nativeProcess = globalThis.process;" +
    "try { globalThis.process = { browser: true, env: {}, version: [] };" +
    "assert.throws(() => wallet.generateLegacy(), /Secure random entropy/);" +
    "assert.throws(() => wallet.generate(), /Secure random entropy/);" +
    "} finally { globalThis.process = nativeProcess; }"
  );
});

test('removed GPL nanocurrency from both lockfile representations and the installed tree', () => {
  const hasOldPackage = value => value && typeof value === 'object' &&
    (Object.prototype.hasOwnProperty.call(value, 'nanocurrency') || Object.values(value).some(hasOldPackage));
  assert.equal(hasOldPackage(require('../package.json')), false);
  assert.equal(hasOldPackage(lock), false);
  for (const path of Object.keys(lock.packages)) assert.doesNotMatch(path, /(?:^|\/)node_modules\/nanocurrency(?:\/|$)/);
  assert.ok(!lock.packages['node_modules/hash-wasm']);
  assert.ok(!lock.dependencies['hash-wasm']);
  assert.ok(!require('../package.json').dependencies['hash-wasm']);
  assert.throws(() => require.resolve('hash-wasm'), {code: 'MODULE_NOT_FOUND'});
  assert.throws(() => require.resolve('nanocurrency'), {code: 'MODULE_NOT_FOUND'});
});

test('Nault validators, legacy keys, state hashes and independent CPU work verification', async (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const temp = fs.mkdtempSync(path.join(root, '.nano-compat-'));
  const originalWindow = global.window;
  const originalNacl = global.nacl;
  try {
    // Compile the actual application helpers with the pinned Angular build tool.
    // Use the same Nano-specific signing script as index.html.
    require('esbuild').buildSync({
      absWorkingDir: root,
      entryPoints: ['src/app/services/util.service.ts', 'src/app/services/nano-work.ts', 'src/app/services/nano-pow-wasm.ts'],
      bundle: true, platform: 'node', format: 'cjs', outExtension: {'.js': '.cjs'},
      outdir: temp, packages: 'external',
    });
    global.window = global;
    Object.assign(global, require('blakejs'));
    require('../src/assets/lib/tweetnacl/nacl.js');
    const util = new (require(path.join(temp, 'util.service.cjs')).UtilService)();
    const {generateNanoWork, validateNanoWork} = require(path.join(temp, 'nano-work.cjs'));
    const {loadNanoPowWasm} = require(path.join(temp, 'nano-pow-wasm.cjs'));
    // Known public zero-seed fixture, never fund this address.
    const seed = '0'.repeat(64);
    const secret = util.account.deriveSecretKey(seed, 0);
    assert.equal(secret, '9F0E444C69F77A49BD0BE89DB92C38FE713E0963165CCA12FAF5712D7657120F');
    assert.equal(util.account.deriveSecretKey(seed, 0xffffffff), '7FD49E2BC5FB13ADD7CA976B0C83F982EA2D9C73C0586F8870CB833F7D18691D');
    const publicKey = util.account.derivePublicKey(secret);
    assert.equal(publicKey, 'C008B814A7D269A1FA3C6528B19201A24D797912DB9996FF02A1FF356E45552B');
    const address = util.account.deriveAddress(publicKey);
    assert.equal(address, 'nano_3i1aq1cchnmbn9x5rsbap8b15akfh7wj7pwskuzi7ahz8oq6cobd99d4r3b7');
    assert.equal(util.account.isValidAccount(address), true);
    assert.equal(util.account.isValidAccount(address.replace('nano_', 'xrb_')), true);
    for (const invalid of [address.slice(0, -1) + '1', address + '\n', address.toUpperCase(), null]) {
      assert.equal(util.account.isValidAccount(invalid), false);
    }
    const max = '340282366920938463463374607431768211455';
    for (const valid of ['0', '1', max]) assert.equal(util.account.isValidAmount(valid), true);
    for (const invalid of ['00', '01', '-1', '1.0', '1e2', '1\n', '1\u2028', '', '340282366920938463463374607431768211456', null, 1]) {
      assert.equal(util.account.isValidAmount(invalid), false);
    }
    for (const index of [0, 1, 0xffffffff]) assert.equal(util.nano.isValidIndex(index), true);
    for (const index of [-1, 0x100000000, 1.5, '1', null]) assert.equal(util.nano.isValidIndex(index), false);
    for (const [validate, length] of [[util.nano.isValidSeed, 64], [util.nano.isValidHash, 64], [util.nano.isValidSignature, 128], [util.nano.isValidWork, 16]]) {
      assert.equal(validate('a'.repeat(length)), true);
      assert.equal(validate('a'.repeat(length - 1) + '\n'), false);
      assert.equal(validate('g'.repeat(length)), false);
    }
    assert.equal(tools.convert('1', 'RAW', 'NANO'), '0.000000000000000000000000000001');
    assert.equal(util.nano.mnanoToRaw('0.000000000000000000000000000001').toFixed(), '1');
    const state = {account: address, previous: seed, representative: address, balance: '1', link: 'A'.repeat(64)};
    const hash = util.nano.hashStateBlockHex(state);
    assert.equal(hash, '2576D42E8E165DAEE7F27B6B18A14B4EAE3631D42FE48A64E43395AF34DCCF2C');
    const keyPair = util.account.generateAccountKeyPair(util.hex.toUint8(secret));
    const signature = util.hex.fromUint8(global.nacl.sign.detached(util.hex.toUint8(hash), keyPair.secretKey, false));
    assert.equal(signature, '9528CAF1E5C8BE96C0020709AFB259BF83DC7EDDC09FC0E0D04A62DFADBA45801875AE2F1DC79AE792F08AB116D9C0807159625B2EAABF63964D55F4C3A6D60B');
    assert.equal(tools.verifyBlock(publicKey, {...state, signature, work: '0'.repeat(16)}), true);
    assert.equal(tools.verifyBlock(publicKey, {...state, balance: '2', signature, work: '0'.repeat(16)}), false);
    assert.throws(() => util.nano.hashStateBlockHex({...state, balance: '1.5'}), /Invalid state block/);
    // Open, receive and send block payloads for the sweep path. These golden
    // hashes/signatures were captured from the previous library in isolation.
    for (const [balance, previous, link, expectedHash, expectedSignature] of [
      ['1', null, 'A'.repeat(64), hash, signature],
      ['2', 'B'.repeat(64), 'A'.repeat(64), '2FCD375CAE697BBB8EBD6B4A22462DF557C25AE7D495FD90472A18893FB154C6', 'D3D8D4F9B82A0A25240BC4DAD0C06E7A81B8897FA339FB7009892D34DDD77BDDF2C7E55A5AB68701A0338C54D2E6884767918DE21FD91FE4FDA6B867FE548708'],
      ['0', 'B'.repeat(64), '0'.repeat(64), '3EC7A66DBBE60143466A8034FF5C5B38256C15434DB1382D73FE88A846FD1449', '36088021F57204BF8BB1BCCBE1B1586CAE3C03BAADA3147FB9B31F4F39A951A2250E5EFB5A3C0E73ECD34C62303A13466E0E2E7D4D352DA90006392928FFD104'],
    ]) {
      const prepared = util.nano.prepareSweepBlock(secret, balance, previous, address, link, '0'.repeat(16));
      assert.equal(prepared.hash, expectedHash);
      assert.equal(prepared.block.previous, previous ?? seed);
      assert.equal(prepared.block.link_as_account, util.account.deriveAddress(link));
      assert.equal(prepared.block.account, address);
      assert.equal(prepared.block.type, 'state');
      prepared.block.signature = util.hex.fromUint8(global.nacl.sign.detached(util.hex.toUint8(prepared.hash), prepared.keyPair.secretKey, prepared.keyPair.expanded));
      assert.equal(prepared.block.signature, expectedSignature);
      assert.equal(tools.verifyBlock(publicKey, prepared.block), true);
    }

    const zeroWork = '0'.repeat(16);
    assert.equal(validateNanoWork(seed, 'd60fba25f7d14965', zeroWork), true);
    assert.equal(validateNanoWork(seed, 'd60fba25f7d14966', zeroWork), false);
    assert.equal(validateNanoWork(seed, 'fffff00000000000', '000000000013e343'), true);
    assert.equal(validateNanoWork(seed, 'fffffff800000000', '000000000013e343'), false);
    assert.throws(() => validateNanoWork(seed, 'fffffffffffffff\n', zeroWork));
    const wasm = await loadNanoPowWasm();
    // Independently check the exact output word for many fixed, nonzero inputs.
    const {createHash} = require('node:crypto');
    const {blake2b} = require('blakejs');
    for (let i = 0; i < 256; i++) {
      const input = Buffer.concat([
        createHash('sha256').update('nonce-' + i).digest().subarray(0, 8),
        createHash('sha256').update('root-' + i).digest(),
      ]);
      const words = [0, 8, 16, 24, 32].map(n => input.readBigUInt64LE(n));
      const expected = Buffer.from(blake2b(input, undefined, 8)).readBigUInt64LE();
      assert.equal(BigInt.asUintN(64, wasm.difficulty(...words)), expected);
      const [hit, found] = wasm.search(...words.slice(1), words[0], 1n, expected, 1);
      assert.equal(found, 1, 'equality must satisfy threshold');
      assert.equal(BigInt.asUintN(64, hit), words[0]);
      if (expected !== 0xffffffffffffffffn) {
        const [next, failed] = wasm.search(...words.slice(1), words[0], 1n, expected + 1n, 1);
        assert.equal(failed, 0, 'threshold one above digest must reject');
        assert.equal(BigInt.asUintN(64, next), BigInt.asUintN(64, words[0] + 1n));
      }
    }
    const [knownNonce, knownFound] = wasm.search(0n, 0n, 0n, 0n, 0n, 1n, 0xfffff00000000000n, 2000000);
    assert.deepEqual([knownNonce, knownFound], [0x13e343n, 1], 'same first valid work as former library');
    // No false positive on unsigned thresholds and no skipped nonce across uint64 wrap.
    assert.deepEqual(wasm.search(0n, 0n, 0n, 0n, -1n, 1n, 0xd000000000000000n, 2), [0n, 1]);
    for (let i = 0; i < 3; i++) {
      const work = generateNanoWork(seed, 'fff0000000000000', i, 3, wasm.search);
      assert.equal(BigInt('0x' + work) % 4n, BigInt(i));
      assert.equal(validateNanoWork(seed, 'fff0000000000000', work), true);
    }
    // A fixed entropy fixture isolates partition assignment; check stride boundaries
    // and independently verify the Wasm search budget wraps to the same partition.
    const randomBytes = t.mock.method(global.crypto, 'getRandomValues', array => array.fill(0xff));
    try {
      for (const workerCount of [1, 2, 3, 255, 256, 257, 32768, 32769, 65536]) {
        const stride = BigInt(2 ** Math.ceil(Math.log2(workerCount)));
        for (const workerIndex of new Set([0, workerCount - 1])) {
          const index = BigInt(workerIndex);
          const initial = (1n << 64n) - stride + index;
          const work = generateNanoWork(seed, '0000000000000000', workerIndex, workerCount, wasm.search);
          assert.equal(BigInt('0x' + work), initial);
          const [next, found] = wasm.search(0n, 0n, 0n, 0n, initial, stride, -1n, 1);
          assert.equal(found, 0);
          assert.equal(BigInt.asUintN(64, next), index, 'partition must survive uint64 wrap');
        }
      }
    } finally {
      randomBytes.mock.restore();
    }
  } finally {
    global.window = originalWindow;
    global.nacl = originalNacl;
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

test('specialized CPU PoW Wasm is reproducible and has no imported host functions', () => {
  const {generate, generatedSource} = require('./generate-nano-pow-wasm.cjs');
  const fs = require('node:fs');
  const path = require('node:path');
  const binary = generate();
  const module = new WebAssembly.Module(binary);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  assert.deepEqual(WebAssembly.Module.exports(module).map(entry => entry.name), ['difficulty', 'search']);
  assert.equal(fs.readFileSync(path.join(__dirname, '../src/app/services/nano-pow-wasm.generated.ts'), 'utf8'), generatedSource());
});
