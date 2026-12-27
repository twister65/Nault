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
