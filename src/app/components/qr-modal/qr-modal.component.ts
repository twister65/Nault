import { Component, Input, OnInit, OnDestroy, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import { NotificationService } from '../../services/notification.service';
import { BarcodeFormat } from '@zxing/library';
import { BehaviorSubject } from 'rxjs';
import { UtilService } from '../../services/util.service';
import * as bip39 from 'bip39';
import { parseWalletQr } from '../../services/wallet-qr-transfer';
import { ZXingScannerComponent } from '@zxing/ngx-scanner';
import { DeeplinkService } from '../../services/deeplink.service';
import { stopQrCamera } from '../../services/qr-camera-stop';
import { selectQrCamera } from '../../services/qr-camera-selection';

export type QRType = 'account' | 'hash' | 'mnemonic' | 'generic' | 'walletTransfer' | 'deeplink';

@Component({
    selector: 'app-qr-modal',
    templateUrl: '../qr-scan/qr-scan.component.html',
    styleUrls: ['./qr-modal.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class QrModalComponent implements OnInit, OnDestroy {
  private readonly deeplink = inject(DeeplinkService);
  private readonly translocoService = inject(TranslocoService);
  @ViewChild(ZXingScannerComponent) scanner?: ZXingScannerComponent;
  private stopped = false;



  get walletTransferOnly(): boolean {
    return this.type === 'walletTransfer';
  }
  @Input() reference!: string;
  @Input() type!: QRType;
  availableDevices: MediaDeviceInfo[] = [];
  currentDevice: MediaDeviceInfo | null = null;
  cameraReady = false;
  nano_scheme = /^(xrb|nano|nanorep|nanoseed|nanokey):.+$/g;

  formatsEnabled: BarcodeFormat[] = [
    BarcodeFormat.CODE_128,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.EAN_13,
    BarcodeFormat.QR_CODE,
  ];

  hasDevices = false;
  hasPermission = false;

  torchEnabled = false;
  torchAvailable$ = new BehaviorSubject<boolean>(false);
  tryHarder = false;

  constructor(
    public activeModal: NgbActiveModal,
    private notifcationService: NotificationService,
    private util: UtilService,
  ) { }

  ngOnInit(): void {
  }

  onCamerasFound(devices: MediaDeviceInfo[]): void {
    if (this.stopped) return;
    this.availableDevices = devices;
    this.hasDevices = Boolean(devices && devices.length);
  }

  onCodeResult(resultString: string) {
    if (this.stopped) return;
    if (this.type === 'deeplink') {
      // Preserve the entire payload (including payment amount and signing
      // parameters). Field-specific QR parsing below must not strip it.
      try {
        if (this.deeplink.navigate(resultString)) {
          this.finishScan('');
          return;
        }
      } catch {
        // Malformed URI; keep the scanner open for another attempt.
      }
      this.notifcationService.sendWarning(this.translocoService.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
      return;
    }
    if (this.type === 'walletTransfer') {
      try {
        parseWalletQr(resultString);
        this.finishScan(resultString);
      } catch {
        this.notifcationService.sendWarning(this.translocoService.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
      }
      return;
    }
    let type: QRType | null = null;
    let content = '';
    // account
    if (this.util.account.isValidAccount(resultString)) {
      type = 'account';
      content = resultString;
    } else if (bip39.validateMnemonic(resultString)) {
      type = 'mnemonic';
      content = resultString;
    } else if (resultString.length === 128) {
      // Never silently turn a 128-character expanded key into a 64-character
      // seed or ordinary private key in the recovery forms. Preserve the full
      // expanded key for validation before its existing import transformation.
      if (this.reference === 'expanded1') {
        if (/^[0-9a-fA-F]{128}$/.test(resultString)) {
          type = 'hash';
          content = resultString;
        }
      } else if (this.reference !== 'seed1' && this.reference !== 'priv1') {
        // Preserve the legacy handling of other scanner callers.
        resultString = resultString.substring(0, 64);
        if (this.util.nano.isValidHash(resultString)) {
          type = 'hash';
          content = resultString;
        }
      }
    } else if (this.util.nano.isValidHash(resultString)) {
      type = 'hash';
      content = resultString;
    } else if (this.nano_scheme.test(resultString)) {
      // This is a valid Nano scheme URI
      const url = new URL(resultString);
      content = url.pathname;

      if (['nano:', 'nanorep:', 'xrb:'].includes(url.protocol) && this.util.account.isValidAccount(url.pathname)) {
        type = 'account';
      } else if (['nanoseed:', 'nanokey:'].includes(url.protocol) && this.util.nano.isValidHash(url.pathname)) {
        type = 'hash';
      }
    } else {
      type = 'generic';
      content = resultString;
    }

    // check that the result is valid and matched the requested type
    if (type != null && type === this.type || this.type === 'generic') {
      this.finishScan(content);
    } else {
      this.notifcationService.sendWarning(this.translocoService.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
      return;
    }
  }

  private finishScan(content: string): void {
    this.stopCamera();
    this.activeModal.close({ reference: this.reference, content });
  }

  stopCamera(): void {
    if (this.stopped) return;
    this.stopped = true;
    stopQrCamera(this.scanner);
  }

  cancelScan(): void {
    this.stopCamera();
    this.activeModal.dismiss('QR scanner dismissed');
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }

  onScannerDeviceChange(device: MediaDeviceInfo | null | undefined): void {
    // The automatic camera is already active. Never bind it back to ZXing.
    if (!this.stopped) this.currentDevice = device ?? null;
  }

  onScannerReady(): void {
    if (!this.stopped) this.cameraReady = true;
  }

  onDeviceSelectChange(selected: string): void {
    if (this.stopped || !this.cameraReady || !this.hasPermission || !this.scanner) return;
    this.currentDevice = selectQrCamera(this.scanner, this.availableDevices, selected);
  }

  onHasPermission(has: boolean) {
    this.hasPermission = has;
  }

  onTorchCompatible(isCompatible: boolean): void {
    this.torchAvailable$.next(isCompatible || false);
  }

  toggleTorch(): void {
    this.torchEnabled = !this.torchEnabled;
  }

  toggleTryHarder(): void {
    this.tryHarder = !this.tryHarder;
  }
}
