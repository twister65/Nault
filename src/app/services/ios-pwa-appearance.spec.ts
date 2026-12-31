import { describe, expect, it } from 'vitest';
import { isAppleStandalonePwa, applePwaVibrancyActive } from './ios-pwa-appearance';

describe('Apple PWA decorative appearance eligibility', () => {
  const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 };
  const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 };
  const mac = { ...ipad, maxTouchPoints: 0 };
  const android = { userAgent: 'Mozilla/5.0 (Linux; Android 16)', platform: 'Linux armv8l', maxTouchPoints: 5 };
  const windows = { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', platform: 'Win32', maxTouchPoints: 10 };

  it('accepts iPhone, iPadOS and macOS display-mode standalone', () => {
    expect(isAppleStandalonePwa(iphone, true, false)).toBe(true);
    expect(isAppleStandalonePwa(ipad, true, false)).toBe(true);
    expect(isAppleStandalonePwa(mac, true, false)).toBe(true);
  });

  it('accepts the iOS legacy standalone indicator', () => {
    expect(isAppleStandalonePwa({ ...iphone, standalone: true }, false, false)).toBe(true);
    expect(isAppleStandalonePwa({ ...ipad, standalone: true }, false, false)).toBe(true);
  });

  it('leaves ordinary iOS browser tabs and other installed platforms unchanged', () => {
    expect(isAppleStandalonePwa(iphone, false, false)).toBe(false);
    expect(isAppleStandalonePwa(ipad, false, false)).toBe(false);
    expect(isAppleStandalonePwa(mac, false, false)).toBe(false);
    for (const device of [android, windows]) {
      expect(isAppleStandalonePwa(device, true, false)).toBe(false);
    }
  });

  it('does not classify Android as Apple when the host platform reports MacIntel', () => {
    expect(isAppleStandalonePwa({ ...android, platform: 'MacIntel' }, true, false)).toBe(false);
  });

  it('never applies to Electron, even with iOS-like browser hints', () => {
    expect(isAppleStandalonePwa({ ...iphone, standalone: true }, true, true)).toBe(false);
    expect(isAppleStandalonePwa(mac, true, true)).toBe(false);
  });
  it('uses the opaque decorative base when accessibility signals are unavailable, automatically', () => {
    expect(applePwaVibrancyActive([])).toBe(true);
    expect(applePwaVibrancyActive([false, false, false])).toBe(true);
  });

  it('always yields to positive accessibility signals', () => {
    for (const index of [0, 1, 2, 3]) {
      const flags = [false, false, false, false];
      flags[index] = true;
      expect(applePwaVibrancyActive(flags)).toBe(false);
    }
  });
});
