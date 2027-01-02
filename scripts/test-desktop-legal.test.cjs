'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generateDesktopLegal } = require('./generate-desktop-legal.cjs');
const { verifyLegalRelease, verifyLegalLocales } = require('./check-legal-release.cjs');

test('collects installed package notices, preserves the root license and reports gaps', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nault-legal-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (location, content) => {
    const file = path.join(root, location);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  };
  write('package.json', { name: 'nault', version: '2.0.0' });
  write('package-lock.json', { packages: {
    '': { name: 'nault' },
    'node_modules/example': { version: '1.0.0' },
    'node_modules/tool': { version: '2.0.0', dev: true },
    'node_modules/optional': { version: '3.0.0', optional: true },
    'node_modules/reviewed': { version: '1.0.0' },
    'node_modules/other/node_modules/reviewed': { version: '2.0.0' },
    'node_modules/usb': { version: '2.0.3' },
  } });
  write('LICENSE', 'original MIT copyright');
  write('src/assets/legal/notices.json', { status: 'draft' });
  write('docs/legal/release-review.md', 'review');
  write('src/assets/lib/base/DOMPURIFY-LICENSE', 'DOMPurify notice');
  write('src/assets/nano-community-representatives-LICENSE.txt', 'Directory notice');
  write('src/assets/legal/third-party/VENDORED-NOTICES.txt', 'Vendored attribution');
  write('src/assets/legal/third-party/UIkit-3.9.4-LICENSE.txt', 'UIkit MIT');
  write('src/assets/legal/third-party/Montserrat-7.200-OFL.txt', 'Montserrat OFL');
  write('src/assets/legal/third-party/Apache-2.0.txt', 'Apache font license');
  write('src/assets/legal/third-party/CC0-1.0.txt', 'CC0 badge license');
  write('src/assets/legal/third-party/NANO-MERCHANT-BADGES.sha256', 'badge hashes');
  write('src/assets/legal/third-party/NPM-SUPPLEMENTAL-NOTICES.txt',
    '=== reviewed@1.0.0 ===\nDeclared license: MIT\nSource: test source\n\nExact copyright and permission notice\n');
  write('dist/3rdpartylicenses.txt', 'Angular license');
  write('node_modules/reviewed/package.json', {name:'reviewed', version:'1.0.0', license:'MIT'});
  write('node_modules/other/node_modules/reviewed/package.json', {name:'reviewed', version:'2.0.0', license:'MIT'});
  write('node_modules/usb/package.json', {name:'usb', version:'2.0.3', license:'MIT'});
  write('node_modules/usb/LICENSE', 'USB root notice');
  write('node_modules/usb/libusb/COPYING', 'libusb independent license');
  write('node_modules/example/package.json', {name:'example', version:'1.0.0', license:'MIT'});
  write('node_modules/example/LICENSE-MIT', 'preserve exact license');
  write('node_modules/example/NOTICE', 'preserve attribution');
  write('node_modules/tool/package.json', {name:'tool', version:'2.0.0'});
  const result = generateDesktopLegal(root);
  assert.equal(result.components.length, 5);
  assert.deepEqual(result.absent, ['node_modules/optional']);
  assert.ok(result.unresolved.some(x => x.location === 'node_modules/tool'));
  assert.deepEqual(result.supplemental.map(x => x.location), ['node_modules/reviewed']);
  assert.ok(result.unresolved.some(x => x.location === 'node_modules/other/node_modules/reviewed'));
  assert.ok(!result.unresolved.some(x => x.location === 'node_modules/reviewed'));
  assert.deepEqual(result.nestedNativeNotices, [{location:'node_modules/usb', file:'libusb/COPYING'}]);
  const read = file => fs.readFileSync(path.join(root, 'dist/legal', file), 'utf8');
  assert.equal(read('LICENSE'), 'original MIT copyright');
  const notice = read('THIRD-PARTY-NOTICES.txt');
  for (const phrase of ['preserve exact license','preserve attribution','Angular license','DOMPurify notice','Directory notice','Vendored attribution','UIkit MIT','Montserrat OFL','Apache font license','CC0 badge license','badge hashes','Exact copyright and permission notice','libusb independent license']) {
    assert.ok(notice.includes(phrase));
  }
  const sbom = JSON.parse(read('SBOM.cdx.json'));
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.components.length, 5);
  assert.ok(sbom.components.find(x => x.name === 'tool').properties.some(x => x.value === 'true'));
  fs.rmSync(path.join(root, 'node_modules/usb/libusb/COPYING'));
  assert.ok(generateDesktopLegal(root).unresolved.some(x => x.reason === 'Nested native notice missing: libusb/COPYING'));
  // An installed mismatch must not silently produce a misleading SBOM.
  write('node_modules/example/package.json', {name:'example', version:'9.0.0', license:'MIT'});
  assert.throws(() => generateDesktopLegal(root), /Installed version differs from lock/);
});

