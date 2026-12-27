import { describe, expect, it } from 'vitest';
import { isIosStandalonePwa } from './ios-pwa-appearance';

describe('iOS PWA decorative appearance eligibility', () => {
  const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 };
  const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 };
  const mac = { ...ipad, maxTouchPoints: 0 };
  const android = { userAgent: 'Mozilla/5.0 (Linux; Android 16)', platform: 'Linux armv8l', maxTouchPoints: 5 };
  const windows = { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', platform: 'Win32', maxTouchPoints: 10 };

  it('accepts iPhone and iPadOS display-mode standalone', () => {
    expect(isIosStandalonePwa(iphone, true, false)).toBe(true);
    expect(isIosStandalonePwa(ipad, true, false)).toBe(true);
  });

  it('accepts the iOS legacy standalone indicator', () => {
    expect(isIosStandalonePwa({ ...iphone, standalone: true }, false, false)).toBe(true);
    expect(isIosStandalonePwa({ ...ipad, standalone: true }, false, false)).toBe(true);
  });

  it('leaves ordinary iOS browser tabs and other installed platforms unchanged', () => {
    expect(isIosStandalonePwa(iphone, false, false)).toBe(false);
    expect(isIosStandalonePwa(ipad, false, false)).toBe(false);
    for (const device of [mac, android, windows]) {
      expect(isIosStandalonePwa(device, true, false)).toBe(false);
    }
  });

  it('never applies to Electron, even with iOS-like browser hints', () => {
    expect(isIosStandalonePwa({ ...iphone, standalone: true }, true, true)).toBe(false);
  });
});
