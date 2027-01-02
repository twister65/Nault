'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveCommitSha, angularBuildArgs, remotePowIndex, requiresRemotePow, deploymentPreviewIndex, verifySigningAssets, diagnosticsEnabled } = require('./build-with-revision.cjs');

const shaA = 'ABCDEF1234567890ABCDEF1234567890ABCDEF12';
const shaB = '1234567890abcdef1234567890abcdef12345678';

test('uses exact Vercel build SHA ahead of other sources', () => {
  assert.equal(resolveCommitSha(
    { VERCEL_GIT_COMMIT_SHA: shaA, GITHUB_SHA: shaB },
    () => { throw Error('git should not be invoked'); }
  ), shaA.toLowerCase());
});

test('uses GitHub Actions SHA and then the local checkout', () => {
  assert.equal(resolveCommitSha({ GITHUB_SHA: shaA }, () => shaB), shaA.toLowerCase());
  assert.equal(resolveCommitSha({}, () => shaB), shaB);
});

test('never trusts invalid or missing commit metadata', () => {
  assert.equal(resolveCommitSha({ VERCEL_GIT_COMMIT_SHA: 'fake' }, () => null), null);
  assert.equal(resolveCommitSha({}, () => 'git output not available'), null);
});

test('embeds the quoted full SHA into the Angular JS bundle', () => {
  const args = angularBuildArgs('production', shaA.toLowerCase(), '/path/ng.js', '1.18.6');
  assert.deepEqual(args, [
    '/path/ng.js', 'build', '--configuration', 'production',
    '--define', '__NAULT_BUILD_COMMIT__="' + shaA.toLowerCase() + '"',
    '--define', '__NAULT_BUILD_VERSION__="1.18.6"',
    '--define', '__NAULT_DEV_DIAGNOSTICS__=false'
  ]);
});

test('preserves Electron relative base-href and never accepts arbitrary code', () => {
  const args = angularBuildArgs('desktop', shaB, '/path/ng.js', '1.18.6');
  assert.deepEqual(args, [
    '/path/ng.js', 'build', '--configuration', 'desktop',
    '--base-href', '', '--define', '__NAULT_BUILD_COMMIT__="' + shaB + '"',
    '--define', '__NAULT_BUILD_VERSION__="1.18.6"',
    '--define', '__NAULT_DEV_DIAGNOSTICS__=false'
  ]);
  assert.throws(() => angularBuildArgs('production', 'fake;script', '/path/ng.js'));
  const noCommit = angularBuildArgs('', null, '/path/ng.js', '1.18.6');
  assert.ok(noCommit.includes('__NAULT_BUILD_COMMIT__=null'));
  assert.ok(noCommit.includes('__NAULT_BUILD_VERSION__="1.18.6"'));
  assert.equal(noCommit.at(-1), '__NAULT_DEV_DIAGNOSTICS__=false');
  assert.throws(() => angularBuildArgs('production', shaB, '/path/ng.js', 'bad;script'));
  assert.throws(() => angularBuildArgs('production', shaB, '/path/ng.js', '1.18.6";console.log(1)'));
});

