'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const json = file => JSON.parse(read(file));
const brand = 'Nault by Twister';

test('desktop display branding does not change the existing installed identity', () => {
  const pkg = json('package.json');
  const build = pkg.build;
  assert.equal(pkg.name, 'nault');
  assert.equal(pkg.productName, undefined, 'Do not change the name Electron uses for default userData');
  assert.equal(build.productName, 'Nault');
  assert.equal(build.appId, 'cc.nault');
  assert.equal(pkg.desktopName, 'cc.nault.desktop');
  assert.equal(build.linux.executableName, 'nault');
  assert.equal(build.linux.desktop.entry.Name, brand);
  assert.equal(build.nsis.shortcutName, brand);
  assert.equal(build.nsis.uninstallDisplayName, brand + ' ${version}');
  assert.equal(build.nsis.artifactName, 'Nault-Windows-Setup-${version}.${ext}');
  assert.equal(build.mac.extendInfo.CFBundleDisplayName, brand);
  assert.deepEqual(build.publish, { provider: 'github', owner: 'twister65', repo: 'Nault' });
  assert.deepEqual(build.protocols.schemes, ['nano', 'nanorep', 'nanoseed', 'nanokey', 'nanosign', 'nanoprocess']);
  const main = read('desktop-app/src/desktop-app.ts');
  assert.match(main, /const displayName = 'Nault by Twister'/);
  assert.match(main, /setWalletTitle\(currentWindow, `\$\{displayName\}/);
  assert.doesNotMatch(main, /app\.(?:setName|setPath)\(/);
  const metadata = read('scripts/linux-appstream.cjs');
  assert.ok(metadata.includes('<id>cc.nault.Nault</id>'));
  assert.ok(metadata.includes('<name>' + brand + '</name>'));
  assert.ok(metadata.includes('<launchable type="desktop-id">cc.nault.desktop</launchable>'));
});

test('web display name changes but the installed PWA identity stays the same', () => {
  const main = json('src/assets/favicon/site.webmanifest');
  const alternate = json('src/manifest.webmanifest');
  for (const manifest of [main, alternate]) {
    assert.equal(manifest.name, brand);
    assert.equal(manifest.short_name, 'Nault');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.id, undefined, 'Retain the existing implicit manifest identity');
  }
  assert.equal(main.start_url, '/');
  assert.equal(main.scope, undefined);
  assert.equal(alternate.start_url, './');
  assert.equal(alternate.scope, './');
  const html = read('src/index.html');
  assert.ok(html.includes('<title>' + brand + '</title>'));
  assert.ok(html.includes('href="assets/favicon/site.webmanifest"'));
  for (const attr of ['property="og:title"', 'property="og:site_name"', 'name="apple-mobile-web-app-title"', 'name="application-name"']) {
    assert.ok(html.includes(attr + ' content="' + brand + '"'));
  }
  const shell = read('src/app/app.component.html');
  assert.ok(shell.includes('class="app-name">' + brand + '</span>'));
  assert.ok(shell.includes('href="https://github.com/Nault/Nault"'), 'Keep upstream attribution');
});

test('all supported locales display the new identity in About', () => {
  const dir = path.join(root, 'src/assets/i18n');
  const files = fs.readdirSync(dir).filter(file => file.endsWith('.json'));
  assert.equal(files.length, 14);
  for (const file of files) {
    const labels = json('src/assets/i18n/' + file);
    assert.ok(labels['about-nault'].title.includes(brand), file);
  }
  const native = read('desktop-app/src/lib/desktop-locale.ts');
  const about = [...native.matchAll(/\babout:\s*(['"])(.*?)\1/g)];
  assert.equal(about.length, 14);
  for (const [, , label] of about) assert.ok(label.includes(brand), label);
});


test('wallet export labels and merchant branding reflect the display identity', () => {
  const dir = path.join(root, 'src/assets/i18n');
  for (const file of fs.readdirSync(dir).filter(file => file.endsWith('.json'))) {
    const labels = json('src/assets/i18n/' + file);
    const title = labels['ui-manage-wallet']['export-title'];
    assert.ok(title.trim(), file);
    assert.doesNotMatch(title, /Nault/i, file);
  }
  assert.equal(json('src/assets/i18n/fr.json')['ui-manage-wallet']['export-title'], 'Exporter le portefeuille');
  assert.equal(json('src/assets/i18n/en.json')['ui-manage-wallet']['export-title'], 'Export wallet');
  const merchant = read('src/app/components/receive/receive.component.html');
  const manifest = json('src/assets/favicon/site.webmanifest');
  const icon = 'assets/favicon/' + manifest.icons.find(x => x.sizes === '192x192').src;
  assert.ok(merchant.includes('src="' + icon + '"'), 'Use the installed PWA icon in merchant mode');
  assert.ok(read('src/index.html').includes('src="' + icon + '"'), 'Use the installed PWA icon on launch');
  assert.match(merchant, /class="merchant-mode-logo" role="img" aria-label="Nault by Twister"/);
  assert.match(merchant, /class="merchant-mode-brand-name">Nault<\/span>\s*<span class="merchant-mode-brand-subtitle">by Twister<\/span>/);
  const styles = read('src/app/components/receive/receive.component.css');
  assert.match(styles, /\.merchant-mode-wordmark\s*\{[^}]*flex-direction:\s*column/);
  assert.doesNotMatch(read('src/less/components/dark-mode.less'), /\.merchant-mode-logo\s*\{[^}]*background:\s*url/);
});
