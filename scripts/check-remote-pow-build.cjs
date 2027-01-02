'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function verifyRemotePowBuild(root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /name=["']nault-pow-mode["']\s+content=["']remote-only["']/);
  assert.doesNotMatch(html, /assets\/lib\/pow\//);
  for (const asset of ['assets/lib/pow', 'assets/lib/cpupow.js', 'pow.wasm']) {
    assert.ok(!fs.existsSync(path.join(root, asset)), 'Unexpected local PoW asset: ' + asset);
  }
  const workers = fs.readdirSync(root).filter(name => /^worker-[A-Z0-9]+\.js$/.test(name));
  assert.ok(!workers.some(name => fs.readFileSync(path.join(root, name), 'utf8').includes('workerIndex')),
    'Unexpected bundled CPU PoW worker');
  console.log('Remote-only PoW renderer verified');
}

// Verify actual bundled worker as well as copied WebGL assets. Signing and
// notarization are independent of this renderer choice.
function verifyLocalPowBuild(root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /name=["']nault-pow-mode["']\s+content=["']remote-only["']/,
    'Local-capable PoW renderer required');
  for (const script of ['nano-webgl-pow.js']) {
    assert.ok(html.includes('assets/lib/pow/' + script), 'Missing local PoW script: ' + script);
  }
  for (const asset of ['assets/lib/pow/nano-webgl-pow.js', 'assets/lib/cpupow.js']) {
    assert.ok(fs.existsSync(path.join(root, asset)), 'Missing local PoW asset: ' + asset);
  }
  for (const asset of ['pow.wasm', 'assets/lib/pow/pow.wasm', 'assets/lib/pow/pow.js',
    'assets/lib/pow/startThreads.js', 'assets/lib/pow/thread.js']) {
    assert.ok(!fs.existsSync(path.join(root, asset)), 'Unexpected retired PoW asset: ' + asset);
  }
  assert.doesNotMatch(html, /assets\/lib\/pow\/startThreads\.js/);
  const workers = fs.readdirSync(root).filter(name => /^worker-[A-Z0-9]+\.js$/.test(name));
  assert.ok(workers.some(name => {
    const source = fs.readFileSync(path.join(root, name), 'utf8');
    return source.includes('workerIndex') && source.includes('WebAssembly.instantiate');
  }), 'Missing bundled CPU PoW Wasm worker');
  console.log('Local-capable CPU/WebGL PoW renderer verified');
}

// The explicit build policy must match the renderer, even for cross-builds.
function verifyDesktopPowTarget(platform, root, env = process.env) {
  if (!['win32', 'linux', 'darwin'].includes(platform)) return;
  if (env.NAULT_WINDOWS_REMOTE_POW === '1' || env.NAULT_MACOS_REMOTE_POW === '1') {
    verifyRemotePowBuild(root);
  } else {
    verifyLocalPowBuild(root);
  }
}

if (require.main === module) {
  const [root = 'dist', mode = '--remote'] = process.argv.slice(2);
  if (mode === '--local') verifyLocalPowBuild(root);
  else if (mode === '--remote') verifyRemotePowBuild(root);
  else throw new Error('Expected --local or --remote');
}
module.exports = { verifyRemotePowBuild, verifyLocalPowBuild, verifyDesktopPowTarget };
