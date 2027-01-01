import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { environment } from '../../environments/environment';
import { secureEndpoint } from './endpoint-policy';
import { DEFAULT_REPRESENTATIVE } from './default-representative';
import officialNodeRegistry from '../../assets/nodes.json';
import * as url from 'url';
import { TranslocoService, getBrowserCultureLang, getBrowserLang } from '@jsverse/transloco';

export type WalletStore = 'localStorage'|'none';
export type PoWSource = 'server'|'clientCPU'|'clientWebGL'|'best'|'custom'|'nanoTo';
export function normalizePoWSource(source: PoWSource): PoWSource {
  return !environment.localPow && (source === 'clientCPU' || source === 'clientWebGL') ? 'best' : source;
}
export type LedgerConnectionType = 'usb'|'bluetooth';

export interface RpcServerOption {
  name: string;
  value: string;
  api: string | null;
  ws: string | null;
  auth: string | null;
  // Credential required even when its value is no longer available after reload.
  // Never treat this RPC as a public failover candidate.
  authRequired?: boolean;
  shouldRandom: boolean;
  allowFailover?: boolean;
  failoverTarget?: boolean;
  work?: string;
  supportsRepresentativesOnline?: boolean;
  isLocal?: boolean;
}

// The maintainer's explicit recovery group is closed and ordered. Public
// metadata ranking still vetoes unhealthy endpoints, but may not reorder
// these three recipients by latency or PoW availability.
const orderedRecoveryNodes = [
  { value: 'twister32-rsnano', api: 'https://twister32.changeip.net/proxy', ws: 'wss://twister32.changeip.net/ws' },
  { value: 'nano-to', api: 'https://rpc.nano.to/', ws: 'wss://ws.nano.to/' },
  { value: 'bitrequest', api: 'https://www.bitrequest.app:57918/', ws: 'wss://bitrequest.app:57928/' }
];

export function allowsRpcFallback(sourceName: string, target: RpcServerOption): boolean {
  if (target.failoverTarget === false) return false;
  if (orderedRecoveryNodes.some(node => node.value === sourceName)) {
    return !target.isLocal && !target.auth && !target.authRequired &&
      orderedRecoveryNodes.some(node => node.value !== sourceName &&
        node.value === target.value && node.api === target.api && node.ws === target.ws);
  }
  // Existing manually selected community nodes do not gain a new automatic
  // recipient. The explicit "The best" mode can use the full public registry.
  return sourceName === 'random' || (target.value !== 'bitrequest' &&
    target.api !== 'https://www.bitrequest.app:57918/');
}

export function orderRpcFallbackEndpoints(sourceName: string, endpoints: string[]): string[] {
  if (!orderedRecoveryNodes.some(node => node.value === sourceName)) return endpoints;
  return orderedRecoveryNodes.filter(node => endpoints.includes(node.api)).map(node => node.api);
}

export interface AppSettings {
  language: string;
  displayDenomination: string;
  // displayPrefix: string | null;
  walletStore: string;
  displayCurrency: string;
  defaultRepresentative: string | null;
  lockOnClose: number;
  lockInactivityMinutes: number;
  ledgerReconnect: LedgerConnectionType;
  powSource: PoWSource;
  multiplierSource: number;
  customWorkServer: string;
  pendingOption: string;
  decentralizedAliasesOption: string;
  serverName: string;
  // Only private/custom/offline selections are pinned. A public node selected
  // manually stays preferred while healthy, but can fail over if RPC fails.
  serverPinned: boolean;
  serverAPI: string | null;
  serverWS: string | null;
  serverAuth: string | null;
  minimumReceive: string | null;
  walletVersion: number | null;
  identiconsStyle: string;
}

@Injectable()
export class AppSettingsService {
  storeKey = `nanovault-appsettings`;
  private readonly defaultRepresentativeMigrationKey = 'nanovault-default-representative-twister32-v1';
  readonly serverFailover$ = new Subject<{ previousName: string; nextName: string }>();
  // Explicit best-mode completion is not a failure and must not show a failover warning.
  readonly serverBestSelected$ = new Subject<void>();

