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

test('all supported icon sizes derive from the approved shield and tornado', () => {
  const bytes = file => fs.readFileSync(path.join(root, file));
  const png = (file, size) => {
    const data = bytes(file);
    assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file);
    assert.equal(data.readUInt32BE(16), size, file);
    assert.equal(data.readUInt32BE(20), size, file);
    return data;
  };
  png('branding/nault-by-twister.png', 1254);
  png('desktop-app/assets/icon.png', 1024);
  for (const [file, prefix] of [
    ['src/assets/favicon/site.webmanifest', 'src/assets/favicon/'],
    ['src/manifest.webmanifest', 'src/'],
  ]) {
    for (const icon of json(file).icons) {
      png(prefix + icon.src, Number(icon.sizes.split('x')[0]));
    }
  }
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    png('desktop-app/assets/linux/' + size + 'x' + size + '.png', size);
  }
  for (const [file, size] of [
    ['favicon-16x16.png', 16], ['favicon-32x32.png', 32],
    ['apple-touch-icon.png', 180], ['mstile-150x150.png', 150],
  ]) png('src/assets/favicon/' + file, size);
  assert.deepEqual(bytes('desktop-app/assets/linux/512x512.png'), bytes('src/assets/favicon/android-chrome-512x512.png'));
  const ico = bytes('src/assets/favicon/favicon.ico');
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 6);
  const sizes = Array.from({ length: 6 }, (_, index) => {
    const offset = 6 + 16 * index;
    assert.equal(ico[offset], ico[offset + 1]);
    return ico[offset] || 256;
  }).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 32, 48, 64, 128, 256]);
  const outline = file => {
    const match = read(file).match(/fill-rule="evenodd" d="([^"]+)"/);
    assert.ok(match, file);
    return match[1];
  };
  const expected = outline('branding/nault-by-twister.svg');
  for (const file of [
    'src/assets/favicon/safari-pinned-tab.svg',
    'src/assets/img/nault-logo-solo.svg',
    'src/assets/img/nault-logo-solo-simple.svg',
    'src/assets/img/nault-logo.svg',
    'src/assets/img/nault-logo-night-mode.svg',
  ]) assert.equal(outline(file), expected, file);
});

test('shield is closed around the three separate tornado shapes', () => {
  const outline = read('branding/nault-by-twister.svg').match(/fill-rule="evenodd" d="([^"]+)"/)[1];
  const contours = [...outline.matchAll(/M([^Z]+)Z/g)].map(match => {
    const points = match[1].split('L').map(pair => pair.split(' ').map(Number));
    const area = points.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = points[(i + 1) % points.length];
      return sum + x * nextY - y * nextX;
    }, 0) / 2;
    return { points, area };
  }).sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  assert.equal(contours.length, 5, 'outer shield, enclosed transparent interior and three tornado shapes');
  const [outside, inside, ...tornado] = contours;
  assert.ok(outside.area * inside.area < 0, 'shield must have an enclosed interior contour');
  const contains = (polygon, [x, y]) => polygon.reduce((hit, [ax, ay], index) => {
    const [bx, by] = polygon[(index + 1) % polygon.length];
    return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !hit : hit;
  }, false);
  assert.ok(inside.points.every(point => contains(outside.points, point)), 'inner shield must be enclosed');
  for (const shape of tornado) {
    assert.ok(shape.points.every(point => contains(inside.points, point)), 'tornado must remain inside shield');
  }
});

