// Keep the translated dictionaries structurally identical to the English source.
// Also guard interpolation parameters used for wallet amounts, account IDs, etc.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const directory = path.join(__dirname, '..', 'src', 'assets', 'i18n');
const read = language => JSON.parse(fs.readFileSync(path.join(directory, language + '.json'), 'utf8'));
const flatten = (value, prefix = '', result = {}) => {
  for (const [key, entry] of Object.entries(value)) {
    const fullKey = prefix ? prefix + '.' + key : key;
    if (typeof entry === 'string') {
      result[fullKey] = entry;
    } else {
      assert(entry && typeof entry === 'object' && !Array.isArray(entry), 'Invalid translation node ' + fullKey);
      flatten(entry, fullKey, result);
    }
  }
  return result;
};
const placeholders = text => [...text.matchAll(/{{\s*([^}]+?)\s*}}/g)]
  .map(match => match[1].trim()).sort();

const en = flatten(read('en'));
const languages = ['fr', 'es', 'de', 'zh-Hant', 'nb', 'da', 'nl', 'fi', 'pt-BR', 'it', 'ja', 'ko', 'zh-Hans'];
for (const language of languages) {
  const translation = flatten(read(language));
  assert.deepEqual(Object.keys(translation).sort(), Object.keys(en).sort(), language + ': missing or extra translation keys');
  for (const [key, reference] of Object.entries(en)) {
    const localized = translation[key];
    assert(localized.trim().length > 0, language + ': empty label: ' + key);
    assert.deepEqual(placeholders(localized), placeholders(reference), language + ': interpolation mismatch: ' + key);
    // The Nano single-stroke currency glyph is a Cyrillic letter by Unicode
    // classification: never let translators turn it into a Han/Kana/Hangul character.
    if (['ja', 'ko', 'zh-Hans', 'zh-Hant'].includes(language)) {
      assert.equal(
        (localized.match(/Ӿ/g) || []).length,
        (reference.match(/Ӿ/g) || []).length,
        language + ': modified the Nano U+04FE sign: ' + key
      );
    }
    // Sentence fragments surrounding HTML links must retain their whitespace.
    if (reference.endsWith(' ')) assert(localized.endsWith(' '), language + ': missing trailing space: ' + key);
    if (reference.startsWith(' ')) assert(localized.startsWith(' '), language + ': missing leading space: ' + key);
  }
  console.log('Translation validated: ' + language + ', ' + Object.keys(translation).length + ' entries');
}

// Bluetooth SIG permits translations of its word mark only for Chinese,
// Japanese and Korean. Keep the ® on prominent Latin-script actions, never
// attach ® to the unregistered Simplified Chinese translation (蓝牙).
// An ownership footnote is not a claim that Nault holds a trademark license.
const bluetoothNames = {
  'zh-Hant': '藍牙', 'zh-Hans': '蓝牙', ja: 'ブルートゥース', ko: '블루투스'
};
for (const language of ['en', ...languages]) {
  const strings = read(language);
  const wallet = strings['ui-wallet-setup'];
  const ledger = strings['ui-ledger'];
  const notice = strings['ui-notifications']['bluetooth-unavailable'];
  const expectedWordMark = bluetoothNames[language] || 'Bluetooth®';
  assert.ok(
    wallet['connect-bluetooth'].includes(expectedWordMark) &&
    ledger['reconnect-via-bluetooth'].includes(expectedWordMark) &&
    notice.includes(expectedWordMark),
    language + ': unsupported or missing Bluetooth word mark in a prominent action/notice'
  );
  if (language === 'zh-Hans') {
    assert.doesNotMatch(wallet['connect-bluetooth'], /®/,
      'Do not claim registration for Simplified Chinese 蓝牙');
  }
  const footnote = wallet['bluetooth-trademark-attribution'];
  assert.ok(
    footnote.includes('Bluetooth®') && footnote.includes('Bluetooth SIG, Inc.'),
    language + ': missing Bluetooth SIG ownership attribution'
  );
}
const walletSetupMarkup = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'app', 'components', 'configure-wallet', 'configure-wallet.component.html'), 'utf8'
);
assert.ok(
  walletSetupMarkup.includes("'ui-wallet-setup.bluetooth-trademark-attribution' | transloco") &&
  walletSetupMarkup.includes("selectedImportOption === 'ledger'"),
  'The Ledger wallet configuration must display the Bluetooth ownership footnote'
);
console.log('Bluetooth SIG word marks and attribution validated in all 14 languages');

