const { build } = require('../package.json');
const signed = process.env.NAULT_SIGN_MAC === 'true';

module.exports = {
  appId: build.appId,
  productName: build.productName,
  directories: { ...build.directories, output: 'desktop-app/build-macos' },
  files: ['dist/**/*', 'desktop-app/dist/**/*', 'package.json'],
  protocols: build.protocols,
  publish: null,
  forceCodeSigning: signed,
  mac: {
    target: ['dmg'],
    category: build.mac.category,
    artifactName: build.mac.artifactName,
    // An ad hoc signature is required on Apple Silicon even for local tests.
    identity: signed ? undefined : '-',
    hardenedRuntime: signed,
    notarize: signed,
    extendInfo: {
      NSBluetoothAlwaysUsageDescription: 'Connect to your Ledger Nano X to approve Nano transactions.',
      NSBluetoothPeripheralUsageDescription: 'Connect to your Ledger Nano X via Bluetooth.'
    }
  }
};
