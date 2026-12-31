import { recordDiagnostic } from './diagnostic-report';
import { Injectable } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, TimeoutError } from 'rxjs';
import { take, timeout } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { AppSettingsService } from './app-settings.service';
import { UtilService } from './util.service';
import { WalletService } from './wallet.service';

// API paths are same-origin and inactive until a backend is explicitly deployed.
// Push subscriptions contain private endpoint capabilities: never log them.
const API = '/api/push';
const STORAGE_KEY = 'nault-receivable-push-v1';
const GUIDE_KEY = 'nault-android-push-guide-v1';
const REQUEST_TIMEOUT_MS = 10000;
const BROWSER_TIMEOUT_MS = 15000;
const PERMISSION_TIMEOUT_MS = 30000;

// Only race the browser operation. A late result must never resume a POST or PUT.
async function browserDeadline<T>(operation: Promise<T>, delay = BROWSER_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError()), delay);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

const PRESENTATION_LANGUAGES = new Set(['en', 'fr', 'de', 'es', 'it', 'pt-BR', 'nl', 'da', 'nb', 'fi', 'ja', 'ko', 'zh-CN', 'zh-HK']);

interface PushBinding {
  id: string;
  managementToken: string;
  endpoint: string;
  snapshot: string;
}

interface PushConfig {
  enabled: boolean;
  vapidPublicKey: string;
  notificationPresentationVersion?: number;
}

interface RegistrationResult {
  id: string;
  managementToken: string;
}

// All preferences share one browser PushSubscription and one backend record.
// Update alerts can be enabled without a wallet.
export type PushNotificationKind = 'notifyReceivable' | 'notifyOutgoing' | 'notifyUpdates';

interface PushPreferences {
  notifyReceivable: boolean;
  notifyOutgoing: boolean;
  notifyUpdates: boolean;
}

interface PushSnapshot extends PushPreferences {
  accounts: string[];
  minimumReceiveRaw: string;
  language?: string;
  showAmounts?: boolean;
}

export type ReceivablePushStatus =
  'unsupported' | 'unavailable' | 'ready' | 'enabled' | 'busy' | 'error';

@Injectable({ providedIn: 'root' })
export class ReceivablePushService {
  status: ReceivablePushStatus = 'unavailable';
  busy = false;
  failureKey = 'status.error';

  private reportFailure(error: unknown, browser = false): void {
    this.status = 'error';
    this.failureKey = this.permissionDenied ? 'permission-help'
      : error instanceof TimeoutError ? 'browser-timeout'
      : browser ? 'status.error' : 'failed';
  }