// The replacement dialog shares its introduction between software and Ledger
// wallets. It must not describe a software wallet as a hardware wallet.
for (const language of ['en', ...languages]) {
  const wallet = read(language)['ui-wallet-setup'];
  assert.doesNotMatch(wallet['overwrite-ledger-before'], /ledger/i,
    language + ': the shared wallet replacement introduction must be wallet-neutral');
}
console.log('Wallet replacement introduction validated in all 14 languages');

// Known Ledger BLE errors are translated for every supported locale, without
// changing Bluetooth transport behavior or hiding unknown diagnostics.
for (const language of ['en', ...languages]) {
  const labels = read(language)['ui-notifications'];
  for (const key of ['ledger-ble-mtu-timeout', 'ledger-ble-connection-timeout',
                     'ledger-ble-disconnected', 'ledger-ble-pairing-help', 'ledger-ble-operation-in-progress']) {
    assert.ok(labels[key]?.trim(), language + ': missing Ledger BLE diagnostic: ' + key);
  }
  assert.ok(labels['ledger-ble-mtu-timeout'].includes('MTU'),
    language + ': preserve the MTU diagnostic category');
}
const notificationSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'app', 'services', 'notification-message.ts'), 'utf8'
);
assert.ok(
  notificationSource.includes('Ledger Bluetooth MTU negotiation timed out; reconnect the device') &&
  notificationSource.includes("translate('ui-notifications.ledger-ble-mtu-timeout')") &&
  notificationSource.includes('return message;'),
  'Keep an actionable localized MTU timeout while preserving unknown diagnostics'
);

// Preserve the selected fiat currency code beside each converted sidebar balance.
const sidebarMarkup = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'app', 'app.component.html'), 'utf8'
);
assert.equal(
  (sidebarMarkup.match(/<span class="estimate-symbol">~<\/span>\{\{ settings\.settings\.displayCurrency \}\}/g) || []).length,
  2,
  'Keep the selected fiat currency code visible in both sidebar balance cards'
);