  settings: AppSettings = {
    language: '',
    displayDenomination: 'mnano',
    // displayPrefix: 'xrb',
    walletStore: 'localStorage',
    displayCurrency: 'USD',
    defaultRepresentative: DEFAULT_REPRESENTATIVE.id,
    lockOnClose: 1,
    lockInactivityMinutes: 30,
    ledgerReconnect: 'usb',
    powSource: 'best',
    multiplierSource: 1,
    customWorkServer: '',
    pendingOption: 'amount',
    decentralizedAliasesOption: 'disabled',
    serverName: 'twister32-rsnano',
    serverPinned: false,
    serverAPI: null,
    serverWS: null,
    serverAuth: null,
    minimumReceive: '0.000001',
    walletVersion: 1,
    identiconsStyle: 'nanoidenticons',
  };

  // GitHub is the source of truth for this read-only registry. Angular packages
  // nodes.json with the app, so first launch does not depend on GitHub or Apache.
  private readonly officialNodes: RpcServerOption[] = (officialNodeRegistry as RpcServerOption[])
    .filter(server => {
      try {
        // Public registry nodes require both RPC and WSS so automatic
        // selection never produces a wallet with no confirmation stream.
        return !!server.name && !!server.value && !!server.api && !!server.ws &&
          secureEndpoint(server.api, 'rpc') === server.api &&
          secureEndpoint(server.ws, 'ws') === server.ws &&
          (!server.work || secureEndpoint(server.work, 'rpc') === server.work);
      } catch (_) { return false; }
    });
  private readonly localNodeStoreKey = 'nanovault-rpc-local-nodes';
  private localNodes: RpcServerOption[] = [];
  // RPC credentials are session-memory-only. They never enter localStorage.
  private readonly localAuth = new Map<string, { endpoint: string; token: string }>();
  private rankedEndpoints: string[] | null = null;
  // Session-local capability quarantine: metadata success cannot clear a
  // required wallet RPC failure. Explicit manual selection remains possible.
  private readonly incompatibleWalletRpcUntil = new Map<string, number>();

  markWalletRpcIncompatible(endpoint: string): void {
    this.incompatibleWalletRpcUntil.set(endpoint, Date.now() + 5 * 60_000);
  }

  isWalletRpcIncompatible(endpoint: string): boolean {
    const until = this.incompatibleWalletRpcUntil.get(endpoint);
    if (until === undefined) return false;
    if (until > Date.now()) return true;
    this.incompatibleWalletRpcUntil.delete(endpoint);
    return false;
  }
  private pendingBestStartupSelection = false;
  serverOptions: RpcServerOption[] = this.buildServerOptions();

  private buildServerOptions(): RpcServerOption[] {
    return [
      { name: 'The best', value: 'random', api: null, ws: null, auth: null, shouldRandom: false },
      ...this.officialNodes,
      ...this.localNodes,
      { name: 'New', value: 'custom', api: null, ws: null, auth: null, shouldRandom: false },
      { name: 'Offline', value: 'offline', api: null, ws: null, auth: null, shouldRandom: false }
    ];
  }

  private persistLocalNodes(): void {
    // Whitelist persisted fields. In-memory auth tokens must not be copied
    // into browser storage, even if an imported legacy object contains one.
    const entries = this.localNodes.map(node => ({
      name: node.name, value: node.value, api: node.api, ws: node.ws,
      isLocal: true, shouldRandom: false,
      authRequired: node.authRequired === true,
      allowFailover: node.allowFailover === true
    }));
    localStorage.setItem(this.localNodeStoreKey, JSON.stringify(entries));
  }

