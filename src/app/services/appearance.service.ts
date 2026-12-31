import { Injectable, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { APPLE_PWA_ACCESSIBILITY_QUERIES, applePwaVibrancyActive, isAppleStandalonePwa } from './ios-pwa-appearance';
import { desktopAppearanceOptions, platformAppearance, platformAppearanceActive } from './platform-appearance';

@Injectable({ providedIn: 'root' })
export class AppearanceService {
  private readonly bridge = window.naultDesktop?.appearance;
  readonly options = this.bridge ? desktopAppearanceOptions(window.naultDesktop?.platform) : [];
  readonly profile = signal<NaultDesktopAppearance | null>(null);
  readonly busy = signal(false);
  private queries: MediaQueryList[] = [];
  private active = false;
  private applePwa = false;
  private desktop = false;
  private standalone = false;
  private readonly classes = ['linux-desktop-appearance', 'windows-desktop-appearance', 'android-pwa-appearance', 'apple-pwa-vibrancy'];

  private readonly refresh = (): void => {
    const preferences = this.queries.map(query => query.matches);
    const allowed = platformAppearanceActive(preferences);
    const root = document.documentElement;
    const appearance = allowed ? platformAppearance(window.naultDesktop?.platform, navigator.userAgent,
      this.standalone, this.desktop, this.profile()) : null;
    for (const className of this.classes.slice(0, 3)) {
      root.classList.toggle(className, appearance === className);
    }
    root.classList.toggle('apple-pwa-vibrancy', this.applePwa && applePwaVibrancyActive(preferences));
  };

  start(): void {
    if (this.active) return;
    this.active = true;
    this.desktop = environment.desktop || Boolean(window.naultDesktop);
    this.standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    this.applePwa = isAppleStandalonePwa(navigator, this.standalone, this.desktop);
    this.queries = window.matchMedia ? APPLE_PWA_ACCESSIBILITY_QUERIES.map(query => window.matchMedia(query)) : [];
    for (const query of this.queries) query.addEventListener('change', this.refresh);
    this.refresh();
    if (this.bridge && this.options.length) {
      void this.bridge.get().then(value => {
        if (!this.active) return;
        // A missing/invalid response does not enable a cross-platform profile.
        if (typeof value === 'string' && this.options.includes(value as NaultDesktopAppearance)) {
          this.profile.set(value as NaultDesktopAppearance);
          this.refresh();
        }
      }).catch(() => { /* Keep the stock renderer appearance if IPC is unavailable. */ });
    }
  }

  async select(value: string): Promise<boolean> {
    if (!this.bridge || this.busy() || !this.profile() || !this.options.includes(value as NaultDesktopAppearance)) return false;
    if (value === this.profile()) return true;
    this.busy.set(true);
    try {
      const selection = value as NaultDesktopAppearance;
      if (!await this.bridge.set(selection)) return false;
      this.profile.set(selection);
      if (this.active) this.refresh();
      return true;
    } catch {
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  stop(): void {
    this.active = false;
    for (const query of this.queries) query.removeEventListener('change', this.refresh);
    this.queries = [];
    document.documentElement.classList.remove(...this.classes);
  }
}
