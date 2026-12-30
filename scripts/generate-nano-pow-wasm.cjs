'use strict';
// SPDX-License-Identifier: MIT
// Generate a minimal, reproducible Wasm module directly from RFC 7693 §2–3.
// Fixed BLAKE2b-64 input: 8-byte nonce + 32-byte root, unkeyed, one final block.
// The module is ONLY for public proof-of-work, never wallet keys or signatures.
// No external compiler, imported functions, memory or source from nanocurrency.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const SIGMA = [
  [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],
  [14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],
  [11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],
  [7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],
  [9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],
  [2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],
  [12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],
  [13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],
  [6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],
  [10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0],
];
// Wasm integer instructions, with signed/unsigned LEB128 immediates.
const OP = {
  block: 0x02, loop: 0x03, if: 0x04, end: 0x0b, br: 0x0c, brIf: 0x0d, return: 0x0f, call: 0x10,
  get: 0x20, set: 0x21, i32const: 0x41, i64const: 0x42,
  i32eqz: 0x45, i64geU: 0x5a, i32sub: 0x6b, i64add: 0x7c, i64xor: 0x85, i64rotr: 0x8a,
};
const I32 = 0x7f, I64 = 0x7e, VOID = 0x40;
function uleb(value) {
  const out = [];
  let n = BigInt(value);
  do { const byte = Number(n & 127n); n >>= 7n; out.push(byte | (n ? 128 : 0)); } while (n);
  return out;
}
function sleb(value) {
  const out = [];
  let n = BigInt.asIntN(64, BigInt(value));
  for (;;) {
    const byte = Number(n & 127n);
    n >>= 7n;
    const done = (n === 0n && !(byte & 64)) || (n === -1n && !!(byte & 64));
    out.push(byte | (done ? 0 : 128));
    if (done) return out;
  }
}
const get = n => [OP.get, ...uleb(n)];
const set = n => [OP.set, ...uleb(n)];
const i64 = n => [OP.i64const, ...sleb(n)];
const i32 = n => [OP.i32const, ...sleb(n)];
const vec = entries => [...uleb(entries.length), ...entries.flat()];
const section = (id, payload) => [id, ...uleb(payload.length), ...payload];
const type = (args, results) => [0x60, ...vec(args), ...vec(results)];
const exp = (name, index) => [...uleb(name.length), ...Buffer.from(name), 0x00, ...uleb(index)];
const func = (locals, code) => {
  const body = [...vec(locals), ...code, OP.end];
  return [...uleb(body.length), ...body];
};

function generate() {
  // RFC 7693 §3.3: h[0] xor parameter block (fanout=depth=1, key=0, digest=8).
  const h0 = IV[0] ^ 0x01010008n;
  const initial = [h0, ...IV.slice(1), ...IV];
  initial[12] ^= 40n;       // t: exactly 40 message bytes.
  initial[14] ^= -1n;       // f: final block.
  const hash = [];
  const v = n => 5 + n;    // locals 0–4 are the five little-endian message words.
  for (const [i, value] of initial.entries()) hash.push(...i64(value), ...set(v(i)));
  function add(a, b, m) {
    hash.push(...get(v(a)), ...get(v(b)), OP.i64add);
    if (m < 5) hash.push(...get(m), OP.i64add); // m[5..15] are zero padding.
    hash.push(...set(v(a)));
  }
  function rotate(a, b, n) {
    hash.push(...get(v(a)), ...get(v(b)), OP.i64xor, ...i64(n), OP.i64rotr, ...set(v(a)));
  }
  function mix(a, b, c, d, x, y) {
    add(a, b, x); rotate(d, a, 32);
    add(c, d, 16); rotate(b, c, 24);
    add(a, b, y); rotate(d, a, 16);
    add(c, d, 16); rotate(b, c, 63);
  }
  const lanes = [[0,4,8,12],[1,5,9,13],[2,6,10,14],[3,7,11,15],
    [0,5,10,15],[1,6,11,12],[2,7,8,13],[3,4,9,14]];
  for (let round = 0; round < 12; round++) {
    // All rounds are unrolled; the message schedule is fixed at generation time.
    const sigma = SIGMA[round < 10 ? round : round - 10];
    lanes.forEach((lane, i) => mix(...lane, sigma[2*i], sigma[2*i+1]));
  }
  // Digest is precisely the first output word interpreted as uint64 LE.
  hash.push(...i64(h0), ...get(v(0)), OP.i64xor, ...get(v(8)), OP.i64xor);

  // search(root1, root2, root3, root4, nonce, stride, threshold, attempts)
  // => [first matching nonce (found=1), or next nonce after budget (found=0)].
  const search = [
    OP.block, VOID, OP.loop, VOID,
      ...get(7), OP.i32eqz, OP.brIf, 1,
      ...get(4), ...get(0), ...get(1), ...get(2), ...get(3), OP.call, 0,
      ...get(6), OP.i64geU,
      OP.if, VOID, ...get(4), ...i32(1), OP.return, OP.end,
      ...get(4), ...get(5), OP.i64add, ...set(4), // native uint64 wraparound
      ...get(7), ...i32(1), OP.i32sub, ...set(7),
      OP.br, 0,
    OP.end, OP.end,
    ...get(4), ...i32(0),
  ];
  return Buffer.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, vec([type(Array(5).fill(I64), [I64]), type([...Array(7).fill(I64), I32], [I64, I32])])),
    ...section(3, vec([[0], [1]])),
    ...section(7, vec([exp('difficulty', 0), exp('search', 1)])),
    ...section(10, vec([func([[16, I64]], hash), func([], search)])),
  ]);
}

const target = path.join(__dirname, '../src/app/services/nano-pow-wasm.generated.ts');
function generatedSource() {
  const wasm = generate();
  assert.ok(WebAssembly.validate(wasm));
  return '// SPDX-License-Identifier: MIT\n// Generated by scripts/generate-nano-pow-wasm.cjs; do not edit.\n' +
    'export const NANO_POW_WASM_BASE64 =\n' +
    wasm.toString('base64').match(/.{1,100}/g).map(s => "  '" + s + "'").join(' +\n') + ';\n';
}
if (require.main === module) {
  const source = generatedSource();
  if (process.argv.includes('--check')) assert.equal(fs.readFileSync(target, 'utf8'), source, 'Regenerate the CPU PoW Wasm module');
  else fs.writeFileSync(target, source);
}
module.exports = {generate, generatedSource};
