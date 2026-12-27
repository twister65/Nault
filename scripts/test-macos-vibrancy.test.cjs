const test = require('node:test');
const assert = require('node:assert/strict');
const { allowsMacVibrancy, macVibrancyWindowOptions } = require('../desktop-app/src/lib/macos-vibrancy.ts');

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
  assert.ok(build.mac.extraResources.some(resource => resource.from === 'LICENSE' && resource.to === 'LICENSE'));
});

test('macOS Vibrancy fullscreen is opt-in and does not replace native fullscreen', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../desktop-app/src/desktop-app.ts'), 'utf8');
  assert.match(source, /win\.setSimpleFullScreen\(!win\.isSimpleFullScreen\(\)\)/);
  assert.match(source, /fullscreen: win\.isFullScreen\(\) \|\| win\.isSimpleFullScreen\(\)/);
  assert.match(source, /\{role: 'togglefullscreen', label: t\.toggleFullScreen\}/);
  assert.match(source, /click: toggleMacVibrantFullscreen/);
  assert.match(source, /trackedWindow\.isFullScreen\(\) \|\| trackedWindow\.isSimpleFullScreen\(\)/);
});

test('fullscreen control is scoped to the trusted macOS wallet and uses native state', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const main = read('desktop-app/src/desktop-app.ts');
  const preload = read('desktop-app/src/preload.ts');
  const markup = read('src/app/app.component.html');
  assert.match(main, /ipcMain\.handle\('app-mac-toggle-vibrant-fullscreen', event => \{\s+if \(process\.platform !== 'darwin' \|\| !isTrustedLedgerSender\(event\)\)/);
  assert.match(preload, /macVibrantFullscreen: process\.platform === 'darwin' && process\.isMainFrame/);
  assert.match(markup, /@if \(macFullscreenState\(\); as fullscreen\)/);
  assert.match(markup, /\[attr\.aria-pressed\]="fullscreen\.simpleFullscreen"/);
  assert.match(markup, /\[attr\.aria-label\]="fullscreen\.label"/);
  assert.match(markup, /data-fullscreen-icon="enter"/);
  assert.match(markup, /data-fullscreen-icon="exit"/);
  assert.match(markup, /\(click\)="toggleMacVibrantFullscreen\(\)"/);
});

test('native theme follows the wallet classes with trusted two-value IPC only', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const main = read('desktop-app/src/desktop-app.ts');
  const preload = read('desktop-app/src/preload.ts');
  assert.match(main, /ipcMain\.handle\('app-mac-theme', \(event, theme: unknown\) => \{\s+if \(process\.platform !== 'darwin' \|\| !isTrustedLedgerSender\(event\)\)/);
  assert.match(main, /if \(theme !== 'light' && theme !== 'dark'\) throw/);
  assert.match(main, /nativeTheme\.themeSource = theme/);
  assert.match(preload, /document\.body\.classList\.contains\('light-mode'\)/);
  assert.match(preload, /document\.body\.classList\.contains\('dark-mode'\)/);
  assert.match(preload, /ipcRenderer\.invoke\('app-mac-theme', mode\)/);
  assert.match(preload, /attributeFilter: \['class'\]/);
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
