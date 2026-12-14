import { Component, OnInit, OnDestroy, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { BarcodeFormat } from '@zxing/library';
import { NotificationService } from 'app/services';
import { BehaviorSubject } from 'rxjs';
import { DeeplinkService } from '../../services/deeplink.service';
import { WALLET_QR_PREFIX } from '../../services/wallet-qr-transfer';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ZXingScannerComponent } from '@zxing/ngx-scanner';
import { stopQrCamera } from '../../services/qr-camera-stop';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from 'environments/environment';

@Component({
    selector: 'app-qr-scan',
    templateUrl: './qr-scan.component.html',
    styleUrls: ['./qr-scan.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class QrScanComponent implements OnInit, OnDestroy {
  [x: string]: any;
  private readonly transloco = inject(TranslocoService);
  @ViewChild(ZXingScannerComponent) scanner?: ZXingScannerComponent;
  private stopped = false;
  readonly walletTransferOnly = inject(ActivatedRoute).snapshot.data['walletTransferOnly'] === true;
  private readonly router = inject(Router);
  readonly scannerAllowed = !environment.desktop;

  availableDevices: MediaDeviceInfo[] = [];
  currentDevice: MediaDeviceInfo | null = null;

  formatsEnabled: BarcodeFormat[] = [
    BarcodeFormat.CODE_128,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.EAN_13,
    BarcodeFormat.QR_CODE,
  ];

  hasDevices = false;
  hasPermission = false;

  qrResultString: string | null = null;

  torchEnabled = false;
  torchAvailable$ = new BehaviorSubject<boolean>(false);
  tryHarder = false;

  constructor(
    private deeplinkService: DeeplinkService,
    private notificationService: NotificationService,
  ) { }

  ngOnInit(): void { }

  clearResult(): void {
    this.qrResultString = null;
  }

  onCamerasFound(devices: MediaDeviceInfo[]): void {
    this.availableDevices = devices;
    this.hasDevices = Boolean(devices && devices.length);
  }

  onCodeResult(resultString: string) {
    if (this.stopped || !this.scannerAllowed) return;
    const transfer = resultString.startsWith(WALLET_QR_PREFIX);
    if (this.walletTransferOnly && !transfer) {
      this.notificationService.sendWarning(this.transloco.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
      return;
    }
    this.qrResultString = transfer ? null : resultString;
    if (!this.deeplinkService.navigate(resultString)) {
      this.notificationService.sendWarning(this.transloco.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
    } else if (transfer) {
      this.stopCamera();
    }
  }

  cancelScan(): void {
    this.stopCamera();
    if (this.walletTransferOnly) {
      void this.router.navigate(['configure-wallet'], { state: { walletQrReturn: true }, replaceUrl: true });
    } else {
      void this.router.navigate(['accounts']);
    }
  }

  stopCamera(): void {
    if (this.stopped) return;
    this.stopped = true;
    stopQrCamera(this.scanner);
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }

  onDeviceSelectChange(selected: string) {
    if (this.stopped) return;
    const device = this.availableDevices.find(x => x.deviceId === selected);
    this.currentDevice = device || null;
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
