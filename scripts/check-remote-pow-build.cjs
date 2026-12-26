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

if (require.main === module) verifyRemotePowBuild(process.argv[2] || 'dist');
module.exports = { verifyRemotePowBuild };
