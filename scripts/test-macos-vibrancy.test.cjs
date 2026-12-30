const test = require('node:test');
const assert = require('node:assert/strict');
const { allowsMacVibrancy, macVibrancyWindowOptions, applyMacVibrancyAppearance, nativeFullscreenAccelerator, exitVibrancyFullscreen } = require('../desktop-app/src/lib/macos-vibrancy.ts');

test('macOS material is enabled only with both accessibility settings off', () => {
  assert.equal(allowsMacVibrancy('darwin', false, false), true);
  for (const reduced of [true, undefined, null, false]) {
    for (const contrast of [true, undefined, null, false]) {
      if (reduced === false && contrast === false) continue;
      assert.equal(allowsMacVibrancy('darwin', reduced, contrast), false);
    }
  }
});
test('other platforms are always opaque', () => {
  for (const platform of ['linux', 'win32', 'freebsd', 'web']) {
    assert.equal(allowsMacVibrancy(platform, false, false), false);
  }
});

test('native macOS compositor is initialized with vibrancy and an opaque bootstrap', () => {
  assert.deepEqual(macVibrancyWindowOptions('darwin'), {
    titleBarStyle: 'hiddenInset',
    titleBarOverlay: true,
    vibrancy: 'menu',
    visualEffectState: 'active',
    backgroundColor: '#19191B'
  });
  assert.equal('transparent' in macVibrancyWindowOptions('darwin'), false);
  for (const platform of ['linux', 'win32', 'freebsd', 'web']) {
    assert.deepEqual(macVibrancyWindowOptions(platform), {});
  }
});

test('opaque appearance preserves the native view for wallet and About, including startup and accessibility changes', () => {
  for (const material of ['menu', 'popover']) {
    const calls = [];
    const win = {
      setVibrancy: value => calls.push(['vibrancy', value]),
      setBackgroundColor: value => calls.push(['background', value]),
    };
    applyMacVibrancyAppearance(win, material, false, true);
    applyMacVibrancyAppearance(win, material, true, true);
    applyMacVibrancyAppearance(win, material, false, false);
    applyMacVibrancyAppearance(win, material, false, true);
    applyMacVibrancyAppearance(win, material, true, false);
    assert.deepEqual(calls, [
      ['background', '#19191B'],
      ['vibrancy', material], ['background', '#00000000'],
      ['background', '#ffffff'],
      ['background', '#19191B'],
      ['vibrancy', material], ['background', '#00000000'],
    ]);
  }
});

const { macAboutDocument, macAboutWindowOptions } = require('../desktop-app/src/lib/macos-about.ts');

test('floating About uses native popover and has no wallet session, preload or scripts', () => {
  const options = macAboutWindowOptions();
  assert.equal(options.vibrancy, 'popover');
  assert.equal(options.visualEffectState, 'active');
  assert.equal(options.titleBarStyle, 'hiddenInset');
  assert.equal(options.show, false);
  assert.equal(options.backgroundColor, '#19191B');
  assert.equal('transparent' in options, false);
  assert.equal(options.webPreferences.partition, 'nault-about');
  assert.equal(options.webPreferences.javascript, false);
  assert.equal(options.webPreferences.sandbox, true);
  assert.equal(options.webPreferences.nodeIntegration, false);
  assert.equal(options.webPreferences.contextIsolation, true);
  assert.equal('preload' in options.webPreferences, false);
});

test('About displays release, Electron and MIT credit without stale build number or unescaped HTML', () => {
  const html = macAboutDocument('Nault', '1.20.5', '45.8.2', 'À propos de Nault', 'data:image/png;base64,AAAA');
  assert.match(html, /Nault<\/h1>/);
  assert.match(html, /v1\.20\.5 · Electron 45\.8\.2/);
  assert.match(html, /Twister32 · MIT/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /prefers-reduced-transparency: reduce/);
  assert.match(html, /<img src="data:image\/png;base64,AAAA"/);
  assert.doesNotMatch(html, /Copyright|<script/);
  const hostile = macAboutDocument('<script>', '2.0.0', '46.0.0', '<title>', 'https://example.com/a.png');
  assert.match(hostile, /&lt;script&gt;/);
  assert.doesNotMatch(hostile, /<script>|https:\/\/example/i);
  const build = require('../package.json').build;
  assert.equal('buildVersion' in build, false);
  assert.ok(build.extraResources.some(resource => resource.from === 'LICENSE' && resource.to === 'LICENSE'));
});

test('macOS Vibrancy fullscreen is opt-in and does not replace native fullscreen', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../desktop-app/src/desktop-app.ts'), 'utf8');
  assert.match(source, /win\.setSimpleFullScreen\(!win\.isSimpleFullScreen\(\)\)/);
  assert.match(source, /fullscreen: win\.isFullScreen\(\) \|\| win\.isSimpleFullScreen\(\)/);
  assert.match(source, /role: 'togglefullscreen', label: t\.toggleFullScreen,\s+accelerator: nativeFullscreenAccelerator\(process\.platform, process\.getSystemVersion\(\)\)\s*\}/);
  assert.match(source, /click: toggleMacVibrantFullscreen/);
  assert.match(source, /trackedWindow\.isFullScreen\(\) \|\| trackedWindow\.isSimpleFullScreen\(\)/);
});

test('suppress the redundant role accelerator without hiding the standard item', () => {
  for (const version of ['27', '27.0', '27.3.1', '28.0']) {
    assert.equal(nativeFullscreenAccelerator('darwin', version), '');
  }
  for (const version of ['26.9.1', '15.7', '14.8', 'unknown', '']) {
    assert.equal(nativeFullscreenAccelerator('darwin', version), undefined);
  }
  for (const platform of ['linux', 'win32', 'freebsd']) {
    assert.equal(nativeFullscreenAccelerator(platform, '27.3.1'), undefined);
  }
});

