'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveCommitSha, angularBuildArgs, remotePowIndex } = require('./build-with-revision.cjs');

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
    '--define', '__NAULT_BUILD_VERSION__="1.18.6"'
  ]);
});

test('preserves Electron relative base-href and never accepts arbitrary code', () => {
  const args = angularBuildArgs('desktop', shaB, '/path/ng.js', '1.18.6');
  assert.deepEqual(args, [
    '/path/ng.js', 'build', '--configuration', 'desktop',
    '--base-href', '', '--define', '__NAULT_BUILD_COMMIT__="' + shaB + '"',
    '--define', '__NAULT_BUILD_VERSION__="1.18.6"'
  ]);
  assert.throws(() => angularBuildArgs('production', 'fake;script', '/path/ng.js'));
  const noCommit = angularBuildArgs('', null, '/path/ng.js', '1.18.6');
  assert.ok(noCommit.includes('__NAULT_BUILD_COMMIT__=null'));
  assert.equal(noCommit.at(-1), '__NAULT_BUILD_VERSION__="1.18.6"');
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
  assert.match(html, /assets\/lib\/pow\/startThreads.js/);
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
