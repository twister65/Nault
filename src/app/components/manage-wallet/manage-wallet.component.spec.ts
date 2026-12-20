import { expect, vi } from "vitest";
import { TranslocoService } from "@jsverse/transloco";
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

    it('localizes each clipboard confirmation without exposing recovery material', () => {
        const translate = vi.spyOn(TestBed.inject(TranslocoService), 'translate').mockImplementation((key: any) => key);
        const success = vi.spyOn(component.notifications, 'sendSuccess').mockImplementation(() => {});
        const remove = vi.spyOn(component.notifications, 'removeNotification').mockImplementation(() => {});
        for (const [kind, key] of [
            ['mnemonic', 'configure-wallet.new-wallet.successfully-copied-secret-recovery-mnemonic'],
            ['seed', 'ui-notifications.wallet-seed-copied'],
            ['privateKey', 'ui-notifications.wallet-private-key-copied'],
            ['export', 'ui-notifications.wallet-export-copied'],
        ] as const) {
            component.copied(kind);
            expect(translate).toHaveBeenLastCalledWith(key);
            expect(remove).toHaveBeenLastCalledWith('success-copied');
            expect(success).toHaveBeenLastCalledWith(key, { identifier: 'success-copied' });
        }
    });

    it('generates a compatible 24-word backup without Node stream hashing', async () => {
        // Public deterministic BIP39 test vector; never a wallet for real funds.
        const isolated = Object.create(ManageWalletComponent.prototype) as any;
        isolated.wallet = { type: 'seed', seed: '00'.repeat(32), locked: false };
        isolated.mnemonicGeneration = 0;
        isolated.seedMnemonicValue = '';
        await isolated.refreshSeedMnemonic(false);
        expect(isolated.seedMnemonicValue).toBe(Array(23).fill('abandon').concat('art').join(' '));
        isolated.wallet.locked = true;
        await isolated.refreshSeedMnemonic(true);
        expect(isolated.seedMnemonicValue).toBe('');
    });

});
