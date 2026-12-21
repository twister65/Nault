'use strict';

// Experimental Apple Silicon distribution, deliberately without any update feed.
// Keep the real Nault identity and deep links; share the normal packaging config.
const { build } = require('../package.json');
module.exports = {
  ...build,
  directories: { ...build.directories, output: 'desktop-app/build-macos-arm64' },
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