  private loadLocalNodes(): void {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(this.localNodeStoreKey) || '[]');
      if (!Array.isArray(parsed)) throw new Error('Invalid local node list');
      this.localNodes = parsed.filter((node): node is RpcServerOption => {
        if (!node || typeof node !== 'object' || !node.isLocal ||
            typeof node.value !== 'string' || !/^local-[a-z0-9-]+$/.test(node.value) ||
            typeof node.name !== 'string' || !node.name.trim() ||
            typeof node.api !== 'string') return false;
        try {
          secureEndpoint(node.api, 'rpc');
          if (node.ws) secureEndpoint(node.ws, 'ws');
          return true;
        } catch (_) { return false; }
      }).map(node => {
        const remembered = this.localAuth.get(node.value);
        const token = remembered?.endpoint === node.api ? remembered.token : null;
        const authRequired = node.authRequired === true || !!token ||
          (typeof node.auth === 'string' && !!node.auth.trim());
        return {
          name: node.name, value: node.value, api: node.api, ws: node.ws || null,
          // Discard legacy storage credentials and never reuse a live token
          // if the stored endpoint hostname has changed.
          auth: token, authRequired, shouldRandom: false, isLocal: true,
          allowFailover: !!node.ws && !authRequired
        };
      });
    } catch (_) { this.localNodes = []; }
    // One-time cleanup of previously persisted plaintext node credentials.
    this.persistLocalNodes();
    this.serverOptions = this.buildServerOptions();
  }

  saveLocalNode(name: string, api: string, ws: string | null, auth: string | null,
    existingId?: string, legacyAuthRequired = false): string {
    const rpc = secureEndpoint(api, 'rpc');
    const websocket = ws && ws.trim() ? secureEndpoint(ws, 'ws') : null;
    const id = existingId && this.localNodes.some(node => node.value === existingId)
      ? existingId : 'local-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const previous = this.localNodes.find(node => node.value === id);
    const remembered = this.localAuth.get(id);
    // Never inherit a token if editing a local node changes its RPC URL.
    // The operator must explicitly re-enter the credential for the new host.
    if (remembered && remembered.endpoint !== rpc) this.localAuth.delete(id);
    if (auth && auth.trim()) this.localAuth.set(id, { endpoint: rpc, token: auth });
    const token = this.localAuth.get(id)?.token || null;
    const authRequired = legacyAuthRequired || !!token ||
      previous?.authRequired === true;
    const entry: RpcServerOption = {
      name: name.trim() || new URL(rpc).hostname,
      value: id, api: rpc, ws: websocket,
      auth: token, authRequired,
      shouldRandom: false, isLocal: true,
      allowFailover: !!websocket && !authRequired
    };
    this.localNodes = [...this.localNodes.filter(node => node.value !== id), entry];
    this.persistLocalNodes();
    this.serverOptions = this.buildServerOptions();
    return id;
  }

  removeLocalNode(id: string): void {
    this.localAuth.delete(id);
    this.localNodes = this.localNodes.filter(node => node.value !== id);
    this.persistLocalNodes();
    this.serverOptions = this.buildServerOptions();
  }

  // Null means the background audit has not finished; [] means no healthy
  // candidates. Neither case authorizes random selection of stale nodes.
  setRankedEndpoints(endpoints: string[]): void {
    this.rankedEndpoints = [...endpoints];
    // If The best was persisted between sessions, start immediately on RsNano
    // while checks run. Apply the highest-ranked result once, without repeated
    // hopping during later network recovery scans.
    const eligible = this.getRankedFallbackEndpoints('') || [];
    if (this.pendingBestStartupSelection && this.settings.serverName === 'random' && eligible.length) {
      this.pendingBestStartupSelection = false;
      const best = this.serverOptions.find(node =>
        node.api === eligible[0] && node.allowFailover && !!node.ws && !node.auth);
      if (best && this.settings.serverAPI !== best.api) {
        this.setAppSettings({ serverAPI: best.api, serverWS: best.ws, serverAuth: null });
        this.serverBestSelected$.next();
      }
    }
  }

  getRankedFallbackEndpoints(excluding: string): string[] | null {
    if (this.rankedEndpoints === null) return null;
    return this.rankedEndpoints.filter(endpoint => endpoint !== excluding &&
      !this.isWalletRpcIncompatible(endpoint) &&
      this.serverOptions.some(node => node.api === endpoint && node.allowFailover &&
        node.failoverTarget !== false && !!node.ws && !node.auth));
  }

  // Simplified list for comparison in other classes
  knownApiEndpoints = this.serverOptions.reduce((acc, server) => {
    if (!server.api) return acc;
    acc.push( server.api.replace(/https?:\/\//g, '') );
    return acc;
  }, [] as string[]);

  constructor(
    private translate: TranslocoService
  ) { }

  loadAppSettings(systemLocale?: string | null) {
    let settings: AppSettings = this.settings;
    const settingsStore = localStorage.getItem(this.storeKey);
    let legacyCustomAuthRequired = false;
    let legacyThemeStored = false;
    if (settingsStore) {
      const stored = JSON.parse(settingsStore) as AppSettings & { lightModeEnabled?: unknown };
      legacyThemeStored = Object.prototype.hasOwnProperty.call(stored, 'lightModeEnabled');
      legacyCustomAuthRequired = typeof stored.serverAuth === 'string' &&
        !!stored.serverAuth.trim();
      // Never restore a persisted RPC credential. Preserve only the current
      // tab's in-memory credential until loadServerSettings selects its node.
      // A legacy manual appearance preference must not override the OS.
      const { serverAuth: _discardedCredential, lightModeEnabled: _legacyTheme, ...safeSettings } = stored;
      settings = { ...this.settings, ...safeSettings };
    }
    this.settings = Object.assign(this.settings, settings);
    const normalizedPoW = normalizePoWSource(this.settings.powSource);
    if (normalizedPoW !== this.settings.powSource) {
      this.settings.powSource = normalizedPoW;
      this.saveAppSettings();
    }
    // Migrate old cleartext preferences only AFTER applying their saved
    // non-secret fields. Never overwrite the user's selected RPC with defaults.
    if (legacyCustomAuthRequired || legacyThemeStored) this.saveAppSettings();
    // Older saved settings predate explicit node pinning. Never treat a legacy
    // missing field as an instruction to pin or to override a user preference.
    this.settings.serverPinned = this.settings.serverPinned === true;
    // One-time migration of the old null default. Later explicit blank/custom
    // selections remain under user control.
    if (localStorage.getItem(this.defaultRepresentativeMigrationKey) !== '1') {
      if (settingsStore && this.settings.defaultRepresentative == null) {
        this.settings.defaultRepresentative = DEFAULT_REPRESENTATIVE.id;
        this.saveAppSettings();
      }
      localStorage.setItem(this.defaultRepresentativeMigrationKey, '1');
    }
    this.loadLocalNodes();
    // Preserve pre-existing custom endpoints while making them persistent,
    // individually selectable local entries. No private node is published to GitHub.
    if (this.settings.serverName === 'custom' && this.settings.serverAPI) {
      try {
        const id = this.saveLocalNode('', this.settings.serverAPI, this.settings.serverWS,
          null, undefined, legacyCustomAuthRequired);
        this.settings.serverName = id;
        this.saveAppSettings();
      } catch (_) { /* Keep malformed legacy settings for manual correction. */ }
    }

    const supported = this.translate.getAvailableLangs().map(lang =>
      typeof lang === 'string' ? lang : lang.id
    );
    const fallback = this.translate.getDefaultLang(); // English
    const supportedLocale = (value: string | null | undefined): string | null => {
      if (!value || typeof value !== 'string') return null;
      const normalized = value.trim().toLowerCase().replace(/_/g, '-');
      // Keep the canonical BCP 47 casing from Transloco's supported locales.
      // Preserve the legacy generic "zh" choice as Traditional Chinese.
      // Explicit Simplified Chinese locales must never select that dictionary.
      const traditionalChinese = normalized === 'zh' || normalized === 'zh-hant' ||
        normalized.startsWith('zh-hant-') ||
        ['zh-hk', 'zh-mo', 'zh-tw'].includes(normalized);
      const simplifiedChinese = normalized === 'zh-hans' ||
        normalized.startsWith('zh-hans-') ||
        ['zh-cn', 'zh-sg', 'zh-my'].includes(normalized);
      const norwegianBokmal = normalized === 'no' || normalized.startsWith('no-');
      const brazilianPortuguese = normalized === 'pt' || normalized.startsWith('pt-');
      const candidate = traditionalChinese ? 'zh-hant' :
        simplifiedChinese ? 'zh-hans' :
        norwegianBokmal ? 'nb' :
        brazilianPortuguese ? 'pt-br' : normalized;
      const base = candidate.split('-')[0];
      return supported.find(lang => lang.toLowerCase() === candidate) ??
        supported.find(lang => lang.toLowerCase() === base) ?? null;
    };

    // A saved user choice takes precedence over the OS locale. Obsolete or
    // unsupported saved languages are explicitly reset to English.
    if (this.settings.language) {
      this.settings.language = supportedLocale(this.settings.language) ?? fallback;
    } else if (systemLocale && systemLocale.trim()) {
      // Electron provides the OS locale over the trusted read-only IPC bridge.
      // Do not silently choose the browser language when the OS locale is unsupported.
      this.settings.language = supportedLocale(systemLocale) ?? fallback;
    } else {
      // PWA (or unavailable Electron OS locale): use the browser language.
      this.settings.language = supportedLocale(getBrowserCultureLang())
        ?? supportedLocale(getBrowserLang()) ?? fallback;
    }

    // Persist normalization only for an existing saved preference, without
    // changing the user's server, PoW or wallet settings.
    if (settingsStore && settings.language !== this.settings.language) {
      // Also use the credential-scrubbing writer for locale migrations.
      this.saveAppSettings();
    }

    this.loadServerSettings();

    return this.settings;
  }

  loadServerSettings() {
    const matching = this.serverOptions.find(node => node.value === this.settings.serverName);
    // Migrate explicit public-node pins written by the earlier PR #147 Preview:
    // these prevented failover even after both WS and RPC were unreachable.
    // The preference remains selected until a real RPC failure occurs.
    if (this.settings.serverName === 'random' ||
        (matching?.allowFailover && matching.ws && !matching.auth)) {
      this.settings.serverPinned = false;
    }
    if (this.settings.serverName === 'random') {
      this.pendingBestStartupSelection = !this.rankedEndpoints?.length;
      const availableRank = this.getRankedFallbackEndpoints('');
      const best = this.serverOptions.find(node =>
        node.api === availableRank?.[0] && node.allowFailover && !!node.ws && !node.auth) ||
        // After a successful failover, keep the last valid The best endpoint
        // across reloads while the background ranking is still pending.
        this.serverOptions.find(node => node.api === this.settings.serverAPI &&
          node.allowFailover && !!node.ws && !node.auth) ||
        this.officialNodes.find(node => node.value === 'twister32-rsnano');
      this.settings.serverAPI = best?.api || null;
      this.settings.serverWS = best?.ws || null;
      this.settings.serverAuth = null;
    } else if (matching?.isLocal) {
      this.pendingBestStartupSelection = false;
      this.settings.serverAPI = matching.api;
      this.settings.serverWS = matching.ws;
      this.settings.serverAuth = matching.auth;
    } else if (matching?.value === 'custom') {
      this.pendingBestStartupSelection = false;
      // An unsaved New form is not an active server.
      this.settings.serverAPI = null;
      this.settings.serverWS = null;
      this.settings.serverAuth = null;
    } else {
      this.pendingBestStartupSelection = false;
      // Unknown removed nodes go back to RsNano, never random selection.
      const selected = matching || this.officialNodes.find(node => node.value === 'twister32-rsnano');
      this.settings.serverName = selected?.value || 'offline';
      this.settings.serverAPI = selected?.api || null;
      this.settings.serverWS = selected?.ws || null;
      this.settings.serverAuth = null;
    }
  }

  // A successful RPC failover updates persisted settings and announces its
  // WebSocket endpoint. A stale in-flight request cannot undo another switch.
  // Explicit public nodes may fail over on confirmed RPC failure; authenticated
  // private/custom RPCs and Offline Mode never rotate to public alternatives.
  activateFailover(expectedName: string, expectedApi: string, nextApi: string): boolean {
    if (expectedName === 'custom' || expectedName === 'offline' ||
        this.settings.serverPinned === true) return false;
    const previous = this.serverOptions.find(server => server.api === expectedApi &&
      server.allowFailover && (expectedName === 'random' || server.value === expectedName));
    const next = this.serverOptions.find(server => server.api === nextApi &&
      server.allowFailover && !!server.ws && !server.auth && allowsRpcFallback(expectedName, server));
    if (!previous || !next || !next.api || previous.api === next.api ||
        (expectedName !== 'random' && previous.value !== expectedName) ||
        this.settings.serverName !== expectedName || this.settings.serverAPI !== expectedApi ||
        this.settings.serverAuth) return false;

    // Keep an explicit The best mode as The best, even after it selects a
    // healthy fallback. Otherwise each recovery silently becomes manual mode.
    this.setAppSettings({
      serverName: expectedName === 'random' ? 'random' : next.value,
      serverAPI: next.api, serverWS: next.ws, serverAuth: null
    });
    this.serverFailover$.next({ previousName: previous.name, nextName: next.name });
    return true;
  }

  // Only use a dedicated PoW endpoint when the explicitly selected server
  // advertises one. Preserve the existing RPC work_generate path for all
  // other servers and never use a previous custom PoW URL implicitly.
  getSelectedServerWorkUrl(): string {
    // "The best" retains serverName === 'random', but its active RPC may
    // have a separate work endpoint (e.g. RsNano /pow versus /proxy).
    const selectedByName = this.serverOptions.find(server =>
      server.api && server.value === this.settings.serverName &&
      (!this.settings.serverAPI || server.api === this.settings.serverAPI));
    const active = selectedByName || (this.settings.serverName === 'random'
      ? this.serverOptions.find(server => server.api && server.api === this.settings.serverAPI)
      : null);
    return active?.work || '';
  }

  saveAppSettings() {
    this.settings.powSource = normalizePoWSource(this.settings.powSource);
    // Never persist RPC Authorization credentials, including legacy imports.
    const { serverAuth: _credential, ...safeSettings } = this.settings;
    localStorage.setItem(this.storeKey, JSON.stringify(safeSettings));
  }

  getAppSetting<K extends keyof AppSettings>(key: K): AppSettings[K] | null {
    return this.settings[key] || null;
  }

  setAppSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.settings[key] = value;
    this.saveAppSettings();
  }

  private assignSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.settings[key] = value;
  }

  setAppSettings(settingsObject: Partial<AppSettings>): void {
    for (const key of Object.keys(settingsObject) as Array<keyof AppSettings>) {
      // Reject unexpected keys from imported or legacy settings objects.
      if (!Object.prototype.hasOwnProperty.call(this.settings, key)) continue;
      const value = settingsObject[key];
      if (value !== undefined) this.assignSetting(key, value);
    }

    this.saveAppSettings();
  }

  clearAppSettings() {
    localStorage.removeItem(this.storeKey);
    localStorage.removeItem(this.localNodeStoreKey);
    this.localNodes = [];
    this.localAuth.clear();
    this.serverOptions = this.buildServerOptions();
    this.rankedEndpoints = null;
    this.pendingBestStartupSelection = false;
    this.settings = {
      language: '',
      displayDenomination: 'mnano',
      // displayPrefix: 'xrb',
      walletStore: 'localStorage',
      displayCurrency: 'USD',
      defaultRepresentative: DEFAULT_REPRESENTATIVE.id,
      lockOnClose: 1,
      lockInactivityMinutes: 30,
      ledgerReconnect: 'usb',
      powSource: 'best',
      multiplierSource: 1,
      customWorkServer: '',
      pendingOption: 'amount',
      decentralizedAliasesOption: 'disabled',
      serverName: 'twister32-rsnano',
      serverPinned: false,
      serverAPI: null,
      serverWS: null,
      serverAuth: null,
      minimumReceive: '0.000001',
      walletVersion: 1,
      identiconsStyle: 'nanoidenticons',
    };
  }

  // Get the base URL part of the serverAPI, e.g. https://nanovault.io from https://nanovault.io/api/node-api.
  getServerApiBaseUrl(): string {
    if (!this.settings.serverAPI) return '';
    const u = url.parse(this.settings.serverAPI);
    u.pathname = '/';
    return url.format(u);
  }
}
