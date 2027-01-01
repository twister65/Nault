import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { AccountDetailsComponent } from './account-details.component';

describe('AccountDetailsComponent', () => {
    let component: AccountDetailsComponent;
    let fixture: ComponentFixture<AccountDetailsComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(AccountDetailsComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('keeps advanced account options and remote signing disabled', () => {
        expect(component.advancedFeaturesEnabled).toBe(false);
        expect(component.showAdvancedOptions).toBe(false);
        expect(component.remoteVisible).toBe(false);

        component.showRemote(false);
        expect(component.remoteVisible).toBe(false);
    });

    it('renders the Nano symbol after confirmed and pending balances without losing decimals', () => {
        // Render the actual template with controlled account data, without RPC or UIkit lifecycle I/O.
        const init = vi.spyOn(AccountDetailsComponent.prototype, 'ngOnInit').mockResolvedValue(undefined);
        try {
            const balanceFixture = TestBed.createComponent(AccountDetailsComponent);
            const details = balanceFixture.componentInstance;
            details.settings.settings.serverAPI = 'https://example.invalid/rpc';
            details.settings.settings.identiconsStyle = 'none';
            details.settings.settings.language = 'fr';
            details.accountID = 'nano_1111111111111111111111111111111111111111111111111111hifc8npp';
            details.account = { balance: '50000000000000000000000000000000', pending: '1250000000000000000000000000000', balanceFiat: 0 };
            balanceFixture.detectChanges();
            const root = balanceFixture.nativeElement as HTMLElement;
            const text = (selector: string) => root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
            expect(text('.account-amounts-primary-confirmed')).toBe('50 Ӿ');
            expect(text('.incoming-label .text-full')).toBe('+1,25 Ӿ');
            details.account.balance = '50500000000000000000000000000000';
            balanceFixture.detectChanges();
            expect(text('.account-amounts-primary-confirmed')).toBe('50,5 Ӿ');
            details.account.balance = '0';
            balanceFixture.detectChanges();
            expect(text('.account-amounts-primary-confirmed')).toBe('0 Ӿ');
            details.accountHistory = [{
                type: 'send', confirmed: true, amount: '100000000000000000000000000000',
                account: details.accountID, hash: '0'.repeat(64), local_date_string: '', local_time_string: ''
            }];
            details.settings.settings.language = 'pt-BR';
            balanceFixture.detectChanges();
            expect(text('td.amount-column .amount-fractional')).toBe(',1');
            expect(text('.incoming-label .text-full')).toBe('+Ӿ1,25');
            details.settings.settings.language = 'en';
            details.account.balance = '50000000000000000000000000000000';
            balanceFixture.detectChanges();
            expect(text('.account-amounts-primary-confirmed')).toBe('Ӿ50');
            expect(text('.incoming-label .text-full')).toBe('+Ӿ1.25');
            expect(text('td.amount-column .amount-fractional')).toBe('.1');
            balanceFixture.destroy();
        } finally {
            init.mockRestore();
        }
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
