import { expect, vi } from "vitest";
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
