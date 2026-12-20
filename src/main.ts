import { enableProdMode, provideZoneChangeDetection } from '@angular/core';
import { platformBrowser } from '@angular/platform-browser';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';
import { installDiagnosticListeners, recordDiagnostic, restoreDiagnosticsAfterReload } from './app/services/diagnostic-report';

installDiagnosticListeners(window);

async function startApplication(): Promise<void> {
  // Restore the one-shot native handoff before any new startup events.
  if (window.naultDesktop?.takeDiagnosticReload) await restoreDiagnosticsAfterReload(window);
  recordDiagnostic('application-start');

  if (environment.production) {
    enableProdMode();
  }

  await platformBrowser().bootstrapModule(AppModule, { applicationProviders: [provideZoneChangeDetection()], })
    .catch(err => {
      recordDiagnostic('bootstrap-failed');
      console.log(err);
    });
}

void startApplication();
