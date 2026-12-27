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
    titleBarStyle: 'default',
    vibrancy: 'sidebar',
    visualEffectState: 'followWindow',
    backgroundColor: '#19191B'
  });
  assert.equal('transparent' in macVibrancyWindowOptions('darwin'), false);
  for (const platform of ['linux', 'win32', 'freebsd', 'web']) {
    assert.deepEqual(macVibrancyWindowOptions(platform), {});
  }
});

const { macAboutPanelOptions } = require('../desktop-app/src/lib/macos-about.ts');

test('native About panel uses runtime versions, credits the fork and keeps upstream attribution', () => {
  const panel = macAboutPanelOptions('Nault', '1.20.5', '45.8.2');
  assert.equal(panel.applicationName, 'Nault');
  assert.equal(panel.applicationVersion, '1.20.5');
  assert.match(panel.credits, /Twister32/);
  assert.match(panel.credits, /Electron 45\.8\.2/);
  assert.match(panel.copyright, /The Nano Community \/ Andrew Steele/);
  assert.equal('version' in panel, false, 'native build number comes from Info.plist');
  assert.equal(macAboutPanelOptions('Nault by Twister', '2.0.0', '46.0.0').applicationVersion, '2.0.0');
  assert.equal('buildVersion' in require('../package.json').build, false);
});
