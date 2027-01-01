import { expect } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { NanoTransactionMobileComponent } from './nano-transaction-mobile.component';

describe('NanoTransactionMobileComponent', () => {
    let component: NanoTransactionMobileComponent;
    let fixture: ComponentFixture<NanoTransactionMobileComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(NanoTransactionMobileComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('moves the currency marker when the language changes without changing the amount', () => {
        component.transaction = {
            type: 'receive', confirmed: true, amount: '1250000000000000000000000000000',
            addressBookName: 'Test account', local_time_string: ''
        };
        component.settingIdenticonsStyle = 'none';
        component.settings.settings.language = 'en';
        fixture.detectChanges();
        const amount = () => fixture.nativeElement.querySelector('.action-amount .amount').textContent.replace(/\s+/g, ' ').trim();
        expect(amount()).toBe('Ӿ1.25');
        component.settings.settings.language = 'fr';
        fixture.detectChanges();
        expect(amount()).toBe('1,25 Ӿ');
        component.settings.settings.language = 'pt-BR';
        fixture.detectChanges();
        expect(amount()).toBe('Ӿ1,25');
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
