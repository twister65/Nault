import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { QrScanComponent } from './qr-scan.component';
import { ActivatedRoute, Router } from '@angular/router';
import { encodeWalletQr } from '../../services/wallet-qr-transfer';

describe('QrScanComponent', () => {
    let component: QrScanComponent;
    let fixture: ComponentFixture<QrScanComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(QrScanComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('routes a Nano account QR to Send with the recipient prefilled', () => {
        const address = 'nano_1111111111111111111111111111111111111111111111111111hifc8npp';
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const stop = vi.fn();
        component.scanner = {
            enable: true,
            previewElemRef: { nativeElement: { srcObject: { getTracks: () => [{ stop }] }, pause: vi.fn() } }
        } as any;
        component.onCodeResult(address);
        expect(navigate).toHaveBeenCalledWith(['send'], { queryParams: { to: address } });
        // The real router destroys this component when Send opens.
        component.ngOnDestroy();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('routes a Nano payment URI to Send with its amount', () => {
        const address = 'nano_1111111111111111111111111111111111111111111111111111hifc8npp';
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        component.onCodeResult('nano:' + address + '?amount=1000000000000000000000000000000');
        expect(navigate).toHaveBeenCalledWith(['send'], {
            queryParams: { to: address, amount: expect.anything() }
        });
        const extras = navigate.mock.calls[0][1];
        expect(String(extras?.queryParams?.['amount'])).toBe('1');
    });

    it('routes a valid encrypted wallet QR to import, stops the camera and ignores repeat reads', async () => {
        const code = await encodeWalletQr('00'.repeat(32), 'Disposable QR test password', 'seed', [0]);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const stop = vi.fn();
        const preview = { srcObject: { getTracks: () => [{ stop }] }, pause: vi.fn() };
        component.scanner = { enable: true, previewElemRef: { nativeElement: preview } } as any;
        component.onCodeResult(code);
        expect(navigate).toHaveBeenCalledWith(['import-wallet'], { info: { walletQr: code } });
        expect(component.qrResultString).toBeNull();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(preview.srcObject).toBeNull();
        component.onCodeResult(code);
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('does not navigate on a malformed encrypted wallet QR', () => {
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        component.onCodeResult('nault-wallet-qr:v1:{}');
        expect(navigate).not.toHaveBeenCalled();
        expect(component.qrResultString).toBeNull();
    });

    it('restricts wallet import to encrypted QR payloads and returns to setup on cancellation', async () => {
        const route = TestBed.inject(ActivatedRoute);
        const previousData = route.snapshot.data;
        route.snapshot.data = { walletTransferOnly: true };
        const dedicated = TestBed.createComponent(QrScanComponent).componentInstance;
        route.snapshot.data = previousData;
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const stop = vi.fn();
        dedicated.scanner = { enable: true, previewElemRef: { nativeElement: { srcObject: { getTracks: () => [{ stop }] }, pause: vi.fn() } } } as any;
        dedicated.onCodeResult('nano_1111111111111111111111111111111111111111111111111111hifc8npp');
        dedicated.onCodeResult('a'.repeat(64));
        dedicated.onCodeResult('nault-wallet-qr:v1:{}');
        expect(navigate).not.toHaveBeenCalled();
        dedicated.cancelScan();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(['configure-wallet'], { state: { walletQrReturn: true }, replaceUrl: true });
    });

    it('releases the camera on departure and ignores repeated teardown', () => {
        const disable = vi.fn();
        const stop = vi.fn();
        const preview = { srcObject: { getTracks: () => [{ stop }] }, pause: vi.fn() };
        component.scanner = { set enable(value: boolean) { disable(value); }, previewElemRef: { nativeElement: preview } } as any;
        component.stopCamera();
        component.ngOnDestroy();
        expect(disable).toHaveBeenCalledWith(false);
        expect(stop).toHaveBeenCalledTimes(1);
        expect(preview.srcObject).toBeNull();
    });
});
