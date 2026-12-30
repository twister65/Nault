'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('Nault release includes distro-native Linux formats and menu metadata', () => {
  const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.deepEqual(p.build.linux.target, ['AppImage', 'deb', 'rpm', 'pacman']);
  assert.equal(p.desktopName, 'cc.nault.desktop');
  assert.equal(p.build.linux.syncDesktopName, true);
  assert.equal(p.build.linux.executableName, 'nault');
  assert.equal(p.build.linux.desktop.entry.Name, 'Nault by Twister');
  assert.match(p.build.linux.category, /Office/);
  assert.ok(fs.statSync('desktop-app/assets/linux/256x256.png').size > 0);
});

test('release CI verifies packages before publishing them', () => {
  const workflow = fs.readFileSync('.github/workflows/electron_hash.yml', 'utf8');
  for (const extension of ['*.AppImage', '*.deb', '*.rpm', '*.pkg.tar.zst']) {
    assert.ok(workflow.includes('desktop-app/build/' + extension));
    assert.ok(workflow.includes("-name '" + extension + "'"));
  }
  assert.match(workflow, /bash scripts\/verify-linux-packages\.sh/);
  assert.match(workflow, /sha256sum --check SHA256SUMS/);
  assert.match(workflow, /comm -13 expected-assets draft-assets/);
  assert.match(workflow, /diff -u expected-assets uploaded-assets/);
});

test('Linux archive validation materializes full manifests before grep', () => {
  const script = fs.readFileSync('scripts/verify-linux-packages.sh', 'utf8');
  assert.match(script, /rpm -qpl "\$rpm" > "\$tmp\/rpm-files\.txt"/);
  assert.match(script, /tar -I zstd -tf "\$pacman" > "\$tmp\/pacman-files\.txt"/);
  assert.doesNotMatch(script, /(?:tar -I zstd -tf|rpm -qpl)[^\n]*\|\s*grep/);
});

test('Linux release validation requires a complete updater manifest', () => {
  const workflow = fs.readFileSync('.github/workflows/electron_hash.yml', 'utf8');
  assert.match(workflow, /node scripts\/verify-linux-update-feed\.cjs/);
  assert.match(workflow, /test -s packages\/latest-linux\.yml/);
  const verifier = fs.readFileSync('scripts/verify-linux-update-feed.cjs', 'utf8');
  assert.match(verifier, /latest-linux\.yml/);
  assert.match(verifier, /app-update\.yml/);
  assert.match(verifier, /createHash\('sha512'\)/);
  const main = fs.readFileSync('desktop-app/src/desktop-app.ts', 'utf8');
  assert.match(main, /process\.platform === 'linux' && !process\.env\.APPIMAGE/);
  assert.match(main, /autoUpdater\.quitAndInstall\(!isNativeLinuxPackage, true\)/);
  assert.match(main, /autoUpdater\.autoDownload = false/);
});

test('release CI installs real packages in five isolated Linux distributions', () => {
  const workflow = fs.readFileSync('.github/workflows/electron_hash.yml', 'utf8');
  assert.match(workflow, /linux-install-smoke:/);
  for (const image of [
    'ubuntu:26.04', 'debian:13', 'fedora:44',
    'opensuse/leap:16.0', 'archlinux/archlinux:base'
  ]) assert.ok(workflow.includes('image: ' + image), 'missing CI image ' + image);
  for (const name of [
    'desktop-linux-deb', 'desktop-linux-rpm',
    'desktop-linux-pacman', 'desktop-linux-appimage'
  ]) assert.ok(workflow.includes('name: ' + name), 'Missing per-format artifact ' + name);
  assert.ok(workflow.includes('name: ${{ matrix.artifact }}'));
  assert.ok(!workflow.includes('name: desktop-ubuntu-24.04'),
    'Linux archives must not be combined under an Ubuntu-only label');
  assert.match(workflow, /docker run --rm --pull=always/);
  assert.match(workflow, /--security-opt no-new-privileges/);
  assert.match(workflow, /needs: \[release-preview, linux-install-smoke\]/);
  const script = fs.readFileSync('scripts/test-linux-install-container.sh', 'utf8');
  for (const command of [
    'apt-get install', 'dnf install', 'zypper --non-interactive',
    'pacman -U', 'desktop-file-validate', 'ldd "$launcher"',
    'apt-get purge', 'dnf remove', 'zypper --non-interactive remove', 'pacman -R'
  ]) assert.ok(script.includes(command), 'missing test operation: ' + command);
  assert.match(script, /test ! -e "\$desktop"/);
  assert.match(script, /test ! -e "\$launcher"/);
});