test('ordinary application icons have transparent backgrounds; only maskable icons are opaque', () => {
  const { inflateSync } = require('node:zlib');
  const transparent = file => {
    const data = fs.readFileSync(path.join(root, file));
    assert.equal(data[24], 8, file);
    assert.equal(data[25], 6, file + ': RGBA PNG required');
    assert.equal(data[28], 0, file + ': non-interlaced PNG required');
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    const chunks = [];
    for (let offset = 8; offset < data.length;) {
      const len = data.readUInt32BE(offset);
      if (data.toString('ascii', offset + 4, offset + 8) === 'IDAT') {
        chunks.push(data.subarray(offset + 8, offset + 8 + len));
      }
      offset += len + 12;
    }
    const raw = inflateSync(Buffer.concat(chunks));
    const stride = 4 * width;
    assert.equal(raw.length, (stride + 1) * height, file);
    let previous = Buffer.alloc(stride);
    let opaque = 0;
    let clear = 0;
    const paeth = (a, b, c) => {
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y++) {
      const offset = y * (stride + 1);
      const filter = raw[offset];
      assert.ok(filter <= 4, file);
      const row = Buffer.from(raw.subarray(offset + 1, offset + 1 + stride));
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? row[x - 4] : 0;
        const b = previous[x];
        const c = x >= 4 ? previous[x - 4] : 0;
        row[x] += [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
      }
      if (y === 0 || y === height - 1) {
        assert.equal(row[3], 0, file + ': left corner');
        assert.equal(row[stride - 1], 0, file + ': right corner');
      }
      for (let x = 3; x < stride; x += 4) {
        if (row[x] === 255) opaque++;
        if (row[x] === 0) clear++;
      }
      previous = row;
    }
    assert.ok(opaque > 0 && clear > width * height / 3, file);
  };
  transparent('branding/nault-by-twister-transparent.png');
  transparent('desktop-app/assets/icon.png');
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    transparent('desktop-app/assets/linux/' + size + 'x' + size + '.png');
  }
  for (const file of fs.readdirSync(path.join(root, 'src/assets/favicon')).filter(x => x.endsWith('.png'))) {
    transparent('src/assets/favicon/' + file);
  }
  const manifest = json('src/manifest.webmanifest');
  assert.equal(manifest.icons.filter(icon => icon.purpose === 'any').length, 2);
  for (const icon of manifest.icons) {
    if (icon.purpose === 'any') transparent('src/' + icon.src);
    else {
      assert.equal(icon.purpose, 'maskable');
      assert.equal(fs.readFileSync(path.join(root, 'src', icon.src))[25], 2, icon.src);
    }
  }
  for (const file of ['branding/nault-by-twister.svg', ...[
    'nault-logo.svg', 'nault-logo-night-mode.svg', 'nault-logo-solo.svg', 'nault-logo-solo-simple.svg',
  ].map(name => 'src/assets/img/' + name)]) {
    assert.doesNotMatch(read(file), /<rect\b/, file);
  }
});

test('versioned PWA icon URLs preserve identity and match the approved artwork', () => {
  const directory = path.join(root, 'src/assets/favicon');
  assert.match(read('src/index.html'), /<link rel="apple-touch-icon" sizes="180x180" href="assets\/favicon\/nault-twister-v2-180x180\.png">/);
  assert.deepEqual(fs.readFileSync(path.join(directory, 'nault-twister-v2-180x180.png')),
    fs.readFileSync(path.join(directory, 'apple-touch-icon.png')));
  const manifest = json('src/assets/favicon/site.webmanifest');
  const alternate = json('src/manifest.webmanifest');
  for (const size of [192, 512]) {
    const name = 'nault-twister-v2-' + size + 'x' + size + '.png';
    assert.equal(manifest.icons.find(icon => icon.sizes === size + 'x' + size).src, name);
    assert.ok(alternate.icons.some(icon => icon.purpose === 'any' && icon.src === 'assets/favicon/' + name));
    assert.deepEqual(fs.readFileSync(path.join(directory, name)),
      fs.readFileSync(path.join(directory, 'android-chrome-' + size + 'x' + size + '.png')));
  }
});

test('navigation footer links to the official PWA with the shared transparent icon', () => {
  const shell = read('src/app/app.component.html');
  const link = shell.match(/<a class="app-brand" href="([^"]+)" target="_blank" rel="noopener noreferrer">([\s\S]*?)<\/a>/);
  assert.ok(link);
  assert.equal(new URL(link[1]).href, 'https://twister32.changeip.org/');
  const manifest = json('src/assets/favicon/site.webmanifest');
  const icon = 'assets/favicon/' + manifest.icons.find(x => x.sizes === '192x192').src;
  assert.ok(link[2].includes('src="' + icon + '"'));
  assert.match(link[2], /<img[^>]*alt=""[^>]*>\s*<span>Nault by Twister<\/span>/);
});

