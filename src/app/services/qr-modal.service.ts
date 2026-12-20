import { Injectable, inject } from '@angular/core';
import { QrCameraAvailabilityService } from './qr-camera-availability.service';
import {NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { QrModalComponent, QRType } from '../components/qr-modal/qr-modal.component';

export interface QRScanResult {
  reference: string;
  content: string;
}

@Injectable({
  providedIn: 'root'
})
export class QrModalService {
  readonly cameraAvailable = inject(QrCameraAvailabilityService).available;

  constructor(
    private modalService: NgbModal) { }

  /** Will return a promise that will only resolve if the type matches the QR string read and is valid
   *
   * @param reference Unique reference ID for example a text input
   * @param type String type to match in QR
   */
  openQR(reference: string, type: QRType, signal?: AbortSignal): Promise<QRScanResult> {
    if (signal?.aborted) return Promise.reject(new Error('QR scanner cancelled'));
    if (!this.cameraAvailable()) return Promise.reject(new Error('QR camera unavailable'));
    const response = this.getDeferredPromise();
    let component: QrModalComponent | undefined;
    const modalRef = this.modalService.open(QrModalComponent, {
      windowClass: 'scanner-modal',
      beforeDismiss: () => { component?.stopCamera(); return true; },
    });
    const instance: QrModalComponent = modalRef.componentInstance;
    component = instance;
    instance.reference = reference;
    instance.type = type;
    const abort = () => {
      instance.stopCamera();
      modalRef.dismiss('QR scanner cancelled');
    };
    signal?.addEventListener('abort', abort, { once: true });
    modalRef.result.then((data) => {
      signal?.removeEventListener('abort', abort);
      response.resolve(data);
    }, () => {
      signal?.removeEventListener('abort', abort);
      response.reject();
    });
    return response.promise;
  }

  // Helper for returning a deferred promise that we can resolve when QR is ready
  private getDeferredPromise(): {
    promise: Promise<QRScanResult>;
    resolve(value: QRScanResult): void;
    reject(reason?: unknown): void;
  } {
    let resolve!: (value: QRScanResult) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<QRScanResult>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return { promise, resolve, reject };
  }
}