test('native distro packages declare cross-distribution Electron runtime dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  for (const dep of [
    'libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6',
    'xdg-utils', 'libatspi2.0-0', 'libuuid1', 'libsecret-1-0', 'libgbm1', 'libasound2'
  ]) assert.ok(pkg.build.deb.depends.includes(dep), 'DEB missing ' + dep);
  for (const dep of [
    'libgtk-3.so.0()(64bit)', 'libnotify.so.4()(64bit)',
    'libnss3.so()(64bit)', 'libXss.so.1()(64bit)',
    'libXtst.so.6()(64bit)', 'xdg-utils',
    'libatspi.so.0()(64bit)', 'libuuid.so.1()(64bit)',
    'libsecret-1.so.0()(64bit)',
    'libgbm.so.1()(64bit)', 'libasound.so.2()(64bit)'
  ]) assert.ok(pkg.build.rpm.depends.includes(dep), 'RPM missing ' + dep);
  for (const dep of ['alsa-lib', 'mesa']) {
    assert.ok(pkg.build.pacman.depends.includes(dep), 'Pacman missing ' + dep);
  }
  // electron-builder 26 does NOT expand 'default' in target dependencies.
  assert.ok(!pkg.build.deb.depends.includes('default'));
  assert.ok(!pkg.build.rpm.depends.includes('default'));
  const script = fs.readFileSync('scripts/test-linux-install-container.sh', 'utf8');
  assert.match(script, /shopt -s nullglob/);
  assert.match(script, /matches=\(\/packages\/\*\.rpm\)/);
  assert.doesNotMatch(script, /\bfind \/packages\b/);
  assert.match(script, /ldd "\$launcher"/);
});