const notices = require('../src/assets/legal/notices.json');

test('all application languages have six complete localized legal sections', () => {
  assert.doesNotThrow(() => verifyLegalLocales(notices));
  assert.throws(() => verifyLegalLocales({...notices, languages: notices.languages.slice(1)}), /must match/);
  assert.throws(() => verifyLegalLocales({...notices, languages: [...notices.languages, notices.languages[0]]}), /must match/);
  const missingPublisherLabel = structuredClone(notices);
  delete missingPublisherLabel.languages[0].publisherLabel;
  assert.throws(() => verifyLegalLocales(missingPublisherLabel), /Missing publisherLabel/);
  const missingContactLabel = structuredClone(notices);
  delete missingContactLabel.languages[0].contactLabel;
  assert.throws(() => verifyLegalLocales(missingContactLabel), /Missing contactLabel/);
  const incomplete = structuredClone(notices);
  incomplete.languages[0].sections.pop();
  assert.throws(() => verifyLegalLocales(incomplete), /Incomplete legal sections/);
});

test('release gate rejects draft and outstanding blockers; personal publisher details are optional', () => {
  const valid = {
    status: 'approved', pending: [], languages: notices.languages,
    publisher: { name:'Example publisher', contact:'contact@example.invalid', securityContact:'security@example.invalid', contactVerified:true },
    twister32: { retention:'reviewed', logFields:'reviewed', hosting:'reviewed', legalBasis:'reviewed', recipients:'reviewed' }
  };
  assert.doesNotThrow(() => verifyLegalRelease(valid));
  assert.throws(() => verifyLegalRelease({...valid, status:'draft'}), /still a draft/);
  assert.throws(() => verifyLegalRelease({...valid, pending:['review']}), /outstanding blockers/);
  assert.doesNotThrow(() => verifyLegalRelease({...valid, publisher:{name:'', contact:'', securityContact:'', contactVerified:false}}));
  assert.throws(() => verifyLegalRelease({...valid, twister32:{...valid.twister32, retention:null}}), /Twister32 field missing/);
});


test('all localized notices disclose the verified Web Push retention policy', () => {
  assert.doesNotMatch(JSON.stringify(notices), /Banano/i, 'Unrelated co-hosted services must not be included in Nault legal notices');
  assert.match(notices.twister32.retention, /180-day historical notification cutoff/);
  assert.match(notices.twister32.retention, /24-hour delivery TTL/);
  assert.match(notices.twister32.retention, /no scheduled expiry/);
  assert.match(notices.twister32.retention, /next successful backup/);
  for (const locale of notices.languages) {
    const section = locale.sections[4].body;
    assert.doesNotMatch(section, /Google|Mozilla|Apple|Microsoft/i, `Use generic browser push service wording in ${locale.lang}`);
    for (const token of ['180', '24', '60', 'USB']) {
      assert.ok(section.includes(token), `Missing ${token} in ${locale.lang}`);
    }
  }
});


// Notices are prose: a URL may be followed by locale-specific punctuation.
const noticeUrls = /https?:\/\/[^\s)；。]+/gu;

function hasExpectedRepoUrl(publisher) {
  return (publisher.match(noticeUrls) || []).some(candidate => {
    try {
      const parsed = new URL(candidate.replace(/;$/, ''));
      const normalizedPath = parsed.pathname.endsWith('/') ? parsed.pathname.slice(0, -1) : parsed.pathname;
      return parsed.protocol === 'https:' && parsed.hostname === 'github.com'
        && parsed.port === '' && parsed.username === '' && parsed.password === ''
        && parsed.search === '' && parsed.hash === ''
        && normalizedPath === '/twister65/Nault';
    } catch {
      return false;
    }
  });
}

