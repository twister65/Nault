'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
// The PWA and Electron renderer must embed the exact same release version.
const releaseVersion = require('../package.json').version;
const isFullSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value);

function readGitCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return null;
  }
}

function resolveCommitSha(env = process.env, fallback = readGitCommit) {
  for (const candidate of [env.VERCEL_GIT_COMMIT_SHA, env.GITHUB_SHA]) {
    if (isFullSha(candidate)) return candidate.toLowerCase();
  }
  const gitSha = fallback();
  return isFullSha(gitSha) ? gitSha.toLowerCase() : null;
}

function angularBuildArgs(config, commit, angularCliPath, version = releaseVersion) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('Invalid release version in package.json.');
  }
  if (commit !== null && !isFullSha(commit)) {
    throw new Error('Invalid build commit; expected a full Git SHA or null.');
  }
  const args = [angularCliPath, 'build'];
  if (config) args.push('--configuration', config);
  if (config === 'desktop') args.push('--base-href', '');
  // Pass the full quoted string literal to Angular esbuild. Never substitute
  // a moving GitHub branch HEAD at runtime or load a separate JSON asset.
  args.push('--define', `__NAULT_BUILD_COMMIT__=${JSON.stringify(commit)}`);
  args.push('--define', `__NAULT_BUILD_VERSION__=${JSON.stringify(version)}`);
  return args;
}

function main() {
  const config = process.argv[2] || '';
  if (config && config !== 'production' && config !== 'desktop') {
    throw new Error('Unknown Angular build configuration: ' + config);
  }
  const sha = resolveCommitSha();
  console.log('Nault embedded build commit:', sha ? sha.slice(0, 7) : 'unavailable');
  console.log('Nault embedded release version:', releaseVersion);
  const angularCli = require.resolve('@angular/cli/bin/ng.js');
  const args = angularBuildArgs(config, sha, angularCli);
  let directory;
  let child;
  try {
    if (config === 'production') {
      // Generate before Angular hashes the offline shell. Only HTTP headers
      // can enforce frame-ancestors, so omit that directive from the meta tag.
      const apache = fs.readFileSync(path.join(root, 'deploy/apache/nault-csp.conf'), 'utf8');
      const match = apache.match(/^Header always set Content-Security-Policy "([^"<>\n]+); frame-ancestors 'none'"$/m);
      const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
      const charset = '<meta charset="utf-8">';
      if (!match || !html.includes(charset)) throw new Error('Cannot embed PWA security policy');
      directory = fs.mkdtempSync(path.join(root, '.pwa-'));
      const index = path.join(directory, 'index.html');
      fs.writeFileSync(index, html.replace(charset, () =>
        charset + `\n  <meta http-equiv="Content-Security-Policy" content="${match[1]}">`));
      args.push('--index', path.relative(root, index));
    }
    child = spawnSync(process.execPath, args, {
      cwd: root, stdio: 'inherit', env: process.env
    });
  } finally {
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  }
  if (child.error) throw child.error;
  if (child.signal) {
    console.error('Angular build interrupted by', child.signal);
    process.exit(1);
  }
  process.exit(child.status === null ? 1 : child.status);
}

if (require.main === module) main();
module.exports = { resolveCommitSha, angularBuildArgs };
