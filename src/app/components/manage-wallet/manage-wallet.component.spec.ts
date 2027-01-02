import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { ManageWalletComponent } from './manage-wallet.component';

describe('ManageWalletComponent', () => {
    let component: ManageWalletComponent;
    let fixture: ComponentFixture<ManageWalletComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(ManageWalletComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('refuses password changes while locked without opening an unlock modal', async () => {
        component.wallet.locked = true;
        component.newPassword = component.confirmPassword = 'fictional test password';
        const unlock = vi.spyOn(component.walletService, 'requestWalletUnlock').mockResolvedValue(true);
        const write = vi.spyOn(component.walletService, 'setSoftwareWalletPassword').mockResolvedValue(undefined);
        expect(component.canChangePassword).toBe(false);
        await component.changePassword();
        expect(unlock).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
    });

    it('clears entered passwords on lock and blocks concurrent submissions', async () => {
        vi.spyOn(component.deviceUnlock, 'isSupported').mockResolvedValue(false);
        component.wallet.seed = '00'.repeat(32);
        component.wallet.locked = false;
        vi.spyOn(component.walletService, 'isLegacySoftwareWallet').mockReturnValue(false);
        await component.ngOnInit();
        component.newPassword = component.confirmPassword = 'fictional test password';
        let resolve!: () => void;
        const write = vi.spyOn(component.walletService, 'setSoftwareWalletPassword')
            .mockReturnValue(new Promise<void>(r => { resolve = r; }));
        const first = component.changePassword();
        await component.changePassword();
        expect(write).toHaveBeenCalledTimes(1);
        expect(component.canChangePassword).toBe(false);
        component.wallet.locked = true;
        component.wallet.locked$.next(true);
        expect(component.newPassword).toBe('');
        expect(component.confirmPassword).toBe('');
        resolve();
        await first;
        expect(component.canChangePassword).toBe(false);
    });

    it('does not provide plaintext recovery export helpers', () => {
        expect('seedMnemonicValue' in component).toBe(false);
        expect('refreshSeedMnemonic' in component).toBe(false);
        expect('copied' in component).toBe(false);
    });

});