// Official, language-dependent Nano "accepted here" badge is displayed
// above the QR code. Keep currency glyphs only beside numeric amounts.
const merchantMarkup = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'app', 'components', 'receive', 'receive.component.html'), 'utf8'
).split('<div class="merchant-mode-overlay"')[1];
const receiveSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'app', 'components', 'receive', 'receive.component.ts'), 'utf8'
);
assert.ok(merchantMarkup, 'Merchant mode template must exist');
assert.ok(
  merchantMarkup.includes('class="merchant-mode-accepted-badge"') &&
  merchantMarkup.includes('[src]="merchantModeAcceptedBadgeUrl"') &&
  merchantMarkup.includes("'ui-receive.merchant-accepted-badge-alt' | transloco"),
  'Merchant checkout must use an official Nano accepted-here badge'
);
assert.doesNotMatch(
  merchantMarkup, /ui-receive\.merchant-send-xno|class="merchant-mode-nano-circle-badge"/,
  'Legacy merchant heading and old tiny circle badge must be removed'
);
const localBadgeCodes = {
  en: 'en', fr: 'fr', es: 'es', de: 'de', 'zh-Hant': 'zh-hk',
  nb: 'no', da: 'dk', nl: 'nl', fi: 'fi', 'pt-BR': 'pt-br',
  it: 'it', ja: 'jp', ko: 'kr',
};
const esc = key => /^[a-z]+$/.test(key) ? key : "'" + key + "'";
assert.ok(receiveSource.includes('const NANO_MERCHANT_BADGE_CODES'));
assert.ok(receiveSource.includes('assets/img/merchant-badges/blue-'));
assert.doesNotMatch(receiveSource, /https:\/\/assets\.nano\.org/);
assert.ok(merchantMarkup.includes('@if (merchantModeAcceptedBadgeUrl && !merchantModeAcceptedBadgeLoadFailed)'));
assert.ok(merchantMarkup.includes('(error)="merchantModeHandleBadgeLoadError()"'));
assert.ok(merchantMarkup.includes('href="https://nano.org"') && merchantMarkup.includes('rel="noopener noreferrer"'));
assert.deepEqual([...Object.keys(localBadgeCodes), 'zh-Hans'].sort(), ['en', ...languages].sort());
const badgeDir = path.join(__dirname, '../src/assets/img/merchant-badges');
const hashFile = path.join(__dirname, '../src/assets/legal/third-party/NANO-MERCHANT-BADGES.sha256');
const hashes = fs.readFileSync(hashFile, 'utf8').trim().split('\n');
const badgeFiles = Object.values(localBadgeCodes).map(code => `blue-${code}-var1.svg`).sort();
assert.deepEqual(fs.readdirSync(badgeDir).sort(), badgeFiles);
assert.equal(hashes.length, badgeFiles.length);
for (const [locale, code] of Object.entries(localBadgeCodes)) {
  assert.ok(receiveSource.includes(`${esc(locale)}: '${code}'`), locale + ': incorrect badge mapping');
  const name = `blue-${code}-var1.svg`;
  const content = fs.readFileSync(path.join(badgeDir, name));
  const sha = createHash('sha256').update(content).digest('hex');
  assert.ok(hashes.includes(`${sha}  ${name}`), name + ': official badge hash mismatch');
  assert.match(content.toString(), /^<svg(?:\s|>)/, name + ': invalid SVG');
}
const badgeAssets = require('../ngsw-config.json').assetGroups;
const prefetchIndex = badgeAssets.findIndex(group => group.name === 'merchant-badges');
assert.ok(prefetchIndex >= 0 && prefetchIndex < badgeAssets.findIndex(group => group.name === 'assets'));
assert.equal(badgeAssets[prefetchIndex].installMode, 'prefetch');
assert.deepEqual(badgeAssets[prefetchIndex].resources.files,
  ['/assets/img/merchant-badges/*.svg', '/assets/img/nano-circle-badge-blue.svg']);
assert.ok(
  merchantMarkup.includes('src="assets/img/nano-circle-badge-blue.svg"') &&
  merchantMarkup.includes('merchantModeAcceptedBadgeLoadFailed'),
  'Provide a local offline image fallback'
);
assert.doesNotMatch(
  merchantMarkup, />\x58NO<| \(\x58NO\)|\/ \x58NO/,
  'Merchant payment content should display Nano symbols, not the obsolete ticker'
);
assert.ok(
  merchantMarkup.includes('class="uk-form-icon uk-link-reset uk-link-muted merchant-mode-symbol-icon"') &&
  merchantMarkup.includes('viewBox="0 0 620 820"'),
  'Merchant amount input must contain a visible double-stroke SVG'
);
// Each numeric display has mutually exclusive prefix/suffix branches with
// the same locale and accessible label. There must be no orphan currency mark.
const merchantMarker = side => new RegExp(
  'class="merchant-mode-currency-symbol nano-symbol-affix' + (side === 'before' ? ' nano-symbol-prefix' : '') +
  '" role="img" aria-label="nano" \\*ngIf="settings\\.settings\\.language \\| nanoSymbol:\'' + side + '\' as symbol">\\{\\{ symbol \\}\\}</span>', 'g');
