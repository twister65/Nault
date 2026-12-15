import { enableProdMode, provideZoneChangeDetection } from '@angular/core';
import { platformBrowser } from '@angular/platform-browser';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';
import { installDiagnosticListeners, recordDiagnostic } from './app/services/diagnostic-report';

installDiagnosticListeners(window);
recordDiagnostic('application-start');

if (environment.production) {
  enableProdMode();
}

platformBrowser().bootstrapModule(AppModule, { applicationProviders: [provideZoneChangeDetection()], })
  .catch(err => {
    recordDiagnostic('bootstrap-failed');
    console.log(err);
  });
