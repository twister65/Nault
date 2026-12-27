import { ChangeDetectionStrategy, Component, OnDestroy, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { QrModalService } from './services/qr-modal.service';
import { DeeplinkService } from './services/deeplink.service';
import { TranslocoPipe } from '@jsverse/transloco';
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
    <button type="button" class="balance-qr-button"
      [disabled]="!canScanQr"
      (click)="openQrScanner()"
      [attr.aria-label]="qrLabel | transloco"
      [title]="qrLabel | transloco">
      <span uk-icon="icon: camera; ratio: 0.9;" aria-hidden="true"></span>
    </button>
    <ng-content />
  `,
})
export class BalanceHeaderComponent implements OnDestroy {
  private readonly walletService = inject(WalletService);
  private readonly qrModal = inject(QrModalService);
  private readonly deeplink = inject(DeeplinkService);
  private scanAbort?: AbortController;
  private readonly qrCamera = inject(QrCameraAvailabilityService);
  readonly wallet = this.walletService.wallet;
  readonly overviewRefresh = inject(WalletOverviewRefreshService);

  get canScanQr(): boolean {
    return this.qrCamera.available() && !this.scanAbort;
  }

  get qrLabel(): string {
    return this.walletService.isConfigured() ? 'general.scan-qr-code' : 'wallet-qr.import';
  }

  async openQrScanner(): Promise<void> {
    if (!this.canScanQr) return;
    const controller = new AbortController();
    this.scanAbort = controller;
    const configured = this.walletService.isConfigured();
    try {
      const result = await this.qrModal.openQR('balance-header', configured ? 'deeplink' : 'walletTransfer', controller.signal);
      // The general modal dispatches the full URI itself. The first-launch
      // wallet mode accepts only validated encrypted wallet transfers.
      if (!configured && !controller.signal.aborted) this.deeplink.navigate(result.content);
    } catch {
      // Cancel, Escape, backdrop and unavailable camera leave the current page unchanged.
    } finally {
      this.scanAbort = undefined;
    }
  }

  ngOnDestroy(): void {
    this.scanAbort?.abort();
  }
}