test('repository URL validation checks the actual protocol, host and path', () => {
  for (const text of [
    'https://github.com/twister65/Nault',
    'https://github.com/twister65/Nault/;',
    'https://github.com/twister65/Nault；官方分发渠道',
  ]) {
    assert.ok(hasExpectedRepoUrl(text), text);
  }
  for (const text of [
    'https://example.invalid/https://github.com/twister65/Nault',
    'https://github.com.example.invalid/twister65/Nault',
    'https://github.com@evil.example/twister65/Nault',
    'https://evil.example/?next=https://github.com/twister65/Nault',
    'http://github.com/twister65/Nault',
    'https://github.com:1234/twister65/Nault',
    'https://github.com/twister65/Nault-other',
    'https://github.com/twister65/Nault?next=evil',
  ]) {
    assert.equal(hasExpectedRepoUrl(text), false, text);
  }
});

test('all localized notices identify the fork and describe compatible Web Push browsers', () => {
  for (const locale of notices.languages) {
    const publisher = locale.sections[0].body;
    assert.ok(publisher.startsWith('Nault by Twister'), locale.lang);
    assert.match(publisher.replaceAll('Nault by Twister', '').replace(noticeUrls, ''), /Nault/, 'Original project must be identified: ' + locale.lang);
    assert.ok(hasExpectedRepoUrl(publisher), locale.lang);
    for (const section of locale.sections.slice(1)) {
      assert.doesNotMatch(section.body.replaceAll('Nault by Twister', ''), /Nault/, 'Use fork name: ' + locale.lang);
    }
    for (const browser of ['Chrome', 'Firefox', 'Edge', 'Safari', 'iOS/iPadOS 16.4']) {
      assert.ok(locale.sections[4].body.includes(browser), 'Missing compatibility information: ' + locale.lang + ' ' + browser);
    }
  }
  assert.match(notices.languages.find(x => x.lang === 'fr').sections[0].body, /concernent exclusivement cette version/);
  assert.match(notices.languages.find(x => x.lang === 'en').sections[0].body, /do not apply to the original project/);
});

test('wallet terms explain user responsibility, credential loss and recipient verification', () => {
  const localizedTerms = {
    fr: ['responsabilité', 'clé d’accès', 'carnet d’adresses'],
    en: ['responsibility', 'passkey', 'address book'],
    de: ['Verantwortung', 'Passkey', 'Adressbuch'],
    es: ['responsabilidad', 'passkey', 'libreta de direcciones'],
    it: ['responsabilità', 'passkey', 'rubrica'],
    'pt-BR': ['responsabilidade', 'passkey', 'catálogo de endereços'],
    da: ['ansvar', 'passkey', 'adressebogen'],
    nb: ['ansvar', 'passnøkkel', 'adresseboken'],
    nl: ['verantwoordelijkheid', 'passkey', 'adresboek'],
    fi: ['vastuulla', 'passkey', 'osoitekirjan'],
    ja: ['責任', 'パスキー', 'アドレス帳'],
    ko: ['책임', '패스키', '주소록'],
    'zh-Hans': ['责任', '通行密钥', '地址簿'],
    'zh-Hant': ['責任', '通行密鑰', '地址簿'],
  };
  assert.deepEqual(Object.keys(localizedTerms).sort(), notices.languages.map(x => x.lang).sort());
  for (const locale of notices.languages) {
    for (const term of localizedTerms[locale.lang]) {
      assert.ok(locale.sections[1].body.includes(term), locale.lang + ': ' + term);
    }
  }
  const fr = notices.languages.find(x => x.lang === 'fr').sections[1].body;
  const en = notices.languages.find(x => x.lang === 'en').sections[1].body;
  assert.match(fr, /Dans les limites permises par la loi applicable.*droits impératifs/);
  assert.match(en, /To the extent permitted by applicable law.*mandatory rights/);
  assert.match(fr, /perte ou à la divulgation.*erreurs de destinataire ou de montant/);
  assert.match(en, /loss or disclosure.*recipient or amount errors/);
});

test('public notices describe hosting without exposing the internal hostname and link to Bitrequest privacy information', () => {
  assert.doesNotMatch(JSON.stringify(notices), /Debian-salon/i);
  assert.match(notices.twister32.hosting, /personal server running Debian Linux/);
  for (const locale of notices.languages) {
    assert.ok(locale.sections[4].body.includes('Debian Linux'), locale.lang);
    const urls = locale.sections[3].body.match(/https:\/\/[^\s)]+/g) || [];
    const hasExpectedPrivacyUrl = urls.some(text => {
      try {
        const parsed = new URL(text);
        return parsed.protocol === 'https:'
          && parsed.hostname === 'www.bitrequest.io'
          && parsed.pathname === '/privacy/';
      } catch {
        return false;
      }
    });
    assert.ok(hasExpectedPrivacyUrl, locale.lang);
  }
});

