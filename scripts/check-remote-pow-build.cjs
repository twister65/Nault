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
  console.log('Remote-only PoW renderer verified');
}

// Prevent accidentally packaging a local-capable renderer for Windows or a
// remote-only renderer for Linux, including cross-compilation and stale dist.
function verifyDesktopPowTarget(platform, root) {
  if (platform === 'win32') {
    verifyRemotePowBuild(root);
  } else if (platform === 'linux') {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /name=["']nault-pow-mode["']\s+content=["']remote-only["']/,
      'Linux must use its local-capable renderer; build each target separately');
    for (const asset of ['assets/lib/pow/startThreads.js', 'assets/lib/pow/nano-webgl-pow.js', 'assets/lib/cpupow.js', 'pow.wasm']) {
      assert.ok(fs.existsSync(path.join(root, asset)), 'Missing Linux local PoW asset: ' + asset);
    }
  }
}

if (require.main === module) verifyRemotePowBuild(process.argv[2] || 'dist');
module.exports = { verifyRemotePowBuild, verifyDesktopPowTarget };
