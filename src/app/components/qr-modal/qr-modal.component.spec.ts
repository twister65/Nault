import { expect, vi } from "vitest";
import { Router } from '@angular/router';
import { encodeWalletQr } from '../../services/wallet-qr-transfer';
import { NotificationService } from "../../services/notification.service";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { QrModalComponent } from './qr-modal.component';

describe('QrModalComponent', () => {
    let component: QrModalComponent;
    let fixture: ComponentFixture<QrModalComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(QrModalComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('stops the scanner on cancel and ignores subsequent scan events', () => {
        component.type = 'account';
        fixture.detectChanges();
        const disable = vi.fn();
        const stop = vi.fn();
        const pause = vi.fn();
        const preview = { srcObject: { getTracks: () => [{ stop }] }, pause };
        component.scanner = { set enable(value: boolean) { disable(value); }, previewElemRef: { nativeElement: preview } } as any;
        const dismiss = vi.spyOn(component.activeModal, 'dismiss').mockImplementation(() => {});
        const close = vi.spyOn(component.activeModal, 'close').mockImplementation(() => {});
        fixture.nativeElement.querySelector('.qr-scanner-cancel').click();
        expect(disable).toHaveBeenCalledWith(false);
        expect(stop).toHaveBeenCalledTimes(1);
        expect(preview.srcObject).toBeNull();
        expect(dismiss).toHaveBeenCalledTimes(1);
        component.onCodeResult('late scan');
        expect(close).not.toHaveBeenCalled();
        component.ngOnDestroy();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('dispatches the full Nano payment URI and closes the modal exactly once', () => {
        component.type = 'deeplink';
        const address = 'nano_1111111111111111111111111111111111111111111111111111hifc8npp';
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const close = vi.spyOn(component.activeModal, 'close').mockImplementation(() => {});
        const stop = vi.fn();
        component.scanner = { enable: true, previewElemRef: { nativeElement: { srcObject: { getTracks: () => [{ stop }] }, pause: vi.fn() } } } as any;
        const code = 'nano:' + address + '?amount=1000000000000000000000000000000';
        component.onCodeResult(code);
        component.onCodeResult(code);
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(['send'], { queryParams: { to: address, amount: expect.anything() } });
        expect(String(navigate.mock.calls[0][1]?.queryParams?.['amount'])).toBe('1');
        expect(close).toHaveBeenCalledTimes(1);
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('keeps invalid QR codes open and restricts initial wallet import to valid encrypted transfers', async () => {
        const close = vi.spyOn(component.activeModal, 'close').mockImplementation(() => {});
        const warn = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockImplementation(() => {});
        component.type = 'deeplink';
        component.onCodeResult('not a Nano QR');
        expect(close).not.toHaveBeenCalled();
        component.type = 'walletTransfer';
        component.onCodeResult('nano_1111111111111111111111111111111111111111111111111111hifc8npp');
        component.onCodeResult('nault-wallet-qr:v1:{}');
        expect(close).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(3);
        const code = await encodeWalletQr('00'.repeat(32), 'Disposable QR test password', 'seed', [0]);
        component.onCodeResult(code);
        expect(close).toHaveBeenCalledWith({ reference: component.reference, content: code });
    });

    it('never truncates an expanded key into a seed or ordinary private key', () => {
        const close = vi.spyOn(component.activeModal, 'close').mockImplementation(() => {});
        const warn = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning').mockImplementation(() => {});
        component.type = 'hash';
        for (const reference of ['seed1', 'priv1']) {
            component.reference = reference;
            component.onCodeResult('a'.repeat(128));
            expect(close).not.toHaveBeenCalled();
        }
        expect(warn).toHaveBeenCalledTimes(2);
        component.reference = 'expanded1';
        component.onCodeResult('a'.repeat(64) + 'g'.repeat(64));
        expect(close).not.toHaveBeenCalled();
        component.onCodeResult('a'.repeat(128));
        expect(close).toHaveBeenCalledWith({ reference: 'expanded1', content: 'a'.repeat(128) });
    });
});
