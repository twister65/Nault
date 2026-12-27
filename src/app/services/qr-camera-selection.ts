import type { ZXingScannerComponent } from '@zxing/ngx-scanner';

/**
 * Auto-start reports the active camera through deviceChange. Only an explicit
 * selection should write to ZXing's device input, and only for a different ID.
 * Do not stop a working camera on a stale/unknown selection.
 */
export function selectQrCamera(
  scanner: Pick<ZXingScannerComponent, 'device'>,
  devices: readonly MediaDeviceInfo[],
  selected: string,
): MediaDeviceInfo | null {
  const requested = selected ? devices.find(device => device.deviceId === selected) : undefined;
  if (selected && !requested) return scanner.device ?? null;
  if (scanner.device?.deviceId !== requested?.deviceId) scanner.device = requested;
  return scanner.device ?? null;
}
