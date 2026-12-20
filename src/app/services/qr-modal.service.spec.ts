import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed } from '@angular/core/testing';

import { QrModalService } from './qr-modal.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { QrCameraAvailabilityService } from './qr-camera-availability.service';

describe('QrModalService', () => {
    let service: QrModalService;

    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        });
        service = TestBed.inject(QrModalService);
    });

    it('never opens a modal without detected video hardware', async () => {
        const camera = TestBed.inject(QrCameraAvailabilityService);
        await camera.refresh({ enumerateDevices: async () => [] } as unknown as MediaDevices);
        const open = vi.spyOn(TestBed.inject(NgbModal), 'open');
        await expect(service.openQR('account1', 'account')).rejects.toThrow('QR camera unavailable');
        expect(open).not.toHaveBeenCalled();
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });
});
