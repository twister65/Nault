import { expect, vi } from 'vitest';
import { stopQrCamera } from './qr-camera-stop';

describe('QR camera teardown', () => {
  it('releases preview tracks even if the scanner stop fails', () => {
    const stop = vi.fn();
    const pause = vi.fn();
    const preview = { srcObject: { getTracks: () => [{ stop }] }, pause };
    const scanner = { set enable(_value: boolean) { throw new Error('partial initialization'); }, previewElemRef: { nativeElement: preview } };
    expect(() => stopQrCamera(scanner as any)).not.toThrow();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(preview.srcObject).toBeNull();
  });
});
