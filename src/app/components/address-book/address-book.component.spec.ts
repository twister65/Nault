import { expect } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { AddressBookComponent, addressBookImportOrigin } from './address-book.component';

describe('AddressBookComponent', () => {
    let component: AddressBookComponent;
    let fixture: ComponentFixture<AddressBookComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(AddressBookComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('offers only a file export on the local HTTP test origin and clears any prior QR data', async () => {
        component.addressBookQRExportUrl = 'https://previous.example/import-address-book#old';
        component.addressBookQRExportImg = 'old';
        component.addressBookShowQRExport = true;
        await component.exportAddressBook();
        expect(component.addressBookShowFileExport).toBe(true);
        expect(component.addressBookShowQRExport).toBe(false);
        expect(component.addressBookQRExportUrl).toBe('');
        expect(component.addressBookQRExportImg).toBe('');
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});

describe('Address book QR export origin', () => {
    it('uses the exact HTTPS fork or self-hosted origin, including its port', () => {
        for (const url of ['https://twister32.changeip.org/', 'https://wallet.example:8443/path']) {
            const location = new URL(url);
            expect(addressBookImportOrigin(location)).toBe(location.origin);
        }
    });

    it('never generates new export links for upstream, file URLs or loopback origins', () => {
        for (const url of ['https://nault.cc/', 'https://www.nault.cc/', 'file:///wallet/index.html',
            'http://wallet.example/', 'https://localhost/', 'https://127.0.0.1/', 'https://[::1]/']) {
            expect(addressBookImportOrigin(new URL(url))).toBeNull();
        }
    });
});
