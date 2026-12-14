import { Injectable } from '@angular/core';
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

  constructor(
    private modalService: NgbModal) { }

  /** Will return a promise that will only resolve if the type matches the QR string read and is valid
   *
   * @param reference Unique reference ID for example a text input
   * @param type String type to match in QR
   */
  openQR(reference: string, type: QRType, signal?: AbortSignal): Promise<QRScanResult> {
    if (signal?.aborted) return Promise.reject(new Error('QR scanner cancelled'));
    const response = this.getDeferredPromise();
    const modalRef = this.modalService.open(QrModalComponent, {windowClass: 'scanner-modal'});
    modalRef.componentInstance.reference = reference;
    modalRef.componentInstance.type = type;
    const abort = () => {
      modalRef.componentInstance.stopCamera();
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
