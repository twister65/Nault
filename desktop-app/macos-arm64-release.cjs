'use strict';

// Experimental Apple Silicon distribution, deliberately without any update feed.
// Keep the real Nault identity and deep links; share the normal packaging config.
const signed = process.env.NAULT_MACOS_SIGNED === '1';
const { build } = require('../package.json');
module.exports = {
  ...build,
  directories: { ...build.directories, output: 'desktop-app/build-macos-arm64' },
  // Package a background app so macOS can identify the Touch ID caller.
  afterPack: async ({ appOutDir }) => {
    const fs = require('node:fs');
    const { join, basename } = require('node:path');
    const { execFileSync } = require('node:child_process');
    const parent = join(appOutDir, 'Nault.app', 'Contents');
    const app = join(parent, 'Helpers', 'Nault Unlock.app');
    const contents = join(app, 'Contents');
    fs.mkdirSync(join(contents, 'MacOS'), { recursive: true });
    fs.mkdirSync(join(contents, 'Resources'), { recursive: true });
    const icon = basename(execFileSync('/usr/libexec/PlistBuddy',
      ['-c', 'Print :CFBundleIconFile', join(parent, 'Info.plist')], { encoding: 'utf8' }).trim());
    fs.copyFileSync(join(parent, 'Resources', icon.endsWith('.icns') ? icon : icon + '.icns'),
      join(contents, 'Resources', 'Nault.icns'));
    fs.copyFileSync(join(__dirname, 'native', 'DeviceUnlock.plist'), join(contents, 'Info.plist'));
    execFileSync('xcrun', [
      'swiftc', '-O', '-target', 'arm64-apple-macosx13.0',
      join(__dirname, 'native', 'DeviceUnlock.swift'), '-o', join(contents, 'MacOS', 'Nault')
    ]);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app]);
  },
  forceCodeSigning: signed,
  npmRebuild: false,
  publish: null,
  // The outer DMG is the single Apple submission; the app ticket also covers the ZIP.
  dmg: { ...build.dmg, sign: signed },
  mac: {
    ...build.mac,
    target: [
      { target: 'dmg', arch: ['arm64'] },
      { target: 'zip', arch: ['arm64'] }
    ],
    artifactName: 'Nault-macOS-${version}-${arch}-experimental.${ext}',
    ...(signed ? {
      hardenedRuntime: true, notarize: false,
      entitlements: 'desktop-app/entitlements.macos.plist'
    } : {
      identity: '-', hardenedRuntime: false, notarize: false
    })
  }
};
