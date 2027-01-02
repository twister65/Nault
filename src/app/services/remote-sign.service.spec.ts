import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';

import { Router } from '@angular/router';
import { RemoteSignService } from './remote-sign.service';

describe('RemoteSignService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [RemoteSignService]
        });
    });

    const account = 'nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3';
    const block = {account, representative: account, previous: '0'.repeat(64), balance: '1', link: 'A'.repeat(64)};

    it('continues to accept ordinary remote signing links', () => {
        const service = TestBed.inject(RemoteSignService);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const payload = JSON.stringify({block});
        expect(service.checkSignBlock(payload)).toBe(true);
        service.navigateSignBlock(new URL('nanosign:' + payload));
        expect(navigate).toHaveBeenCalledWith(['sign'], {queryParams: {
            sign: 1, n_account: block.account, n_previous: block.previous,
            n_representative: block.representative, n_balance: block.balance, n_link: block.link,
        }});
    });

    it.each([2, 0, null, ''])('rejects legacy multi-participant envelopes (%s)', participants => {
        const service = TestBed.inject(RemoteSignService);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
        const payload = JSON.stringify({block, participants});
        expect(service.checkSignBlock(payload)).toBe(false);
        service.navigateSignBlock(new URL('nanosign:' + payload));
        service.navigateProcessBlock(new URL('nanoprocess:' + payload));
        expect(navigate).not.toHaveBeenCalled();
    });
});
