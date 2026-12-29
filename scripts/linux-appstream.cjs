const fs = require('node:fs/promises');
const path = require('node:path');
const { verifyDesktopPowTarget } = require('./check-remote-pow-build.cjs');

module.exports = async ({ electronPlatformName, packager, outDir }) => {
  // The actual packaging target, not the build host, is authoritative here.
  verifyDesktopPowTarget(electronPlatformName, path.resolve(__dirname, '../dist'));
  if (electronPlatformName !== 'linux') return;

  const { version } = packager.appInfo;
  const epoch = process.env.SOURCE_DATE_EPOCH;
  const date = new Date(epoch ? Number(epoch) * 1000 : Date.now()).toISOString().slice(0, 10);
  const metadata = `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>cc.nault.Nault</id>
  <metadata_license>MIT</metadata_license>
  <project_license>MIT</project_license>
  <name>Nault by Twister</name>
  <summary>Manage your Nano cryptocurrency wallet</summary>
  <developer id="com.github.twister65">
    <name>Twister32</name>
  </developer>
  <description>
    <p>Send and receive Nano, manage accounts and review transactions with Nault by Twister.
    Connect a Ledger hardware wallet over USB or Bluetooth to sign transactions.</p>
  </description>
  <launchable type="desktop-id">cc.nault.desktop</launchable>
  <categories><category>Office</category><category>Finance</category></categories>
  <icon type="stock">nault</icon>
  <url type="homepage">https://github.com/twister65/Nault</url>
  <url type="bugtracker">https://github.com/twister65/Nault/issues</url>
  <releases>
    <release version="${version}" date="${date}"/>
  </releases>
</component>
`;
  await fs.writeFile(path.join(outDir, 'cc.nault.Nault.metainfo.xml'), metadata);
};
