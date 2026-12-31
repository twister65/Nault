import { describe, expect, it } from 'vitest';
import { desktopAppearanceOptions, platformAppearance, platformAppearanceActive } from './platform-appearance';

describe('platform navigation appearance', () => {
  const android = 'Mozilla/5.0 (Linux; Android 16)';
  it('uses the Electron platform, not browser user-agent hints', () => {
    expect(platformAppearance('linux', android, true, true, 'linux')).toBe('linux-desktop-appearance');
    expect(platformAppearance('win32', android, true, true, 'windows')).toBe('windows-desktop-appearance');
    expect(platformAppearance('darwin', android, true, true)).toBeNull();
    expect(platformAppearance(undefined, android, true, true)).toBeNull();
  });
  it('offers only the base and platform-specific profile and rejects mismatched styles', () => {
    expect(desktopAppearanceOptions('darwin')).toEqual(['electron', 'vibrancy']);
    expect(desktopAppearanceOptions('win32')).toEqual(['electron', 'windows']);
    expect(desktopAppearanceOptions('linux')).toEqual(['electron', 'linux']);
    expect(desktopAppearanceOptions(undefined)).toEqual([]);
    expect(platformAppearance('linux', android, true, true, 'electron')).toBeNull();
    expect(platformAppearance('win32', android, true, true, 'linux')).toBeNull();
    expect(platformAppearance('darwin', android, true, true, 'vibrancy')).toBeNull();
  });
  it('only styles installed Android PWAs, not browser tabs, ChromeOS, iOS or desktop PWAs', () => {
    expect(platformAppearance(undefined, android, true, false)).toBe('android-pwa-appearance');
    expect(platformAppearance(undefined, android, false, false)).toBeNull();
    for (const ua of ['CrOS x86_64', 'Linux x86_64', 'Windows NT 10.0', 'iPhone', 'Macintosh']) {
      expect(platformAppearance(undefined, ua, true, false)).toBeNull();
    }
  });
  it('falls back to existing appearance when accessibility preferences request it', () => {
    expect(platformAppearanceActive([])).toBe(true);
    expect(platformAppearanceActive([false, false, false, false])).toBe(true);
    for (let i = 0; i < 4; i++) {
      const flags = [false, false, false, false];
      flags[i] = true;
      expect(platformAppearanceActive(flags)).toBe(false);
    }
  });
});