test('welcome security summary reflects encrypted recovery, startup authentication and passkeys in every locale', () => {
  const dir = path.join(root, 'src/assets/i18n');
  const files = fs.readdirSync(dir).filter(file => file.endsWith('.json'));
  assert.equal(files.length, 14);
  for (const file of files) {
    const features = json('src/assets/i18n/' + file).welcome['advanced-security-features'];
    assert.match(features['1'], /Ledger.*Nano S Plus.*Nano X/);
    assert.match(features['2'], /Touch ID/);
    assert.match(features['3'], /AES-256-GCM.*Argon2id/);
    assert.match(features['3'], /PBKDF2/);
    assert.ok(features['secret-recovery'].trim(), file + ': missing secret recovery summary');
    assert.match(features['encrypted-recovery'], /\.nault/);
    assert.match(features['encrypted-recovery'], /QR|二维码/);
    assert.match(features['4'], /Ledger/);
    assert.match(features['secure-enclave'], /Secure Enclave/);
    assert.match(features['webauthn-prf'], /WebAuthn PRF/);
  }
  const fr = json('src/assets/i18n/fr.json').welcome['advanced-security-features'];
  assert.match(fr['2'], /clé d['’]accès facultative.*selon la compatibilité.*ne remplace pas la sauvegarde/i);
  assert.match(fr['3'], /AES-256-GCM et Argon2id.*PBKDF2.*déverrouillage réussi par mot de passe/);
  assert.match(fr['secret-recovery'], /sans affichage.*seed.*saisie masquée/);
  assert.match(fr['encrypted-recovery'], /\.nault.*obligatoire.*QR code chiffré/);
  assert.equal(fr['4'], 'Authentification obligatoire à l’ouverture d’un portefeuille configuré, avec ou sans Ledger.');
  assert.equal(json('src/assets/i18n/en.json').welcome['advanced-security-features']['4'],
    'Mandatory authentication when opening a configured wallet, with or without Ledger.');
  const welcome = read('src/app/welcome/welcome.component.html');
  assert.match(welcome, /welcome\.advanced-security-features\.3[\s\S]*?welcome\.advanced-security-features\.secret-recovery[\s\S]*?welcome\.advanced-security-features\.encrypted-recovery[\s\S]*?welcome\.advanced-security-features\.secure-enclave[\s\S]*?welcome\.advanced-security-features\.webauthn-prf[\s\S]*?welcome\.advanced-security-features\.4/);
});


test('legal footer opens the existing local document and not another site', () => {
  const shell = read('src/app/app.component.html');
  assert.match(shell, /<a class="legal-footer-link" routerLink="\/legal-notices" routerLinkActive="active" ariaCurrentWhenActive="page">\{\{ 'about-nault.legal-notices' \| transloco \}\}<\/a>/);
  assert.match(read('src/app/app-routing.module.ts'), /path: 'legal-notices', component: AboutNaultComponent, data: \{ legalOnly: true \}/);
  const about = read('src/app/components/about-nault/about-nault.component.html');
  assert.equal((about.match(/@for \(section of notice.sections;/g) || []).length, 1);
  assert.match(about, /<details \[attr.lang\]="notice.lang" \[open\]="legalOnly">/);
  assert.match(about, /legalNotices.status !== 'approved'/);
  assert.match(read('src/app/components/about-nault/about-nault.component.ts'), /ngOnInit\(\): void \{[\s\S]*?if \(this.legalOnly\) return;/);
});

test('versioned browser favicons and rich-link preview use the new branding', () => {
  const html = read('src/index.html');
  const bytes = file => fs.readFileSync(path.join(root, file));
  for (const [legacy, versioned] of [
    ['favicon-16x16.png', 'nault-twister-v2-16x16.png'],
    ['favicon-32x32.png', 'nault-twister-v2-32x32.png'],
    ['favicon.ico', 'nault-twister-v2.ico'],
    ['safari-pinned-tab.svg', 'nault-twister-v2-pinned-tab.svg'],
  ]) {
    assert.ok(html.includes('href="assets/favicon/' + versioned + '"'));
    assert.ok(!html.includes('href="assets/favicon/' + legacy + '"'));
    assert.deepEqual(bytes('src/assets/favicon/' + versioned), bytes('src/assets/favicon/' + legacy));
  }
  const image = 'src/assets/img/nault-twister-v2-preview.png';
  assert.match(html, /property="og:image" content="https:\/\/twister32\.changeip\.org\/assets\/img\/nault-twister-v2-preview\.png"/);
  assert.match(html, /property="og:image:width" content="1280"/);
  assert.match(html, /property="og:image:height" content="640"/);
  const preview = bytes(image);
  assert.equal(preview.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(preview.readUInt32BE(16), 1280);
  assert.equal(preview.readUInt32BE(20), 640);
  assert.equal(preview[25], 2, 'Rich-link preview uses an opaque canvas');
  assert.deepEqual(preview, bytes('src/assets/img/preview.png'));
});
