const test = require('node:test');
const assert = require('node:assert/strict');
const { allowsMacVibrancy, macVibrancyWindowOptions, applyMacVibrancyAppearance, toggleMacFullscreenForProfile, exitMismatchedMacFullscreen } = require('../desktop-app/src/lib/macos-vibrancy.ts');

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

test('macOS has one profile-aware fullscreen command; other platforms keep the native role', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../desktop-app/src/desktop-app.ts'), 'utf8');
  assert.match(source, /process.platform === 'darwin' \? \{\s+label: t\.toggleFullScreen,\s+accelerator: 'Command\+Shift\+F',\s+click: toggleMacFullscreen\s+\} : \{role: 'togglefullscreen', label: t\.toggleFullScreen\}/);
  assert.equal((source.match(/click: toggleMacFullscreen/g) || []).length, 1);
  assert.doesNotMatch(source, /toggleMacVibrantFullscreen|mac-vibrancy-fullscreen|toggleFullScreen\} · Vibrancy/);
  assert.match(source, /toggleMacFullscreenForProfile\(desktopAppearance, mainWindow\)/);
  assert.match(source, /fullscreen: win\.isFullScreen\(\) \|\| win\.isSimpleFullScreen\(\)/);
  assert.match(source, /trackedWindow\.isFullScreen\(\) \|\| trackedWindow\.isSimpleFullScreen\(\)/);
});

function mockFullscreenWindow(simple = false, native = false, destroyed = false) {
  const calls = [];
  return {
    calls,
    isDestroyed: () => destroyed,
    isSimpleFullScreen: () => simple,
    isFullScreen: () => native,
    setSimpleFullScreen: value => { simple = value; calls.push(['simple', value]); },
    setFullScreen: value => { native = value; calls.push(['native', value]); },
  };
}

test('the same command enters the selected mode and always exits the active mode', () => {
  const win = mockFullscreenWindow();
  assert.equal(toggleMacFullscreenForProfile('vibrancy', win), true);
  assert.equal(toggleMacFullscreenForProfile('vibrancy', win), true);
  assert.equal(toggleMacFullscreenForProfile('electron', win), true);
  assert.equal(toggleMacFullscreenForProfile('electron', win), true);
  assert.deepEqual(win.calls, [['simple', true], ['simple', false], ['native', true], ['native', false]]);
  for (const [profile, simple, native, expected] of [
    ['electron', true, false, ['simple', false]],
    ['vibrancy', false, true, ['native', false]],
  ]) {
    const other = mockFullscreenWindow(simple, native);
    assert.equal(toggleMacFullscreenForProfile(profile, other), true);
    assert.deepEqual(other.calls, [expected]);
  }
  assert.equal(toggleMacFullscreenForProfile('electron', null), false);
  assert.equal(toggleMacFullscreenForProfile('vibrancy', mockFullscreenWindow(false, false, true)), false);
});

test('changing profile exits only an incompatible fullscreen mode on macOS', () => {
  for (const [platform, profile, simple, native, destroyed, expected] of [
    ['darwin', 'electron', true, false, false, ['simple', false]],
    ['darwin', 'vibrancy', false, true, false, ['native', false]],
    ['darwin', 'electron', false, true, false, null],
    ['darwin', 'vibrancy', true, false, false, null],
    ['darwin', 'electron', false, false, false, null],
    ['darwin', 'vibrancy', false, false, false, null],
    ['darwin', 'electron', true, false, true, null],
    ['linux', 'electron', true, false, false, null],
    ['win32', 'vibrancy', false, true, false, null],
  ]) {
    const win = mockFullscreenWindow(simple, native, destroyed);
    assert.equal(exitMismatchedMacFullscreen(platform, profile, win), expected !== null);
    assert.deepEqual(win.calls, expected ? [expected] : []);
  }
  assert.equal(exitMismatchedMacFullscreen('darwin', 'electron', null), false);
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
  assert.match(main, /click: toggleMacFullscreen/);
  assert.match(main, /changed && exitMismatchedMacFullscreen\(process\.platform, value, mainWindow\)/);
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
  assert.match(renderer, /if \(this\.systemThemeQuery\?\.addEventListener\) \{\s+this\.systemThemeQuery\.addEventListener\('change', this\.refreshSystemTheme\);\s+\} else \{\s+this\.systemThemeQuery\?\.addListener\?\.\(this\.refreshSystemTheme\);/);
  assert.match(renderer, /if \(this\.systemThemeQuery\?\.removeEventListener\) \{\s+this\.systemThemeQuery\.removeEventListener\('change', this\.refreshSystemTheme\);\s+\} else \{\s+this\.systemThemeQuery\?\.removeListener\?\.\(this\.refreshSystemTheme\);/);
  assert.match(renderer, /refreshSystemTheme = \(\): void => \{[\s\S]*?const dark = window\.matchMedia\?\.\('\(prefers-color-scheme: dark\)'\)\.matches/);
  assert.match(renderer, /@HostListener\('window:focus'\)\s+onQrCameraFocus\(\): void \{\s+this\.refreshSystemTheme\(\);/);
  assert.match(renderer, /@HostListener\('window:pageshow'\)\s+onThemePageShow\(\): void \{ this\.refreshSystemTheme\(\); \}/);
  assert.match(renderer, /@HostListener\('document:visibilitychange'\) onNetworkVisibilityChange\(\): void \{\s+if \(document\.visibilityState !== 'visible'\) return;\s+this\.onQrCameraFocus\(\);/);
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