test('release notices retain private security reporting and omit the development diagnostic section', () => {
  for (const locale of notices.languages) {
    assert.equal(locale.sections.length, 6, locale.lang);
    assert.ok(locale.sections[5].body.includes('SECURITY.md'), locale.lang);
    assert.ok(locale.sections[4].body.includes('SQLite'), locale.lang);
  }
});

test('operator-approved legal bases are recorded', () => {
  assert.match(notices.twister32.legalBasis, /Operator-approved purpose-specific policy and balancing assessment/);
  for (const token of ['Article 6(1)(f)', 'Article 6(1)(a)', 'Article 6(1)(c)']) {
    assert.ok(notices.twister32.legalBasis.includes(token));
  }
  const en = notices.languages.find(x => x.lang === 'en').sections[4].body;
  const fr = notices.languages.find(x => x.lang === 'fr').sections[4].body;
  assert.match(en, /legitimate interests.*revocable consent.*legal obligations/);
  assert.match(fr, /intérêt légitime.*consentement révocable.*obligations légales/);
});

test('contact correspondence retention is disclosed separately from Web Push history', () => {
  assert.match(notices.twister32.retention, /maximum 180 days after request closure/);
  for (const locale of notices.languages) {
    assert.ok(locale.sections[4].body.split('180').length >= 4, locale.lang);
  }
  assert.match(notices.languages.find(x => x.lang === 'fr').sections[4].body, /courriels.*180 jours après leur clôture.*obligation légale.*incident de sécurité non résolu/);
  assert.match(notices.languages.find(x => x.lang === 'en').sections[4].body, /Email correspondence.*180 days after closure.*legal obligation.*unresolved security incident/);
});

test('all production renderers include root and vendored legal assets', () => {
  const project = require('../angular.json').projects.nault.architect.build;
  for (const assets of [project.options.assets, project.configurations['macos-remote-pow'].assets]) {
    assert.ok(assets.some(a => a && a.glob === 'LICENSE' && a.input === '.' && a.output === 'assets/legal'));
    assert.ok(assets.some(a => a === 'src/assets' || (a.input === 'src/assets' && a.output === 'assets')));
  }
  for (const file of ['VENDORED-NOTICES.txt', 'UIkit-3.9.4-LICENSE.txt', 'Montserrat-7.200-OFL.txt', 'Apache-2.0.txt', 'CC0-1.0.txt', 'NANO-MERCHANT-BADGES.sha256', 'NPM-SUPPLEMENTAL-NOTICES.txt']) {
    assert.ok(fs.readFileSync(path.join(__dirname, '../src/assets/legal/third-party', file), 'utf8').trim());
  }
});

