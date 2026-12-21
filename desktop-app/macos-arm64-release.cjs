'use strict';

// Experimental Apple Silicon distribution, deliberately without any update feed.
// Keep the real Nault identity and deep links; share the normal packaging config.
const { build } = require('../package.json');
module.exports = {
  ...build,
  directories: { ...build.directories, output: 'desktop-app/build-macos-arm64' },
  beforePack: async () => {
    require('node:fs').mkdirSync('desktop-app/build-macos-arm64', { recursive: true });
    require('node:child_process').execFileSync('xcrun', [
      'swiftc', '-O', '-target', 'arm64-apple-macosx13.0',
      'desktop-app/native/DeviceUnlock.swift', '-o', 'desktop-app/build-macos-arm64/nault-unlock'
    ]);
  },
  extraResources: [{ from: 'desktop-app/build-macos-arm64/nault-unlock', to: 'nault-unlock' }],
  npmRebuild: false,
  publish: null,
  mac: {
    ...build.mac,
    target: [
      { target: 'dmg', arch: ['arm64'] },
      { target: 'zip', arch: ['arm64'] }
    ],
    artifactName: 'Nault-macOS-${version}-${arch}-experimental.${ext}',
    identity: '-',
    hardenedRuntime: false,
    notarize: false
  }
};
