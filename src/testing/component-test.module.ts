import { vi } from 'vitest';
import { NgModule } from '@angular/core';
import { HttpClientTestingModule, provideHttpClientTesting } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { AppModule } from '../app/app.module';
import { LedgerService } from '../app/services/ledger.service';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

// Use the application's actual declarations and DI graph. No permissive schemas
// or mocked components: invalid templates and missing providers still fail.
@NgModule({ exports: [AppModule, HttpClientTestingModule, RouterTestingModule], imports: [AppModule, RouterTestingModule], providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()] })
export class ComponentTestModule {}

// Constructor smoke tests must not probe hardware.
// Lifecycle and behavior tests configure their own explicit boundary doubles.
export function isolateConstructorIO() {
  vi.spyOn(LedgerService.prototype, 'checkBrowserSupport').mockReturnValue(Promise.resolve());
}