test('switching to Electron exits simple fullscreen only, restoring the menu bar', () => {
  for (const [platform, profile, simple, destroyed, expected] of [
    ['darwin', 'electron', true, false, true],
    ['darwin', 'electron', false, false, false],
    ['darwin', 'vibrancy', true, false, false],
    ['darwin', 'electron', true, true, false],
    ['linux', 'electron', true, false, false],
    ['win32', 'electron', true, false, false],
  ]) {
    const calls = [];
    const win = {
      isDestroyed: () => destroyed,
      isSimpleFullScreen: () => simple,
      setSimpleFullScreen: value => calls.push(value),
    };
    assert.equal(exitVibrancyFullscreen(platform, profile, win), expected);
    assert.deepEqual(calls, expected ? [false] : []);
  }
  assert.equal(exitVibrancyFullscreen('darwin', 'electron', null), false);
});

test('fullscreen remains native-menu-only and appearance IPC is validated', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const main = read('desktop-app/src/desktop-app.ts');
  const preload = read('desktop-app/src/preload.ts');
  const markup = read('src/app/app.component.html');
  assert.doesNotMatch(main + preload, /app-mac-toggle-vibrant-fullscreen|macVibrantFullscreen/);
  assert.doesNotMatch(markup, /footer-actions|mac-vibrancy-fullscreen-control|pwa-vibrancy-control/);
  assert.match(main, /ipcMain.handle\('app-appearance-set', \(event, value: unknown\) => \{\s+if \(!isTrustedLedgerSender\(event\) \|\| !validDesktopAppearance\(process.platform, value\)\)/);
  assert.match(main, /settings.setSync\(desktopAppearanceKey, value\)/);
  assert.match(main, /desktopAppearance !== 'vibrancy'/);
  assert.match(preload, /appearance: process.isMainFrame/);
  assert.match(main, /click: toggleMacVibrantFullscreen,\s+enabled: desktopAppearance === 'vibrancy'/);
  assert.match(main, /exitVibrancyFullscreen\(process\.platform, value, mainWindow\)/);
  assert.match(main, /Menu\.getApplicationMenu\(\)\?\.getMenuItemById\('mac-vibrancy-fullscreen'\)/);
  assert.match(main, /if \(item\) item.enabled = value === 'vibrancy'/);
  assert.match(main, /id: 'mac-vibrancy-fullscreen'/);
  const appearanceHandler = main.split("ipcMain.handle('app-appearance-set'")[1].split('});')[0];
  assert.doesNotMatch(appearanceHandler, /Menu\.setApplicationMenu/);
  assert.doesNotMatch(main, /\.setVibrancy\(null\)/);
  assert.match(main, /applyMacVibrancyAppearance\(win, 'menu', enabled, dark\)/);
  assert.match(main, /applyMacVibrancyAppearance\(win, 'popover', macVibrancyEnabled\(\), nativeTheme.shouldUseDarkColors\)/);
});

const { platformAppearanceProfile, validDesktopAppearance, resolveDesktopAppearance } = require('../desktop-app/src/lib/desktop-appearance.ts');
test('native desktop profile defaults and validation are platform-specific', () => {
  for (const [platform, expected] of [['darwin', 'vibrancy'], ['win32', 'windows'], ['linux', 'linux'], ['freebsd', 'electron']]) {
    assert.equal(platformAppearanceProfile(platform), expected);
    assert.equal(resolveDesktopAppearance(platform, undefined), expected);
    assert.equal(resolveDesktopAppearance(platform, 'electron'), 'electron');
    assert.equal(resolveDesktopAppearance(platform, expected), expected);
    for (const value of ['electron', 'vibrancy', 'windows', 'linux', 'dark', null, {}, 1]) {
      assert.equal(validDesktopAppearance(platform, value), value === 'electron' || value === expected);
    }
  }
});
test('all Electron platforms follow native system appearance without renderer theme IPC', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const main = read('desktop-app/src/desktop-app.ts');
  const preload = read('desktop-app/src/preload.ts');
  const renderer = read('src/app/app.component.ts');
  assert.match(main, /app\.on\('ready', \(\) => \{\s+nativeTheme\.themeSource = 'system';/);
  assert.equal((main.match(/nativeTheme\.themeSource\s*=/g) || []).length, 1);
  assert.doesNotMatch(main + preload, /app-mac-theme/);
  assert.match(renderer, /matchMedia\?\.\('\(prefers-color-scheme: dark\)'\)/);
  assert.match(renderer, /systemThemeQuery\?\.addEventListener\('change', this\.refreshSystemTheme\)/);
  assert.match(renderer, /systemThemeQuery\?\.removeEventListener\('change', this\.refreshSystemTheme\)/);
  assert.match(main, /previousDark !== dark/);
});

test('native light chrome retains transparent material and contrast-safe status colors', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '../src/less/macos-vibrancy.less'), 'utf8');
  assert.match(css, /html\.mac-native-vibrancy body\.light-mode \{\s+--mac-nav-tint: transparent;/);
  assert.match(css, /html\.mac-native-titlebar body\.light-mode \.nav-container \{\s+color-scheme: light;/);
  assert.match(css, /--mac-light-primary: CanvasText;/);
  assert.match(css, /\.nav-status-row \.status-labels > \.label\.half-muted \{\s+color: var\(--mac-light-secondary\);/);
  assert.match(css, /&\.health-green \{ color: #17603D; \}/);
  assert.match(css, /html\.mac-native-titlebar:not\(\.mac-native-vibrancy\) body\.light-mode \.nav-container \{/);
});