test('remote-only desktop profile drops PoW scripts and copied assets; other profiles remain unchanged', () => {
  const fs = require('node:fs');
  const args = angularBuildArgs('desktop', shaB, '/path/ng.js', '1.20.5', true);
  assert.ok(args.includes('desktop,macos-remote-pow'));
  assert.ok(args.includes('--base-href'));
  assert.throws(() => angularBuildArgs('production', shaB, '/path/ng.js', '1.20.5', true));
  const html = fs.readFileSync('src/index.html', 'utf8');
  const remote = remotePowIndex(html);
  assert.match(remote, /name="nault-pow-mode" content="remote-only"/);
  assert.doesNotMatch(remote, /assets\/lib\/pow\//);
  assert.match(html, /assets\/lib\/pow\/nano-webgl-pow.js/);
  assert.doesNotMatch(html, /startThreads\.js/);
  const config = require('../angular.json').projects.nault.architect.build.configurations['macos-remote-pow'];
  assert.deepEqual(config.assets[0].ignore, ['lib/pow/**', 'lib/cpupow.js']);
  assert.ok(!config.assets.includes('src/pow.wasm'));
  assert.ok(config.fileReplacements.some(r => r.with.endsWith('environment.macos-remote-pow.ts')));
  assert.ok(config.fileReplacements.some(r => r.with.endsWith('local-pow-worker.remote.ts')));
  for (const type of ['environment.ts', 'environment.prod.ts', 'environment.desktop.ts']) {
    assert.match(fs.readFileSync('src/environments/' + type, 'utf8'), /localPow: true/);
  }
  assert.match(fs.readFileSync('src/environments/environment.macos-remote-pow.ts', 'utf8'), /localPow: false/);
  assert.doesNotMatch(fs.readFileSync('src/app/services/local-pow-worker.remote.ts', 'utf8'), /new Worker/);
});


test('all direct desktop builds use local PoW independently of signing; restricted mode is explicit', () => {
  for (const platform of ['win32', 'linux', 'darwin']) {
    assert.equal(requiresRemotePow('production', platform, {}), false);
    assert.equal(requiresRemotePow('production', platform, { NAULT_WINDOWS_REMOTE_POW: '1' }), false);
    assert.equal(requiresRemotePow('desktop', platform, {}), false);
    assert.equal(requiresRemotePow('desktop', platform, { NAULT_WINDOWS_REMOTE_POW: '0' }), false);
    assert.equal(requiresRemotePow('desktop', platform, { NAULT_MACOS_SIGNED: '1' }), false);
    assert.equal(requiresRemotePow('desktop', platform, { NAULT_MACOS_REMOTE_POW: '1' }), true);
    assert.equal(requiresRemotePow('desktop', platform, { NAULT_WINDOWS_REMOTE_POW: '1' }), true);
  }
});

test('packaging verifies the actual local CPU worker and rejects a mismatched renderer on every desktop', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { verifyDesktopPowTarget } = require('./check-remote-pow-build.cjs');
  const platforms = ['win32', 'linux', 'darwin'];
  const restricted = { NAULT_MACOS_REMOTE_POW: '1' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nault-pow-policy-'));
  try {
    const html = fs.readFileSync('src/index.html', 'utf8');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    for (const asset of ['assets/lib/pow/nano-webgl-pow.js', 'assets/lib/cpupow.js']) {
      const file = path.join(dir, asset);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
    }
    for (const platform of platforms) {
      assert.throws(() => verifyDesktopPowTarget(platform, dir, {}), /Missing bundled CPU PoW Wasm worker/);
    }
    const worker = path.join(dir, 'worker-ABC123.js');
    fs.writeFileSync(worker, 'workerIndex; WebAssembly.instantiate;');
    for (const platform of platforms) {
      assert.doesNotThrow(() => verifyDesktopPowTarget(platform, dir, {}));
      assert.throws(() => verifyDesktopPowTarget(platform, dir, restricted));
    }
    fs.writeFileSync(path.join(dir, 'pow.wasm'), 'retired');
    assert.throws(() => verifyDesktopPowTarget('linux', dir, {}), /Unexpected retired PoW asset/);
    fs.rmSync(path.join(dir, 'pow.wasm'));
    fs.writeFileSync(path.join(dir, 'index.html'), remotePowIndex(html));
    assert.throws(() => verifyDesktopPowTarget('darwin', dir, restricted), /Unexpected local PoW asset/);
    fs.rmSync(path.join(dir, 'assets'), { recursive: true });
    fs.rmSync(worker);
    for (const platform of platforms) {
      assert.doesNotThrow(() => verifyDesktopPowTarget(platform, dir, restricted));
      assert.throws(() => verifyDesktopPowTarget(platform, dir, {}), /Local-capable PoW renderer required/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Vercel link previews use the project host without changing the public wallet identity', () => {
  const html = require('node:fs').readFileSync('src/index.html', 'utf8');
  assert.equal(deploymentPreviewIndex(html, {}), html);
  const target = deploymentPreviewIndex(html, {
    VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'nault-tablet-css-test.vercel.app',
    VERCEL_URL: 'unique-build.vercel.app'
  });
  assert.match(target, /property="og:image" content="https:\/\/nault-tablet-css-test\.vercel\.app\/assets\/img\/nault-twister-v2-preview\.png"/);
  assert.match(target, /rel="canonical" href="https:\/\/twister32\.changeip\.org\/"/);
  assert.match(target, /property="og:url" content="https:\/\/twister32\.changeip\.org\/"/);
  assert.match(deploymentPreviewIndex(html, {
    VERCEL: '1', VERCEL_URL: 'unique-build.vercel.app'
  }), /https:\/\/unique-build\.vercel\.app\/assets\/img\/nault-twister-v2-preview\.png/);
  assert.throws(() => deploymentPreviewIndex(html, {
    VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'bad.example/" onclick="alert(1)'
  }), /Missing valid Vercel/);
});

test('renderer must retain ordinary Nano signing assets and reject retired multisignature assets or bundle', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'nault-signing-assets-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const assets = ['assets/lib/tweetnacl/nacl.js', 'assets/lib/blake2b/blake2b.js'];
  for (const asset of assets) {
    fs.mkdirSync(path.dirname(path.join(root, asset)), {recursive: true});
    fs.writeFileSync(path.join(root, asset), 'fixture');
  }
  fs.writeFileSync(path.join(root, 'index.html'), assets.map(s => '<script src="' + s + '"></script>').join(''));
  verifySigningAssets(root);
  fs.mkdirSync(path.join(root, 'assets/lib/musig-nano'));
  assert.throws(() => verifySigningAssets(root), /Unexpected retired multisignature assets/);
  fs.rmdirSync(path.join(root, 'assets/lib/musig-nano'));
  fs.writeFileSync(path.join(root, 'main.js'), 'musig_nano.wasm.b64');
  assert.throws(() => verifySigningAssets(root), /Unexpected retired multisignature implementation/);
  fs.unlinkSync(path.join(root, 'main.js'));
  fs.unlinkSync(path.join(root, assets[0]));
  assert.throws(() => verifySigningAssets(root), /Missing ordinary Nano signing asset/);
});

test('development diagnostic UI is explicit and independent of the platform and PoW configuration', () => {
  for (const value of [undefined, '', '0', 'true', '1; script']) {
    assert.equal(diagnosticsEnabled({ NAULT_DEV_DIAGNOSTICS: value }), false);
  }
  assert.equal(diagnosticsEnabled({ NAULT_DEV_DIAGNOSTICS: '1' }), true);
  for (const [config, remote] of [['', false], ['production', false], ['desktop', false], ['desktop', true]]) {
    assert.ok(angularBuildArgs(config, shaB, '/path/ng.js', '1.20.5', remote).includes('__NAULT_DEV_DIAGNOSTICS__=false'));
    assert.ok(angularBuildArgs(config, shaB, '/path/ng.js', '1.20.5', remote, true).includes('__NAULT_DEV_DIAGNOSTICS__=true'));
  }
  const build = require('../angular.json').projects.nault.architect.build;
  assert.equal(build.options.define.__NAULT_DEV_DIAGNOSTICS__, 'false');
  assert.equal(build.configurations.diagnostics.define.__NAULT_DEV_DIAGNOSTICS__, 'true');
});