test('packaged inventory distinguishes ASAR files from installed-only entries and preserves review gaps', async t => {
  const asar = require('@electron/asar');
  const { inspectPackagedLegal } = require('./inspect-packaged-legal.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nault-packaged-legal-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (location, content) => {
    const file = path.join(root, location);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  };
  write('source/node_modules/example/package.json', {name:'example', version:'1.0.0'});
  write('source/node_modules/example/LICENSE', 'example notice');
  write('source/node_modules/example/build/example.node', 'native fixture');
  write('source/node_modules/relocated/package.json', {name:'relocated', version:'1.0.0'});
  write('source/node_modules/unknown/package.json', {name:'unknown', version:'1.0.0'});
  write('source/node_modules/example/test/package.json', {name:'not-a-dependency'});
  write('resources/legal/SBOM.cdx.json', {components:[
    {'bom-ref':'node_modules/example',name:'example',version:'1.0.0'},
    {'bom-ref':'node_modules/build-tool',name:'build-tool',version:'1.0.0'},
    {'bom-ref':'node_modules/parent/node_modules/relocated',name:'relocated',version:'1.0.0'},
    {'bom-ref':'node_modules/other/node_modules/relocated',name:'relocated',version:'1.0.0'},
    {'bom-ref':'node_modules/relocated',name:'relocated',version:'2.0.0'}
  ]});
  write('resources/legal/license-review.json', {unresolved:[
    {location:'node_modules/example',reason:'notice review'},
    {location:'node_modules/parent/node_modules/relocated',reason:'candidate notice review'},
    {location:'node_modules/relocated',reason:'different version — must not inherit'}
  ]});
  write('LICENSE.electron.txt', 'Electron fixture');
  await asar.createPackageWithOptions(path.join(root, 'source'), path.join(root, 'resources/app.asar'), {unpack:'*.node'});
  const report = inspectPackagedLegal(path.join(root, 'resources'));
  assert.equal(report.packages.length, 3);
  assert.equal(report.packages[0].matchesInstalled, true);
  assert.deepEqual(report.packages[0].rootNoticeFiles, ['node_modules/example/LICENSE']);
  assert.deepEqual(report.packages[0].reviewReasons, ['notice review']);
  const relocated = report.packages.find(p => p.name === 'relocated');
  assert.equal(relocated.matchesInstalled, false);
  assert.deepEqual(relocated.installedCandidates, [
    'node_modules/parent/node_modules/relocated', 'node_modules/other/node_modules/relocated'
  ]);
  assert.deepEqual(relocated.reviewReasons, ['candidate notice review']);
  assert.deepEqual(report.unresolvedPackagedLocations, ['node_modules/example', 'node_modules/relocated', 'node_modules/unknown']);
  assert.deepEqual(report.relocatedCandidateLocations, ['node_modules/relocated']);
  assert.deepEqual(report.locationsWithoutInstalledIdentity, ['node_modules/unknown']);
  assert.deepEqual(report.unresolvedNoticeLocations, ['node_modules/example', 'node_modules/relocated']);
  assert.deepEqual(report.installedLocationsWithoutPackagedManifest, [
    'node_modules/build-tool', 'node_modules/parent/node_modules/relocated', 'node_modules/other/node_modules/relocated'
  ]);
  assert.equal(report.nativeModules.length, 1);
  assert.equal(report.nativeModules[0].storage, 'app.asar.unpacked');
  assert.match(report.nativeModules[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(report.runtimeNotices[0].present, true);
  assert.equal(report.runtimeNotices[1].present, false);
  write('source/dist/assets/lib/musig-nano/musig_nano.wasm.b64', 'retired fixture');
  await asar.createPackageWithOptions(path.join(root, 'source'), path.join(root, 'resources/app.asar'), {unpack:'*.node'});
  asar.uncache(path.join(root, 'resources/app.asar'));
  assert.throws(() => inspectPackagedLegal(path.join(root, 'resources')), /Retired multisignature assets in ASAR/);
  fs.rmSync(path.join(root, 'source/dist'), {recursive: true});
  write('source/node_modules/hermes-channel/package.json', {name:'hermes-channel', version:'0.0.6'});
  await asar.createPackageWithOptions(path.join(root, 'source'), path.join(root, 'resources/app.asar'), {unpack:'*.node'});
  asar.uncache(path.join(root, 'resources/app.asar'));
  assert.throws(() => inspectPackagedLegal(path.join(root, 'resources')), /Retired multisignature assets in ASAR/);
  fs.rmSync(path.join(root, 'source/node_modules/hermes-channel'), {recursive: true});
  write('source/node_modules/node-hid/bin/darwin-x64-82/node-hid.node', 'obsolete prebuild fixture');
  await asar.createPackageWithOptions(path.join(root, 'source'), path.join(root, 'resources/app.asar'), {unpack:'*.node'});
  asar.uncache(path.join(root, 'resources/app.asar'));
  assert.throws(() => inspectPackagedLegal(path.join(root, 'resources')), /Obsolete node-hid prebuild in ASAR/);
});

test('LedgerJS supplemental notice contains the exact common upstream license blob', () => {
  const { createHash } = require('node:crypto');
  const text = fs.readFileSync(path.join(__dirname, '../src/assets/legal/third-party/NPM-SUPPLEMENTAL-NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n');
  const marker = '--- LedgerJS common upstream license text ---\n\n';
  const sections = text.split(marker);
  assert.equal(sections.length, 2);
  const bytes = Buffer.from(sections[1], 'utf8');
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'),
    '8f71f43fee3f78649d238238cbde51e6d7055c82');
  for (const name of ['devices@7.0.2', 'errors@6.11.0', 'hw-transport@6.27.5',
    'hw-transport-node-hid@6.27.5', 'hw-transport-node-hid-noevents@6.27.5',
    'hw-transport-web-ble@6.27.5', 'hw-transport-webhid@6.27.5', 'hw-transport-webusb@6.27.5']) {
    assert.ok(sections[0].includes('=== @ledgerhq/' + name + ' ===\nDeclared license: Apache-2.0'));
  }
});

test('vendored WebGL PoW notice preserves exact upstream MIT license', () => {
  const { createHash } = require('node:crypto');
  const text = fs.readFileSync(path.join(__dirname, '../src/assets/legal/third-party/VENDORED-NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n');
  const marker = 'Original MIT notice, reproduced unchanged:\n\n';
  const parts = text.split(marker);
  assert.equal(parts.length, 2);
  const end = parts[1].indexOf('\nBLAKE.js 1.0.1');
  assert.ok(end > 0);
  const bytes = Buffer.from(parts[1].slice(0, end), 'utf8');
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'),
    'd4c99d95f5a3eae69bd58a1b1880ddd1567faabf');
});

test('Nanoidenticons redistribution preserves MIT terms and original authorship credit', () => {
  const text = fs.readFileSync(path.join(__dirname, '../src/assets/legal/third-party/VENDORED-NOTICES.txt'), 'utf8');
  const section = text.split('Nanoidenticons 2.0.0 (MIT attribution and redistribution notice)\n')[1];
  assert.ok(section, 'Nanoidenticons notice missing');
  assert.match(section, /Copyright \(c\) keerifox/);
  for (const author of ['Erin Dachtler', 'Alex Van de Sande', 'download13']) {
    assert.ok(section.includes(author), `Missing original credit: ${author}`);
  }
  assert.match(section, /package\.json explicitly declares MIT/);
  assert.match(section, /Permission is hereby granted, free of charge/);
  assert.match(section, /The above copyright notice and this permission notice shall be included/);
  assert.match(section, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.match(section, /ebf24dcfe39f18d4a01cc89f5f6c3f498e40bdbc/);
});

test('retired font formats are absent and modern font fallbacks remain', () => {
  const fonts = path.join(__dirname, '../src/assets/fonts');
  const files = fs.readdirSync(fonts);
  assert.equal(files.length, 21);
  for (const ext of ['.woff2', '.woff', '.ttf']) {
    assert.equal(files.filter(name => name.endsWith(ext)).length, 7);
  }
  assert.ok(!files.some(name => /\\.(?:eot|svg)$/.test(name)));
  const css = fs.readFileSync(path.join(__dirname, '../src/less/components/font.less'), 'utf8');
  assert.doesNotMatch(css, /\\.(?:eot|svg)/);
});

test('retired USB event transport and libusb prebuild packages are not locked', () => {
  const pkg = require('../package.json');
  const lock = require('../package-lock.json');
  for (const name of ['usb', '@ledgerhq/hw-transport-node-hid']) {
    assert.ok(!pkg.dependencies[name]);
    assert.ok(!Object.keys(lock.packages).some(location => location.endsWith('/' + name)));
    assert.ok(!lock.dependencies[name]);
  }
  assert.equal(pkg.dependencies['@ledgerhq/hw-transport-node-hid-noevents'], '6.27.5');
  assert.equal(lock.packages['node_modules/@ledgerhq/hw-transport-node-hid-noevents'].version, '6.27.5');
});


test('desktop packaging excludes only the obsolete node-hid Intel prebuild', () => {
  const { getNodeModuleFileMatcher } = require('app-builder-lib/out/fileMatcher');
  const root = path.resolve(__dirname, '..');
  const configs = [
    require('../package.json').build,
    require('../desktop-app/windows-bluetooth.json'),
    require('../desktop-app/macos-bluetooth.json'),
    require('../desktop-app/macos-arm64-camera-test.json'),
    require('../desktop-app/macos-arm64-release.cjs')
  ];
  const fileStat = {isDirectory: () => false};
  for (const config of configs) {
    const filter = getNodeModuleFileMatcher(root, root, s => s, {}, {
      config, debugLogger: {isEnabled: false}
    }).createFilter();
    for (const prefix of ['node_modules/node-hid', 'node_modules/@ledgerhq/hw-transport-node-hid-noevents/node_modules/node-hid']) {
      assert.equal(filter(path.join(root, prefix, 'bin/darwin-x64-82/node-hid.node'), fileStat), false);
      for (const file of ['build/Release/HID.node', 'build/Release/HID_hidraw.node', 'hidapi/LICENSE.txt', 'nodehid.js']) {
        assert.equal(filter(path.join(root, prefix, file), fileStat), true);
      }
    }
  }
});
