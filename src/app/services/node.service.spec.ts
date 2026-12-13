import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';

import { NodeService } from './node.service';
import { NotificationService } from './notification.service';

describe('NodeService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [NodeService]
        });
    });

    it('should be created', inject([NodeService], (service: NodeService) => {
        expect(service).toBeTruthy();
    }));

    it('keeps background first-run failures silent while tracking offline state', inject([NodeService, NotificationService], (service: NodeService, notifications: NotificationService) => {
        const sendError = vi.spyOn(notifications, 'sendError').mockReturnValue(undefined);
        const clear = vi.spyOn(notifications, 'removeNotification').mockReturnValue(undefined);
        service.setOffline(null);
        expect(service.node.status).toBe(false);
        expect(sendError).not.toHaveBeenCalled();
        expect(clear).toHaveBeenCalledWith('node-offline');
    }));

    it('continues to warn when a configured wallet cannot reach its node', inject([NodeService, NotificationService], (service: NodeService, notifications: NotificationService) => {
        const sendError = vi.spyOn(notifications, 'sendError').mockReturnValue(undefined);
        service.setOffline();
        expect(service.node.status).toBe(false);
        expect(sendError).toHaveBeenCalledTimes(1);
    }));
});
