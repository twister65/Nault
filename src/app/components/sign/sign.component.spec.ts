import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { ActivatedRoute } from '@angular/router';
import { NotificationService } from '../../services/notification.service';
import { NanoBlockService } from '../../services/nano-block.service';
import { SignComponent } from './sign.component';

describe('SignComponent', () => {
    let component: SignComponent;
    let fixture: ComponentFixture<SignComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(SignComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('exposes only the three ordinary signing methods', () => {
        expect(component.signTypes).toEqual(['Internal Wallet or Ledger', 'Seed or Mnemonic+Index', 'Private or Expanded Key']);
    });

    it.each(['2', '', '0'])('rejects a legacy participants query parameter (%s) before preparing a block', async (participants) => {
        const route = fixture.debugElement.injector.get(ActivatedRoute);
        route.snapshot.queryParams = {participants, sign: '1'};
        const notify = vi.spyOn(TestBed.inject(NotificationService), 'sendWarning');
        const signer = vi.spyOn(TestBed.inject(NanoBlockService), 'signOfflineBlock');
        await component.ngOnInit();
        expect(notify).toHaveBeenCalledWith(expect.stringContaining('Multisignature'), {length: 0});
        expect(component.activePanel).toBe('error');
        expect(component.currentBlock).toBeNull();
        expect(signer).not.toHaveBeenCalled();
    });
});