assert.equal((merchantMarkup.match(merchantMarker('before')) || []).length, 3);
assert.equal((merchantMarkup.match(merchantMarker('after')) || []).length, 3);
assert.equal((merchantMarkup.match(/class="merchant-mode-currency-symbol[^"]*"/g) || []).length, 6);
assert.equal((merchantMarkup.match(new RegExp(
  merchantMarker('before').source + '\\s*<span\\s+class="merchant-mode-amount-integer"[\\s\\S]*?</span>\\s*<span\\s+class="merchant-mode-amount-fractional"[\\s\\S]*?</span>\\s*<span ' +
  merchantMarker('after').source, 'g')) || []).length, 3,
  'Each merchant currency mark must surround a numeric amount');
for (const language of ['en', ...languages]) {
  const labels = read(language)['ui-receive'];
  assert.ok(
    labels['merchant-amount-placeholder'].includes('Ӿ'),
    language + ': merchant amount placeholder should display the Nano symbol'
  );
  assert.ok(
    labels['merchant-accepted-badge-alt']?.trim(),
    language + ': the official badge needs accessible translated alternative text'
  );
}
assert.equal(read('fr')['ui-receive']['merchant-accepted-badge-alt'], 'Nano accepté ici');
assert.equal(read('en')['ui-receive']['merchant-accepted-badge-alt'], 'Nano accepted here');
assert.equal(read('zh-Hant')['ui-receive']['merchant-accepted-badge-alt'], '這裏接受 Nano');
for (const key of ['merchant-summary-requested', 'merchant-summary-paid']) {
  assert.ok(
    merchantMarkup.includes("('ui-receive." + key + "' | transloco) + ': ' + (settings.settings.language | nanoSymbol:'before')"),
    'Copied payment summary should use localized Nano symbol placement: ' + key
  );
}
assert.equal((merchantMarkup.match(/\+ \(settings\.settings\.language \| nanoSymbol:'after'\)/g) || []).length, 2);
// Distinct translations prevent an accidental English-only dictionary masquerading
// as Hong Kong Chinese while allowing untranslatable product names and URLs.
const zhHK = flatten(read('zh-Hant'));
const untranslated = Object.keys(en).filter(key => zhHK[key] === en[key]);
assert.deepEqual(untranslated, [
  'configure-app.this-has-to-be-a-valid-work.2-link-work',
  'welcome.any-node-always-available.1.2-link-nault'
], 'Unexpected untranslated Hong Kong Chinese labels');
console.log('Official localized Nano accepted-here badge and currency symbol validated');

// Release summaries are bundled locally and must exist for every supported language.
const releaseNotes = require('../src/assets/release-notes.json');
const currentRelease = require('../package.json').version;
const releaseLanguages = ['en', ...languages].sort();
assert.deepEqual(Object.keys(releaseNotes.labels).sort(), releaseLanguages);
assert.ok(releaseNotes.releases[currentRelease], 'Missing localized release summary for ' + currentRelease);
for (const language of releaseLanguages) {
  for (const key of ['title', 'understood']) {
    assert.ok(releaseNotes.labels[language][key]?.trim(), 'Missing release dialog ' + key + ': ' + language);
  }
}
for (const [version, summaries] of Object.entries(releaseNotes.releases)) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(Object.keys(summaries).sort(), releaseLanguages);
  for (const language of releaseLanguages) {
    assert.ok(typeof summaries[language] === 'string' && summaries[language].trim().length > 0 && summaries[language].length <= 500,
      'Invalid short release summary: ' + version + '/' + language);
  }
}
console.log('Localized release notes validated for ' + currentRelease);

// Automatic system appearance has no manual control in either shared template.
assert.doesNotMatch(sidebarMarkup, /toggleLightMode|dark-mode-click-area|ui-shell\.(light-mode|night-mode)/);
const displaySettingsMarkup = fs.readFileSync(path.join(__dirname, '../src/app/components/configure-app/configure-app.component.html'), 'utf8');
assert.doesNotMatch(displaySettingsMarkup, /selectedNightModeOption|configure-app\.night-mode/);
console.log('Manual light/dark controls removed from sidebar and display settings');

assert.doesNotMatch(sidebarMarkup, /footer-actions|mac-vibrancy-fullscreen-control|pwa-vibrancy-control/);
assert.match(displaySettingsMarkup, /id="desktop-appearance"/);
console.log('Native appearance selection is confined to display settings; footer is branding only');
