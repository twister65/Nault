import { Injectable, signal } from '@angular/core';

/** Shared, permission-free video-input detection for QR shortcuts on Desktop and web/PWA. */
@Injectable({ providedIn: 'root' })
export class QrCameraAvailabilityService {
  private readonly detected = signal(false);
  readonly available = this.detected.asReadonly();
  private checkId = 0;
  private devices?: MediaDevices;
  private readonly onDevicesChanged = () => {
    this.detected.set(false);
    void this.refresh();
  };

  async refresh(devices = navigator.mediaDevices): Promise<void> {
    const checkId = ++this.checkId;
    let available = false;
    try {
      if (devices?.enumerateDevices) {
        available = (await devices.enumerateDevices()).some(device => device.kind === 'videoinput');
      }
    } catch {
      // Permission restrictions or unavailable hardware fail closed.
    }
    if (checkId === this.checkId) this.detected.set(available);
  }

  start(): void {
    this.devices = navigator.mediaDevices;
    this.devices?.addEventListener?.('devicechange', this.onDevicesChanged);
    void this.refresh(this.devices);
  }

  stop(): void {
    this.devices?.removeEventListener?.('devicechange', this.onDevicesChanged);
    this.devices = undefined;
    ++this.checkId;
    this.detected.set(false);
  }
}
