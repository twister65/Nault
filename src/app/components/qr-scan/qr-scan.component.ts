import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { BarcodeFormat } from '@zxing/library';
import { NotificationService } from 'app/services';
import { BehaviorSubject } from 'rxjs';
import { DeeplinkService } from '../../services/deeplink.service';
import { WALLET_QR_PREFIX } from '../../services/wallet-qr-transfer';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

@Component({
    selector: 'app-qr-scan',
    templateUrl: './qr-scan.component.html',
    styleUrls: ['./qr-scan.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class QrScanComponent implements OnInit {
  [x: string]: any;
  private readonly transloco = inject(TranslocoService);
  private transferNavigationStarted = false;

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
    if (this.transferNavigationStarted) return;
    const transfer = resultString.startsWith(WALLET_QR_PREFIX);
    this.qrResultString = transfer ? null : resultString;
    if (!this.deeplinkService.navigate(resultString)) {
      this.notificationService.sendWarning(this.transloco.translate('ui-notifications.qr-unrecognized'), { length: 5000, identifier: 'qr-not-recognized' });
    } else if (transfer) {
      this.transferNavigationStarted = true;
    }
  }

  onDeviceSelectChange(selected: string) {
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
