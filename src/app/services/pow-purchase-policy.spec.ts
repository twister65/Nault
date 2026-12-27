import { describe, expect, it } from 'vitest';
import { allowsPowKeyAcquisitionLink } from './pow-purchase-policy';

describe('PoW key acquisition links', () => {
  it('are unavailable on every macOS and Windows build, including development builds', () => {
    for (const platform of ['darwin', 'win32']) {
      for (const localPow of [true, false]) {
        expect(allowsPowKeyAcquisitionLink(true, localPow, platform)).toBe(false);
      }
    }
  });

  it('fail closed for missing or unknown desktop metadata and remote-only desktop builds', () => {
    for (const platform of [undefined, 'unknown', 'linux']) {
      expect(allowsPowKeyAcquisitionLink(true, false, platform)).toBe(false);
    }
    expect(allowsPowKeyAcquisitionLink(true, true, undefined)).toBe(false);
    expect(allowsPowKeyAcquisitionLink(true, true, 'unknown')).toBe(false);
  });

  it('preserve the existing PWA and Linux navigation', () => {
    expect(allowsPowKeyAcquisitionLink(true, true, 'linux')).toBe(true);
    for (const platform of [undefined, 'darwin', 'win32', 'linux']) {
      expect(allowsPowKeyAcquisitionLink(false, true, platform)).toBe(true);
    }
  });
});
