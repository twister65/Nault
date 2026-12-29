import { contextBridge, ipcRenderer } from 'electron';

// Keep the renderer API intentionally narrow. Do not expose ipcRenderer,
// require(), or the Electron event object to the web page.
// Apply visual preferences inside the isolated preload. Fullscreen exposes
// only a dedicated toggle and validated public state, not generic IPC.
type MacFullscreenState = { simpleFullscreen: boolean; nativeFullscreen: boolean; label: string };
let macFullscreenState: MacFullscreenState | null = null;
const macFullscreenListeners = new Set<(state: MacFullscreenState) => void>();
if (process.platform === 'darwin' && process.isMainFrame) {
  let revision = 0;
  const apply = (enabled: unknown) => {
    document.documentElement.classList.toggle('mac-native-vibrancy', enabled === true);
  };
  // Reserve native traffic-light space even if accessibility disables material.
  document.documentElement?.classList.add('mac-native-titlebar');
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add('mac-native-titlebar');
    const titlebar = document.createElement('div');
    titlebar.id = 'nault-mac-titlebar';
    const title = document.createElement('span');
    title.textContent = 'Nault';
    titlebar.appendChild(title);
    document.body.prepend(titlebar);
    // The Angular theme class is also the source of truth for the native
    // app appearance. Keep the IPC in the isolated preload; no new renderer API.
    let requestedTheme: 'light' | 'dark' | undefined;
    const syncNativeTheme = () => {
      const mode = document.body.classList.contains('light-mode') ? 'light' :
        document.body.classList.contains('dark-mode') ? 'dark' : undefined;
      if (!mode || mode === requestedTheme) return;
      requestedTheme = mode;
      void ipcRenderer.invoke('app-mac-theme', mode).catch(() => {
        if (requestedTheme === mode) requestedTheme = undefined;
      });
    };
    const themeObserver = new MutationObserver(syncNativeTheme);
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    syncNativeTheme();
    ipcRenderer.on('app-mac-titlebar-state', (_event, state: unknown) => {
      if (!state || typeof state !== 'object') return;
      const value = state as { title?: unknown; fullscreen?: unknown; simpleFullscreen?: unknown; nativeFullscreen?: unknown; label?: unknown };
      if (typeof value.title === 'string') title.textContent = value.title;
      document.documentElement.classList.toggle('mac-native-fullscreen', value.fullscreen === true);
      if (typeof value.simpleFullscreen === 'boolean' && typeof value.nativeFullscreen === 'boolean' && typeof value.label === 'string') {
        macFullscreenState = { simpleFullscreen: value.simpleFullscreen, nativeFullscreen: value.nativeFullscreen, label: value.label };
        for (const listener of macFullscreenListeners) listener(macFullscreenState);
      }
    });
    ipcRenderer.on('app-mac-vibrancy-changed', (_event, enabled: unknown) => {
      revision++;
      apply(enabled);
    });
    const requestedRevision = revision;
    void ipcRenderer.invoke('app-mac-vibrancy').then(enabled => {
      if (revision === requestedRevision) apply(enabled);
    }).catch(() => {
      if (revision === requestedRevision) apply(false);
    });
  }, { once: true });
}

const allowedIncoming = new Set(['ledger', 'deeplink']);
const allowedOutgoing = new Set(['ledger', 'deeplink-ready']);

contextBridge.exposeInMainWorld('naultDesktop', {
  deviceUnlock: process.platform === 'darwin' && process.arch === 'arm64'
    ? (action: string, id?: string, salt?: string) => ipcRenderer.invoke('app-device-unlock', action, id, salt)
    : undefined,
  macVibrantFullscreen: process.platform === 'darwin' && process.isMainFrame ? {
    toggle: (): Promise<boolean> => ipcRenderer.invoke('app-mac-toggle-vibrant-fullscreen'),
    subscribe: (listener: (state: MacFullscreenState) => void): (() => void) => {
      if (typeof listener !== 'function') return () => {};
      macFullscreenListeners.add(listener);
      if (macFullscreenState) listener(macFullscreenState);
      return () => { macFullscreenListeners.delete(listener); };
    }
  } : undefined,
  // Read-only runtime metadata.
  electronVersion: process.versions.electron,
  platform: process.platform,
  ledgerUsbMode: process.platform === 'darwin' ? 'webhid' : 'native',
  // Fixed, one-shot diagnostic handoff; no generic IPC or persistent storage.
  saveDiagnosticReload(events: unknown): Promise<boolean> {
    return ipcRenderer.invoke('app-diagnostic-reload-save', events);
  },
  takeDiagnosticReload(): Promise<unknown> {
    return ipcRenderer.invoke('app-diagnostic-reload-take');
  },
  on(channel: string, listener: (...args: any[]) => void): boolean {
    if (!allowedIncoming.has(channel) || typeof listener !== 'function') {
      return false;
    }
    ipcRenderer.on(channel, (_event, ...args) => {
      // Preserve DesktopService's (event, ...args) callback signature.
      // The native IpcRendererEvent must never cross the isolated context.
      listener(null, ...args);
    });
    return true;
  },
  send(channel: string, ...args: any[]): boolean {
    if (!allowedOutgoing.has(channel)) {
      return false;
    }
    ipcRenderer.send(channel, ...args);
    return true;
  },
  // OS locale is read-only and used solely for the renderer's initial language.
  getSystemLocale(): Promise<string> {
    return ipcRenderer.invoke('app-system-locale');
  },
  // Narrow, validated IPC action for synchronizing Electron's native menu.
  setMenuLanguage(language: string): Promise<boolean> {
    return ipcRenderer.invoke('app-menu-language', language);
  },
  isNetworkOnline(): Promise<boolean> {
    return ipcRenderer.invoke('app-network-online');
  },
  takeBluetoothChooserCancellation(): Promise<number | null> {
    return ipcRenderer.invoke('ledger-bluetooth-chooser-cancellation');
  },
  // A single privileged, allowlisted action. No generic invoke is exposed.
  releaseLedgerUsb(): Promise<boolean> {
    return ipcRenderer.invoke('ledger-release-usb');
  },
  beginLedgerSigning(): Promise<boolean> {
    return ipcRenderer.invoke('ledger-signing-start');
  },
  endLedgerSigning(): Promise<boolean> {
    return ipcRenderer.invoke('ledger-signing-end');
  }
});