test('macOS ARM64 camera experiment stays isolated from production releases', () => {
  const config = JSON.parse(fs.readFileSync('desktop-app/macos-arm64-camera-test.json', 'utf8'));
  const testWorkflow = fs.readFileSync('.github/workflows/macos-arm64-camera-test.yml', 'utf8');
  const release = fs.readFileSync('.github/workflows/electron_hash.yml', 'utf8');
  assert.equal(config.appId, 'cc.nault.camera-test');
  assert.equal(config.extraMetadata.name, 'nault-camera-test');
  assert.equal(config.extraMetadata.productName, 'Nault Camera Test');
  assert.equal(config.publish, null);
  assert.deepEqual(config.protocols, []);
  assert.deepEqual(config.mac.target, ['dir']);
  assert.equal(config.mac.identity, '-');
  assert.equal(config.mac.notarize, false);
  assert.ok(config.mac.extendInfo.NSCameraUsageDescription);
  assert.match(testWorkflow, /runs-on: macos-15/);
  assert.match(testWorkflow, /--mac dir --arm64 --publish never/);
  assert.match(testWorkflow, /codesign --verify --deep --strict/);
  assert.match(testWorkflow, /CSC_IDENTITY_AUTO_DISCOVERY: 'false'/);
  const workflow = require('js-yaml').load(testWorkflow);
  const macJob = workflow.jobs['arm64-test'];
  assert.equal(macJob['runs-on'], 'macos-15');
  assert.match(macJob.if, /github\.event_name == 'workflow_dispatch'/);
  assert.doesNotMatch(macJob.if, /github\.head_ref|feat\/desktop-qr-camera/);
  assert.ok(!workflow.on.pull_request, 'Avoid duplicate macOS builds for PRs');
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(macJob.env.CXXFLAGS, '-std=c++20');
  assert.ok(macJob.steps.some(step => step.uses === './.github/actions/setup-nault-toolchain'));
  assert.equal(macJob.steps.find(step => step.uses?.startsWith('actions/setup-python@')).with['python-version'], '3.11');
  assert.match(macJob.steps.find(step => step.name === 'Install locked dependencies and native modules').env.NODE_GYP_FORCE_PYTHON, /steps\.python\.outputs\.python-path/);
  assert.match(testWorkflow, /scripts\/test-desktop-webhid\.test\.cjs/);
  assert.doesNotMatch(testWorkflow, /macos-[^\s]+-intel|--x64|x86_64/);
  assert.match(testWorkflow, /Signature=adhoc/);
  assert.match(testWorkflow, /test ! -e "\$app_path\/Contents\/Resources\/app-update.yml"/);
  assert.match(testWorkflow, /actions\/upload-artifact@/);
  assert.doesNotMatch(testWorkflow, /(?:contents: write|id-token: write|gh release|^\s*push:)/m);
  assert.doesNotMatch(release, /macos-arm64-camera-test/);
  const productionConfig = require('../desktop-app/macos-arm64-release.cjs');
  assert.equal(productionConfig.appId, 'cc.nault');
  assert.equal(productionConfig.productName, 'Nault');
  assert.equal(productionConfig.publish, null);
  assert.equal(productionConfig.npmRebuild, false);
  assert.equal(productionConfig.mac.identity, '-');
  assert.equal(productionConfig.mac.notarize, false);
  assert.deepEqual(productionConfig.mac.target, [
    {target: 'dmg', arch: ['arm64']}, {target: 'zip', arch: ['arm64']}
  ]);
  assert.equal(productionConfig.mac.artifactName, 'Nault-macOS-${version}-${arch}-experimental.${ext}');
  assert.ok(productionConfig.mac.extendInfo.NSCameraUsageDescription);
  const releaseJobs = require('js-yaml').load(release).jobs;
  const job = releaseJobs['macos-arm64-release'];
  assert.equal(job['runs-on'], 'macos-15');
  assert.equal(job.name, 'macOS ARM64 Desktop build');
  assert.match(job.if, /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.match(job.if, /!github\.event\.pull_request\.draft/);
  assert.match(job.if, /startsWith\(github.ref, 'refs\/tags\/v'\)/);
  assert.equal(job.env.CXXFLAGS, '-std=c++20');
  assert.ok(job.steps.some(step => step.uses === './.github/actions/setup-nault-toolchain'));
  assert.equal(job.steps.find(step => step.uses?.startsWith('actions/setup-python@')).with['python-version'], '3.11');
  assert.equal(job.steps.find(step => step.name === 'Compile, test, package and verify experimental ARM64 Desktop').run,
    'npm run desktop:macos:arm64 -- --no-launch');
  assert.equal(require('../package.json').scripts['desktop:macos:arm64'], 'bash scripts/desktop-macos-arm64.sh');
  const localBuild = fs.readFileSync('scripts/desktop-macos-arm64.sh', 'utf8');
  assert.match(localBuild, /set -euo pipefail/);
  assert.match(localBuild, /--no-launch\) launch=0/);
  assert.match(localBuild, /--config desktop-app\/macos-arm64-release\.cjs --mac dmg zip --arm64 --publish never/);
  assert.match(localBuild, /CSC_IDENTITY_AUTO_DISCOVERY=false/);
  assert.match(localBuild, /bash scripts\/verify-macos-arm64-release\.sh[\s\S]*if \[\[ "\$launch" = 1 \]\]; then[\s\S]*open "\$app"/);
  const submission = releaseJobs['macos-notarization-submit'];
  const finalization = releaseJobs['macos-notarization-finalize'];
  const attestation = releaseJobs['macos-notarization-attest'];
  assert.deepEqual(submission.needs, ['macos-arm64-release', 'macos-notarization-validation']);
  assert.equal(finalization.needs, 'macos-notarization-submit');
  assert.match(finalization.if, /!cancelled\(\).*needs\.macos-notarization-submit\.result == 'success'/);
  assert.ok(finalization.steps.some(step => step.name === 'Require accepted Apple tickets, Developer ID and Gatekeeper'));
  assert.equal(attestation['runs-on'], 'ubuntu-24.04');
  assert.equal(attestation.needs, 'macos-notarization-finalize');
  assert.match(attestation.if, /refs\/tags\/v/);
  assert.match(attestation.if, /needs\.macos-notarization-finalize\.result == 'success'/);
  assert.ok(attestation.steps.some(step => step.uses?.startsWith('actions/attest@')));
  const preview = releaseJobs['release-preview'];
  assert.deepEqual(preview.needs, ['release', 'macos-arm64-release', 'macos-notarization-attest']);
  assert.match(preview.if, /needs\.macos-arm64-release\.result == 'success'/);
  assert.match(preview.if, /needs\.macos-arm64-release\.result == 'skipped'/);
  assert.match(preview.if, /needs\.macos-notarization-attest\.result == 'success'/);
  assert.doesNotMatch(JSON.stringify(job), /macos-[^\s]+-intel|--x64|x86_64/);
  const verifier = fs.readFileSync('scripts/verify-macos-arm64-release.sh', 'utf8');
  assert.match(verifier, /codesign --verify --deep --strict/);
  assert.match(verifier, /ditto -x -k/);
  assert.match(verifier, /hdiutil attach/);
  assert.match(verifier, /test ! -e "\$bundle\/Contents\/Resources\/app-update.yml"/);
  const main = fs.readFileSync('desktop-app/src/desktop-app.ts', 'utf8');
  assert.match(main, /if \(process\.platform === 'darwin'\) \{\s+if \(manual\) \{\s+await shell\.openExternal\('https:\/\/github\.com\/twister65\/Nault\/releases'\)[\s\S]*?return;\s+\}[\s\S]*?await autoUpdater\.checkForUpdates\(\)/);
});

test('release notes recommend macOS PWA and retain Windows and Linux downloads', () => {
  const p = JSON.parse(fs.readFileSync('package.json','utf8'));
  assert.equal(p.build.nsis.artifactName, 'Nault-Windows-Setup-${version}.${ext}');
  assert.ok(!p.scripts.publish.includes('-wml'));
  assert.equal(p.build.appImage.artifactName, 'Nault-Linux-Portable-${version}-${arch}.${ext}');
  assert.equal(p.build.deb.artifactName, 'Nault-Linux-Debian-Ubuntu-Mint-${version}-${arch}.${ext}');
  assert.equal(p.build.rpm.artifactName, 'Nault-Linux-Fedora-openSUSE-${version}-${arch}.${ext}');
  assert.equal(p.build.pacman.artifactName, 'Nault-Linux-Arch-Manjaro-${version}-${arch}.pkg.tar.zst');
  const w = fs.readFileSync('.github/workflows/electron_hash.yml','utf8');
  assert.ok(w.includes('runs-on: macos-15'));
  assert.ok(!fs.existsSync('.github/workflows/macos-bluetooth.yml'));
  assert.ok(w.includes('node scripts/assemble-release-assets.cjs'));
  assert.ok(w.includes('needs: [release-preview, linux-install-smoke]'));
  const assembly = fs.readFileSync('scripts/assemble-release-assets.cjs','utf8');
  for (const heading of ['### Windows','### macOS','### Linux']) assert.ok(assembly.includes(heading));
  assert.ok(assembly.includes('Download the version that matches your operating system.'));
  assert.ok(!assembly.includes('Les noms de fichiers ne comportent plus de préfixe numérique.'));
  assert.ok(assembly.includes('installable Nault PWA in Google Chrome'));
  const validator = fs.readFileSync('scripts/verify-release-asset-order.cjs','utf8');
  for (const f of ['latest.yml','latest-linux.yml']) assert.ok(validator.includes(f));
});


test('release assembler verifies experimental ARM64 packages and rejects missing or Intel packages', () => {
  const path = require('node:path');
  const os = require('node:os');
  const crypto = require('node:crypto');
  const cp = require('node:child_process');
  const yaml = require('js-yaml');
  const version = require('../package.json').version;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nault-release-preview-'));
  const input = path.join(root, 'platforms');
  const output = path.join(root, 'release');
  const notes = path.join(root, 'downloads.md');
  const artifacts = {
    'desktop-windows-2022': ['Nault-Windows-Setup-' + version + '.exe'],
    'desktop-linux-deb': [
      'Nault-Linux-Debian-Ubuntu-Mint-' + version + '-amd64.deb'
    ],
    'desktop-linux-rpm': [
      'Nault-Linux-Fedora-openSUSE-' + version + '-x86_64.rpm'
    ],
    'desktop-linux-pacman': [
      'Nault-Linux-Arch-Manjaro-' + version + '-x64.pkg.tar.zst'
    ],
    'desktop-linux-appimage': [
      'Nault-Linux-Portable-' + version + '-x86_64.AppImage'
    ]
  };
  const feeds = {
    'desktop-windows-2022': 'latest.yml'
  };
  try {
    const linuxFiles = [];
    for (const [host, names] of Object.entries(artifacts)) {
      const dir = path.join(input, host);
      fs.mkdirSync(dir, {recursive: true});
      const files = names.map(name => {
        const content = Buffer.from('FAKE-ARTIFACT:' + name);
        fs.writeFileSync(path.join(dir, name), content);
        return {
          url: name, size: content.length,
          sha512: crypto.createHash('sha512').update(content).digest('base64')
        };
      });
      if (feeds[host]) fs.writeFileSync(path.join(dir, feeds[host]), yaml.dump({version, files}));
      if (host.startsWith('desktop-linux-')) linuxFiles.push(...files);
      fs.writeFileSync(path.join(dir, 'builder-debug.yml'), 'internal debug data');
    }
    fs.writeFileSync(path.join(input, 'desktop-linux-appimage', 'latest-linux.yml'),
      yaml.dump({version, files: linuxFiles}));
    const run = cp.spawnSync(process.execPath, [
      'scripts/assemble-release-assets.cjs', input, output, notes, ''
    ], {encoding: 'utf8'});
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.ok(!fs.existsSync(path.join(output, 'latest-mac.yml')));
    assert.ok(!fs.readdirSync(output).some(name => /\.(dmg|zip)$/.test(name)));
    const linuxMeta = yaml.load(fs.readFileSync(path.join(output, 'latest-linux.yml'), 'utf8'));
    assert.equal(linuxMeta.files.length, 4, 'Linux updater must combine all four packages');
    for (const name of ['desktop-linux-deb', 'desktop-linux-rpm',
      'desktop-linux-pacman', 'desktop-linux-appimage']) {
      assert.ok(fs.existsSync(path.join(input, name)), 'Missing per-format source ' + name);
    }
    assert.ok(!fs.existsSync(path.join(output, 'builder-debug.yml')));
    assert.ok(fs.readFileSync(notes, 'utf8').includes('### Windows'));
    assert.ok(fs.readFileSync(notes, 'utf8').includes('### macOS'));
    assert.ok(fs.readFileSync(notes, 'utf8').includes('### Linux'));
    assert.ok(fs.existsSync(path.join(output, 'SHA256SUMS')));
    fs.mkdirSync(path.join(input, 'desktop-macos-15'));
    const rejected = cp.spawnSync(process.execPath, ['scripts/assemble-release-assets.cjs', input, path.join(root, 'rejected'), notes, ''], {encoding: 'utf8'});
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Unexpected macOS architecture/);
    fs.rmdirSync(path.join(input, 'desktop-macos-15'));
    function assemble(name, tag = '', requireMac = false) {
      return cp.spawnSync(process.execPath, [
        'scripts/assemble-release-assets.cjs', input, path.join(root, name), notes, tag
      ], {encoding: 'utf8', env: {...process.env, REQUIRE_MACOS_ARM64: requireMac ? '1' : '0'}});
    }
    const tag = 'v' + version;
    assert.match(assemble('missing-tag', tag).stderr, /Missing required macOS ARM64 packages/);
    assert.match(assemble('missing-preview', '', true).stderr, /Missing required macOS ARM64 packages/);
    const macDir = path.join(input, 'desktop-macos-arm64');
    fs.mkdirSync(macDir);
    const dmg = 'Nault-macOS-' + version + '-arm64-experimental.dmg';
    const zip = 'Nault-macOS-' + version + '-arm64-experimental.zip';
    fs.writeFileSync(path.join(macDir, dmg), 'fake dmg');
    assert.match(assemble('incomplete', tag).stderr, /Expected only the experimental ARM64 DMG and ZIP/);
    fs.writeFileSync(path.join(macDir, zip), 'fake zip');
    fs.writeFileSync(path.join(macDir, 'latest-mac.yml'), 'undesired feed');
    assert.match(assemble('extra-feed', tag).stderr, /updater metadata is forbidden/);
    fs.rmSync(path.join(macDir, 'latest-mac.yml'));
    fs.writeFileSync(path.join(macDir, 'Nault-macOS-' + version + '-x64.zip'), 'Intel zip');
    assert.match(assemble('intel', tag).stderr, /Expected only the experimental ARM64 DMG and ZIP/);
    fs.rmSync(path.join(macDir, 'Nault-macOS-' + version + '-x64.zip'));
    const valid = assemble('with-mac', tag, true);
    assert.equal(valid.status, 0, valid.stderr + valid.stdout);
    const names = fs.readdirSync(path.join(root, 'with-mac'));
    assert.ok(names.includes(dmg) && names.includes(zip));
    assert.ok(!names.some(name => name.startsWith('latest-mac')));
    const releaseNotes = fs.readFileSync(notes, 'utf8');
    assert.match(releaseNotes, /Developer ID signed and notarized/);
    assert.doesNotMatch(releaseNotes, /ad-hoc signed, not notarized/);
    const preview = assemble('mac-preview', '', true);
    assert.equal(preview.status, 0, preview.stderr + preview.stdout);
    const previewNotes = fs.readFileSync(notes, 'utf8');
    assert.match(previewNotes, /ad-hoc signed, not notarized/);
    assert.doesNotMatch(previewNotes, /Developer ID signed and notarized/);
    assert.match(releaseNotes, /No Intel \(x64\) Desktop package and no automatic macOS updates/);
    const sums = fs.readFileSync(path.join(root, 'with-mac', 'SHA256SUMS'), 'utf8');
    assert.ok(sums.includes(dmg) && sums.includes(zip));
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('Developer ID packages require a SHA-1 signer, camera entitlement, no microphone, and explicit PoW policy', async (t) => {
  const configPath = require.resolve('../desktop-app/macos-arm64-release.cjs');
  const saved = process.env.NAULT_MACOS_SIGNED;
  try {
    process.env.NAULT_MACOS_SIGNED = '1';
    delete require.cache[configPath];
    const signed = require(configPath);
    assert.equal(signed.mac.hardenedRuntime, true);
    assert.equal(typeof signed.mac.sign, 'function');
    await assert.rejects(signed.mac.sign({ identity: 'Developer ID Application: Example É' }), /SHA-1 fingerprint/);
    await assert.rejects(signed.mac.sign({ identity: '-' }), /SHA-1 fingerprint/);
    const signer = require('app-builder-lib/out/codeSign/macCodeSign');
    const stub = t.mock.method(signer, 'sign', async () => {});
    const opts = { identity: 'A'.repeat(40), identityValidation: false, keychain: '/tmp/test.keychain', hardenedRuntime: true };
    await signed.mac.sign(opts);
    assert.equal(stub.mock.callCount(), 1);
    assert.equal(stub.mock.calls[0].arguments[0], opts);
    assert.equal(signed.mac.entitlements, 'desktop-app/entitlements.macos.plist');
    const plist = fs.readFileSync(signed.mac.entitlements, 'utf8');
    assert.match(plist, /<key>com\.apple\.security\.device\.camera<\/key>\s*<true\/>/);
    assert.doesNotMatch(plist, /com\.apple\.security\.device\.(microphone|audio-input)/);
    const verifier = fs.readFileSync('scripts/verify-macos-arm64-release.sh', 'utf8');
    assert.match(verifier, /Print :com\.apple\.security\.device\.camera/);
    assert.match(verifier, /verifier\.verifyLocalPowBuild/);
    assert.match(verifier, /verifier\.verifyRemotePowBuild/);
    assert.doesNotMatch(verifier, /NAULT_MACOS_SIGNED.*NAULT_MACOS_REMOTE_POW/);
  } finally {
    if (saved === undefined) delete process.env.NAULT_MACOS_SIGNED;
    else process.env.NAULT_MACOS_SIGNED = saved;
    delete require.cache[configPath];
  }
});
