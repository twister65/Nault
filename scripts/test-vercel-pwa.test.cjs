'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(__dirname, 'vercel-pwa.sh'), 'utf8');
const config = require('../vercel.json');

test('Vercel selects the supported Node major and uses the reviewed build commands', () => {
  assert.equal(require('../package.json').engines.node, '24.x');
  assert.equal(require('../package-lock.json').packages[''].engines.node, '24.x');
  assert.equal(config.installCommand, 'bash scripts/vercel-pwa.sh install');
  assert.equal(config.buildCommand, 'bash scripts/vercel-pwa.sh build');
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.git.deploymentEnabled['maintenance/**'], false);
  assert.match(script, /major !== 24 \|\| minor < 15/);
  assert.match(script, /npm install --prefix "\$tool_dir" --ignore-scripts --no-audit --no-fund npm@12\.2\.3/);
  assert.match(script, /test "\$\(npm --version\)" = "12\.2\.3"/);
});

test('Vercel installs no third-party lifecycle scripts and verifies the PWA', () => {
  assert.match(script, /node --test scripts\/test-npm-install-policy\.test\.cjs\s+npm ci --ignore-scripts --legacy-peer-deps --include=dev --include=optional --no-audit --no-fund/);
  assert.doesNotMatch(script, /--dangerously-allow-all-scripts/);
  assert.match(script, /npm ci[^\n]*\n(?:\s*#[^\n]*\n)*\s*node scripts\/prepare-glob-compat\.cjs\s+node scripts\/prepare-nanocurrency-web-compat\.cjs/);
  assert.match(script, /node scripts\/prepare-nanocurrency-web-compat\.cjs\s+node --test scripts\/test-nanocurrency-web-compat\.test\.cjs\s+npm --ignore-scripts run wallet:build\s+node --test scripts\/test-service-worker-config\.test\.cjs/);
});

test('invalid build phase fails before an install is attempted', () => {
  const result = spawnSync('bash', ['scripts/vercel-pwa.sh', 'unknown'], {
    cwd: root, encoding: 'utf8'
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage:/);
});