  async retryAvailability(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.checkAvailability();
    } finally {
      this.busy = false;
    }
    if (this.hasSubscription && this.status === 'enabled') await this.sync();
  }

  presentationSupported = false;
  private vapidPublicKey: string | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private swPush: SwPush,
    private wallet: WalletService,
    private settings: AppSettingsService,
    private util: UtilService
  ) {
    if (!this.supported || (!this.isInstalledPwa() && !this.hasSubscription)) this.status = 'unsupported';
    // Angular may rotate an existing subscription. Never silently reuse an
    // obsolete push endpoint or ask permission without a user gesture.
    if (this.supported) {
      this.swPush.pushSubscriptionChanges.subscribe(() => this.scheduleSync());
    }
  }

  get supported(): boolean {
    return !environment.desktop && this.swPush.isEnabled &&
      typeof window !== 'undefined' && window.isSecureContext &&
      'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
  }

  get hasSubscription(): boolean {
    return this.readBinding() !== null;
  }

  private readBinding(): PushBinding | null {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      if (!value) return null;
      const parsed: PushBinding = JSON.parse(value);
      return typeof parsed.id === 'string' && !!parsed.id &&
        typeof parsed.managementToken === 'string' && !!parsed.managementToken &&
        typeof parsed.endpoint === 'string' && !!parsed.endpoint &&
        typeof parsed.snapshot === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  get receivableEnabled(): boolean {
    return this.preferences().notifyReceivable;
  }

  get outgoingEnabled(): boolean {
    return this.preferences().notifyOutgoing;
  }

  get permissionInactive(): boolean {
    return this.supported && Notification.permission !== 'granted';
  }

  get permissionDenied(): boolean {
    return this.supported && Notification.permission === 'denied';
  }

  isInstalledPwa(): boolean {
    if (!this.supported) return false;
    // Safari Home Screen apps (including iPadOS desktop UA) may expose the
    // legacy standalone flag. Do not mistake a normal fullscreen tab for an
    // installed app: Nault's manifest requests standalone display mode.
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return standalone || ['standalone', 'minimal-ui', 'window-controls-overlay']
      .some(mode => window.matchMedia('(display-mode: ' + mode + ')').matches);
  }

  async checkStartupGuide(): Promise<boolean> {
    if (!this.isInstalledPwa()) return false;
    try { if (localStorage.getItem(GUIDE_KEY)) return false; } catch { /* storage unavailable */ }
    await this.checkAvailability();
    // No permission prompt or registration occurs at startup. Retry on a
    // later launch when the backend is unavailable or not yet deployed.
    return !!this.vapidPublicKey && (this.permissionInactive || !this.hasSubscription);
  }

  dismissStartupGuide(): void {
    try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* storage unavailable */ }
  }

  get updatesEnabled(): boolean {
    return this.preferences().notifyUpdates;
  }

  private preferences(): PushPreferences {
    const binding = this.readBinding();
    if (!binding) return { notifyReceivable: false, notifyOutgoing: false, notifyUpdates: false };
    try {
      const snapshot = JSON.parse(binding.snapshot) as Partial<PushSnapshot>;
      // Backward-compatible with opt-in registrations from the first draft.
      // They only enrolled receivable notifications, never release alerts.
      if (typeof snapshot.notifyReceivable !== 'boolean' &&
          typeof snapshot.notifyUpdates !== 'boolean' &&
          typeof snapshot.notifyOutgoing !== 'boolean') {
        return { notifyReceivable: true, notifyOutgoing: false, notifyUpdates: false };
      }
      return {
        notifyReceivable: snapshot.notifyReceivable === true,
        notifyOutgoing: snapshot.notifyOutgoing === true,
        notifyUpdates: snapshot.notifyUpdates === true,
      };
    } catch {
      return { notifyReceivable: true, notifyOutgoing: false, notifyUpdates: false };
    }
  }

  get showAmounts(): boolean {
    const binding = this.readBinding();
    if (!binding) return false;
    try {
      return JSON.parse(binding.snapshot).showAmounts === true;
    } catch {
      return false;
    }
  }

  async setShowAmounts(enabled: boolean): Promise<boolean> {
    const preferences = this.preferences();
    if (this.busy || !this.presentationSupported || !this.hasSubscription ||
        (!preferences.notifyReceivable && !preferences.notifyOutgoing)) return false;
    return this.applyPreferences(preferences, enabled);
  }

  private accounts(): string[] {
    return [...new Set(this.wallet.wallet.accounts.map(account => account.id))]
      .filter(id => /^nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/.test(id))
      .sort();
  }

  private snapshot(preferences: PushPreferences = this.preferences(), showAmounts = this.showAmounts): PushSnapshot {
    const minimum = this.settings.settings.minimumReceive || '0';
    const selectedLanguage = this.settings.settings.language;
    // The deployed notificationPresentationVersion 1 API still uses regional IDs.
    const language = selectedLanguage === 'zh-Hans' ? 'zh-CN' :
      selectedLanguage === 'zh-Hant' ? 'zh-HK' : selectedLanguage;
    return {
      notifyReceivable: preferences.notifyReceivable,
      notifyOutgoing: preferences.notifyOutgoing,
      notifyUpdates: preferences.notifyUpdates,
      // A release-only subscription must not disclose or retain wallet accounts.
      accounts: (preferences.notifyReceivable || preferences.notifyOutgoing) && this.wallet.isConfigured() ? this.accounts() : [],
      minimumReceiveRaw: this.util.nano.mnanoToRaw(minimum).toString(10),
      ...(this.presentationSupported ? {
        language: PRESENTATION_LANGUAGES.has(language) ? language : 'en',
        showAmounts: (preferences.notifyReceivable || preferences.notifyOutgoing) && showAmounts,
      } : {}),
    };
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(API + path, {
        ...init,
        headers: { 'Accept': 'application/json', ...(init.headers || {}) },
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Push service unavailable (' + response.status + ')');
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  async checkAvailability(): Promise<void> {
    this.presentationSupported = false;
    if (!this.supported || (!this.isInstalledPwa() && !this.hasSubscription)) {
      this.vapidPublicKey = null;
      this.status = 'unsupported';
      return;
    }
    try {
      const config: PushConfig = await (await this.request('/config')).json();
      if (config.enabled !== true ||
        typeof config.vapidPublicKey !== 'string' ||
        !/^[A-Za-z0-9_-]{80,120}$/.test(config.vapidPublicKey)) {
        this.vapidPublicKey = null;
        this.status = 'unavailable';
        return;
      }
      this.vapidPublicKey = config.vapidPublicKey;
      this.presentationSupported = config.notificationPresentationVersion === 1;
      this.status = this.hasSubscription ? (this.permissionInactive ? 'error' : 'enabled') : 'ready';
    } catch {
      recordDiagnostic('push-config-unavailable');
      // A missing backend is expected on all existing deployments. No toast,
      // console error, or retry loop on a fresh PWA installation.
      this.vapidPublicKey = null;
      this.status = 'unavailable';
    }
  }

  // Keep the original entry point for existing callers.
  async enable(): Promise<boolean> {
    return this.enableReceivable();
  }

  async enableReceivable(): Promise<boolean> {
    return this.setPreference('notifyReceivable', true);
  }

  async enableUpdates(): Promise<boolean> {
    return this.setPreference('notifyUpdates', true);
  }

  async enableOutgoing(): Promise<boolean> {
    return this.setPreference('notifyOutgoing', true);
  }

  async disableOutgoing(): Promise<boolean> {
    return this.setPreference('notifyOutgoing', false);
  }

  async disableWalletAlerts(): Promise<boolean> {
    if (this.busy) return false;
    const original = this.preferences();
    if (!original.notifyReceivable && !original.notifyOutgoing) return true;
    return this.applyPreferences({ ...original, notifyReceivable: false, notifyOutgoing: false });
  }

  async disableReceivable(): Promise<boolean> {
    return this.setPreference('notifyReceivable', false);
  }

  async disableUpdates(): Promise<boolean> {
    return this.setPreference('notifyUpdates', false);
  }

  private async setPreference(kind: PushNotificationKind, enabled: boolean): Promise<boolean> {
    if (this.busy) return false;
    const original = this.preferences();
    if (original[kind] === enabled) return true;
    if (enabled && (!this.isInstalledPwa() || !this.vapidPublicKey || this.permissionDenied)) return false;
    if (enabled && kind !== 'notifyUpdates' &&
        (!this.wallet.isConfigured() || !this.accounts().length)) return false;

    return this.applyPreferences({ ...original, [kind]: enabled });
  }

  private async applyPreferences(preferences: PushPreferences, showAmounts = this.showAmounts): Promise<boolean> {
    if (!preferences.notifyReceivable && !preferences.notifyOutgoing && !preferences.notifyUpdates) {
      return this.disable();
    }
    const snapshot = this.snapshot(preferences, showAmounts);
    if ((preferences.notifyReceivable || preferences.notifyOutgoing) && !snapshot.accounts.length) return false;

    const binding = this.readBinding();
    this.busy = true;
    this.status = 'busy';
    let subscription: PushSubscription | null = null;
    try {
      if (binding) {
        // An already-permitted browser receives its second notification kind
        // without a new browser permission prompt or a second subscription.
        await this.request('/subscriptions/' + encodeURIComponent(binding.id), {
          method: 'PUT',
          headers: {
            'Authorization': 'Bearer ' + binding.managementToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(snapshot),
        });
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          ...binding, snapshot: JSON.stringify(snapshot)
        } satisfies PushBinding));
      } else {
        // Request permission directly in the explicit opt-in event, before
        // Angular waits asynchronously for a service worker registration.
        // WebKit can otherwise lose the user gesture before PushManager.subscribe
        // asks for permission. Never prompt on startup, sync, retry or opt-out.
        if (this.permissionInactive) {
          const permission = await browserDeadline(Notification.requestPermission(), PERMISSION_TIMEOUT_MS);
          if (permission !== 'granted') throw new Error('Notification permission not granted');
        }
        subscription = await browserDeadline(this.swPush.requestSubscription({
          serverPublicKey: this.vapidPublicKey as string
        }));
        const response: RegistrationResult = await (await this.request('/subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: subscription.toJSON(), ...snapshot }),
        })).json();
        if (!response || typeof response.id !== 'string' || !response.id ||
            typeof response.managementToken !== 'string' || !response.managementToken) {
          throw new Error('Invalid push registration response');
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          id: response.id,
          managementToken: response.managementToken,
          endpoint: subscription.endpoint,
          snapshot: JSON.stringify(snapshot),
        } satisfies PushBinding));
      }
      this.status = 'enabled';
      return true;
    } catch (error) {
      recordDiagnostic('push-registration-failed');
      if (subscription) {
        try { await browserDeadline(this.swPush.unsubscribe()); } catch { /* no registration confirmed */ }
      }
      // Keep the previous preferences and management capability if the server
      // cannot apply an update. An opt-out must not falsely report success.
      this.reportFailure(error, !binding && !subscription);
      return false;
    } finally {
      this.busy = false;
    }
  }

  async disable(): Promise<boolean> {
    if (this.busy) return false;
    const binding = this.readBinding();
    if (!binding) {
      this.status = this.vapidPublicKey ? 'ready' : 'unavailable';
      return true;
    }

    this.busy = true;
    this.status = 'busy';
    try {
      // Server revocation MUST succeed before the local capability is erased.
      // Otherwise the user could keep receiving push after deleting a wallet.
      await this.request('/subscriptions/' + encodeURIComponent(binding.id), {
        method: 'DELETE',
        headers: { 'Authorization': 'Bearer ' + binding.managementToken },
      });
      localStorage.removeItem(STORAGE_KEY);
      try { await browserDeadline(this.swPush.unsubscribe()); } catch { /* server already revoked */ }
      this.status = this.vapidPublicKey ? 'ready' : 'unavailable';
      return true;
    } catch (error) {
      recordDiagnostic('push-removal-failed');
      this.reportFailure(error);
      return false;
    } finally {
      this.busy = false;
    }
  }

  scheduleSync(): void {
    if (!this.hasSubscription || this.syncTimer) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync();
    }, 800);
  }

  async sync(): Promise<void> {
    if (!this.hasSubscription) return;
    if (this.busy) {
      // Do not drop a wallet change during an enrollment or a sync.
      this.scheduleSync();
      return;
    }
    const binding = this.readBinding();
    if (!binding) return;
    const preferences = this.preferences();
    // Wallet removal must stop account monitoring but preserve release alerts.
    if ((preferences.notifyReceivable || preferences.notifyOutgoing) &&
        (!this.wallet.isConfigured() || !this.accounts().length)) {
      if (!(await this.disableWalletAlerts())) this.status = 'error';
      return;
    }
    // Serialize the network mutation against explicit opt-outs and deletion.
    this.busy = true;
    let readingBrowser = true;
    try {
      const subscription = await firstValueFrom(this.swPush.subscription.pipe(take(1), timeout(BROWSER_TIMEOUT_MS)));
      readingBrowser = false;
      if (this.permissionInactive || !subscription || subscription.endpoint !== binding.endpoint) {
        // A rotated or revoked browser endpoint needs explicit re-enrollment.
        // Keep the server management capability available for revocation.
        this.failureKey = 'status.error';
        this.status = 'error';
        return;
      }
      // Discover presentation capabilities before migrating an existing subscription.
      if (!this.vapidPublicKey) {
        await this.checkAvailability();
        if (!this.vapidPublicKey) return;
      }
      const snapshot = this.snapshot();
      const signature = JSON.stringify(snapshot);
      if (signature === binding.snapshot) {
        this.status = 'enabled';
        return;
      }
      await this.request('/subscriptions/' + encodeURIComponent(binding.id), {
        method: 'PUT',
        headers: {
          'Authorization': 'Bearer ' + binding.managementToken,
          'Content-Type': 'application/json',
        },
        body: signature,
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...binding, snapshot: signature }));
      this.status = 'enabled';
    } catch (error) {
      recordDiagnostic('push-sync-failed');
      this.reportFailure(error, readingBrowser);
    } finally {
      this.busy = false;
    }
  }
}
