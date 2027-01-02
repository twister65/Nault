'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sharedAction = './.github/actions/setup-nault-toolchain';
// These migration recipes target pre-npm12 source trees and must not be used
// as modern build jobs. Do not silently add an exception for a new workflow.
const historical = new Set([
  'angular-21-deprecated-inventory.yml',
  'angular-21-validation.yml',
  'angular-22-dependency-repair.yml',
  'angular-22-migration-sandbox.yml',
  'angular-22-playwright-migration.yml',
]);
const scriptFree = new Set([
  'angular-22-deprecation-inventory.yml:inventory',
  'electron_hash.yml:release-preview',
]);

test('CI and Docker pin and verify the Debian-salon toolchain', () => {
  const action = yaml.load(read('.github/actions/setup-nault-toolchain/action.yml'));
  assert.equal(action.runs.using, 'composite');
  const steps = action.runs.steps;
  assert.equal(steps[0].uses, 'actions/setup-node@v7');
  assert.equal(steps[0].with['node-version'], '24.22.1');
  assert.match(steps[1].run, /npm install --prefix \$toolDir --ignore-scripts --no-audit --no-fund npm@12\.2\.3/);
  assert.match(steps[1].run, /GITHUB_PATH/);
  assert.match(steps[2].run, /test "\$\(node --version\)" = "v24\.22\.1"/);
  assert.match(steps[2].run, /test "\$\(npm --version\)" = "12\.2\.3"/);
  const docker = read('Dockerfile');
  assert.match(docker, /^FROM node:24\.22\.1-bookworm@sha256:[a-f0-9]{64} AS build$/m);
  assert.match(docker, /^FROM nginx:1\.30\.9-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682$/m);
  assert.match(docker, /npm install --global --ignore-scripts --no-audit --no-fund npm@12\.2\.3/);
  assert.match(docker, /test "\$\(node --version\)" = "v24\.22\.1"/);
  assert.match(docker, /test "\$\(npm --version\)" = "12\.2\.3"/);
  assert.match(docker, /RUN node --test scripts\/test-npm-install-policy\.test\.cjs \\\n\s*&& npm ci --legacy-peer-deps --strict-allow-scripts --include=optional --no-audit --no-fund/);
});

test('Docker copies all postinstall scripts before npm ci', () => {
  const postinstall = JSON.parse(read('package.json')).scripts.postinstall;
  const scripts = [...postinstall.matchAll(/\bnode\s+(scripts\/[^\s]+\.cjs)\b/g)]
    .map(match => match[1]);
  assert.ok(scripts.length, 'Expected explicit Node postinstall scripts');
  const docker = read('Dockerfile').replace(/\\\r?\n/g, ' ');
  const installIndex = docker.search(/^RUN\b[^\n]*\bnpm ci\b/m);
  assert.ok(installIndex >= 0, 'Expected Docker npm ci layer');
  const copies = [...docker.slice(0, installIndex).matchAll(/^COPY\s+([^\n]+)\s+\.\/scripts\/\s*$/gm)]
    .flatMap(match => match[1].trim().split(/\s+/));
  for (const script of scripts) {
    assert.ok(copies.includes(script), script + ' must be copied before npm ci');
  }
});

test('every current workflow using Node or npm selects the toolchain before use', () => {
  const workflows = fs.readdirSync(path.join(root, '.github/workflows')).filter(name => /\.ya?ml$/.test(name));
  const checked = new Set();
  for (const name of workflows) {
    if (historical.has(name)) continue;
    const workflow = yaml.load(read('.github/workflows/' + name));
    for (const [jobName, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps || [];
      let selected = false;
      let checkedOut = false;
      for (const step of steps) {
        const label = name + ':' + jobName + ':' + (step.name || step.uses || 'run');
        if (step.uses?.startsWith('actions/checkout@')) checkedOut = true;
        assert.ok(!step.uses?.startsWith('actions/setup-node@'), label + ' bypasses shared setup');
        if (step.uses === sharedAction) {
          assert.ok(checkedOut, label + ' needs checkout first');
          selected = true;
          checked.add(name + ':' + jobName);
        }
        const run = step.run || '';
        if (/(?:^|[\s"'(])(?:node|npm|npx)\s+[-\w]/m.test(run)) {
          assert.ok(selected, label + ' uses an unverified toolchain');
        }
        assert.doesNotMatch(run, /--dangerously-allow-all-scripts/, label);
        for (const match of run.matchAll(/\bnpm ci\b[^\n]*/g)) {
          if (scriptFree.has(name + ':' + jobName)) {
            assert.match(match[0], /--ignore-scripts/, label);
          } else {
            assert.doesNotMatch(match[0], /--ignore-scripts/, label);
            assert.match(match[0], /--strict-allow-scripts/, label);
            assert.match(match[0], /--include=optional/, label);
            assert.ok(run.slice(0, match.index).includes('node --test scripts/test-npm-install-policy.test.cjs'), label + ' must review scripts before install');
          }
        }
      }
    }
  }
  for (const job of [
    'electron_hash.yml:release', 'electron_hash.yml:macos-arm64-release',
    'electron_hash.yml:linux-install-smoke', 'electron_hash.yml:release-preview',
    'pr-regression.yml:regression', 'npm12-compatibility.yml:compatibility',
    'ghpages.yml:build-and-deploy', 'linting.yml:lint',
  ]) assert.ok(checked.has(job), job + ' must keep the pinned toolchain');
});
