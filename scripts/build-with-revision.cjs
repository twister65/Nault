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

function angularBuildArgs(config, commit, angularCliPath, version = releaseVersion, remotePow = false, diagnostics = false) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('Invalid release version in package.json.');
  }
  if (commit !== null && !isFullSha(commit)) {
    throw new Error('Invalid build commit; expected a full Git SHA or null.');
  }
  const args = [angularCliPath, 'build'];
  if (remotePow && config !== 'desktop') throw new Error('Remote-only PoW requires the desktop configuration');
  if (config) args.push('--configuration', remotePow ? 'desktop,macos-remote-pow' : config);
  if (config === 'desktop') args.push('--base-href', '');
  // Pass the full quoted string literal to Angular esbuild. Never substitute
  // a moving GitHub branch HEAD at runtime or load a separate JSON asset.
  args.push('--define', `__NAULT_BUILD_COMMIT__=${JSON.stringify(commit)}`);
  args.push('--define', `__NAULT_BUILD_VERSION__=${JSON.stringify(version)}`);
  args.push('--define', `__NAULT_DEV_DIAGNOSTICS__=${diagnostics === true}`);
  return args;
}

function remotePowIndex(html) {
  for (const script of ['nano-webgl-pow.js']) {
    const tag = `<script type="text/javascript" src="assets/lib/pow/${script}" async=""></script>`;
    if (!html.includes(tag)) throw new Error('Missing local PoW script: ' + script);
    html = html.replace(tag, '');
  }
  if (!html.includes('<meta charset="utf-8">')) throw new Error('Missing index charset');
  return html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="nault-pow-mode" content="remote-only">');
}

// Link previews need an absolute URL. A Vercel test deployment must not
// fetch its artwork from the still-running public wallet release.
function deploymentPreviewIndex(html, env = process.env) {
  if (env.VERCEL !== '1') return html;
  const host = [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL].find(value =>
    typeof value === 'string' && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value));
  if (!host) throw new Error('Missing valid Vercel preview image hostname');
  const original = 'property="og:image" content="https://twister32.changeip.org/assets/img/nault-twister-v2-preview.png"';
  if (!html.includes(original)) throw new Error('Missing branded link preview metadata');
  return html.replace(original, () => original.replace('twister32.changeip.org', host.toLowerCase()));
}

// Direct GitHub distributions use local-capable renderers on all platforms.
// The old flags remain explicit opt-ins for a future restricted distribution.
function requiresRemotePow(config, platform = process.platform, env = process.env) {
  return config === 'desktop' && (env.NAULT_WINDOWS_REMOTE_POW === '1' ||
    env.NAULT_MACOS_REMOTE_POW === '1');
}

// A removed optional signer must not survive as a copied asset in any renderer.
function verifySigningAssets(output) {
  const assert = require('node:assert/strict');
  const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  for (const script of ['assets/lib/tweetnacl/nacl.js', 'assets/lib/blake2b/blake2b.js']) {
    assert.ok(html.includes(script) && fs.existsSync(path.join(output, script)), 'Missing ordinary Nano signing asset: ' + script);
  }
  assert.ok(!fs.existsSync(path.join(output, 'assets/lib/musig-nano')), 'Unexpected retired multisignature assets');
  for (const name of fs.readdirSync(output).filter(name => name.endsWith('.js'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(output, name), 'utf8'), /musig_nano\.wasm|musig_aggregate_public_keys|hermes-channel/,
      'Unexpected retired multisignature implementation in '+name);
  }
}

function diagnosticsEnabled(env = process.env) {
  return env.NAULT_DEV_DIAGNOSTICS === '1';
}

function main() {
  const config = process.argv[2] || '';
  if (config && config !== 'production' && config !== 'desktop') {
    throw new Error('Unknown Angular build configuration: ' + config);
  }
  // Also cover script-free/cached installs and existing local dependency trees.
  require('./prepare-zxing-reader-compat.cjs').prepareZxingReaderCompat();
  const sha = resolveCommitSha();
  console.log('Nault embedded build commit:', sha ? sha.slice(0, 7) : 'unavailable');
  console.log('Nault embedded release version:', releaseVersion);
  const angularCli = require.resolve('@angular/cli/bin/ng.js');
  const remotePow = requiresRemotePow(config);
  console.log('Nault PoW build mode:', remotePow ? 'remote-only' : 'local-capable');
  const diagnostics = diagnosticsEnabled();
  console.log('Nault development diagnostics:', diagnostics ? 'enabled' : 'disabled');
  const args = angularBuildArgs(config, sha, angularCli, releaseVersion, remotePow, diagnostics);
  let directory;
  let child;
  try {
    if (remotePow) {
      directory = fs.mkdtempSync(path.join(root, '.remote-pow-'));
      const index = path.join(directory, 'index.html');
      fs.writeFileSync(index, remotePowIndex(fs.readFileSync(path.join(root, 'src/index.html'), 'utf8')));
      args.push('--index', path.relative(root, index));
    } else if (config === 'production') {
      // Generate before Angular hashes the offline shell. Only HTTP headers
      // can enforce frame-ancestors, so omit that directive from the meta tag.
      const apache = fs.readFileSync(path.join(root, 'deploy/apache/nault-csp.conf'), 'utf8');
      const match = apache.match(/^Header always set Content-Security-Policy "([^"<>\n]+); frame-ancestors 'none'"$/m);
      const html = deploymentPreviewIndex(fs.readFileSync(path.join(root, 'src/index.html'), 'utf8'));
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
  if (child.status === 0) verifySigningAssets(path.join(root, 'dist'));
  if (child.status === 0 && config === 'desktop') {
    require('./generate-desktop-legal.cjs').generateDesktopLegal(root);
  }
  process.exit(child.status === null ? 1 : child.status);
}

if (require.main === module) main();
module.exports = { resolveCommitSha, angularBuildArgs, remotePowIndex, requiresRemotePow, deploymentPreviewIndex, verifySigningAssets, diagnosticsEnabled };
