import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { QrScanComponent } from './qr-scan.component';

describe('AddressBookComponent', () => {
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
