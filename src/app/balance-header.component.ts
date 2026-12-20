import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { environment } from 'environments/environment';
import { QrCameraAvailabilityService } from './services/qr-camera-availability.service';
import { WalletOverviewRefreshService } from './services/wallet-overview-refresh.service';
import { WalletService } from './services/wallet.service';

@Component({
  selector: 'app-balance-header',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [NgIf, TranslocoPipe],
  template: `
    <ng-content select=".name" />
    <button type="button" class="balance-refresh-button"
      (click)="overviewRefresh.refresh()"
      [disabled]="overviewRefresh.disabled"
      [attr.aria-label]="'ui-shell.refresh' | transloco"
      [title]="'ui-shell.refresh' | transloco">
      <span *ngIf="overviewRefresh.refreshing || wallet.updatingBalance" uk-spinner="ratio: 0.5;"></span>
      <span *ngIf="!overviewRefresh.refreshing && !wallet.updatingBalance" uk-icon="icon: refresh; ratio: 0.9;"></span>
    </button>
    <button *ngIf="showQrScanShortcut" type="button" class="balance-qr-button"
      [disabled]="!canScanQr"
      (click)="openQrScanner()"
      [attr.aria-label]="qrLabel | transloco"
      [title]="qrLabel | transloco">
      <span uk-icon="icon: camera; ratio: 0.9;" aria-hidden="true"></span>
    </button>
    <ng-content />
  `,
})
export class BalanceHeaderComponent {
  private readonly walletService = inject(WalletService);
  private readonly router = inject(Router);
  private readonly qrCamera = inject(QrCameraAvailabilityService);
  readonly wallet = this.walletService.wallet;
  readonly overviewRefresh = inject(WalletOverviewRefreshService);

  get showQrScanShortcut(): boolean {
    return !environment.desktop;
  }

  get canScanQr(): boolean {
    return this.showQrScanShortcut && this.qrCamera.available();
  }

  get qrLabel(): string {
    return this.walletService.isConfigured() ? 'general.scan-qr-code' : 'wallet-qr.import';
  }

  openQrScanner(): void {
    if (!this.canScanQr) return;
    void this.router.navigate([this.walletService.isConfigured() ? '/qr-scan' : '/qr-scan/wallet']);
  }
}
