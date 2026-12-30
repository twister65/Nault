import { contextBridge, ipcRenderer } from 'electron';

// Keep the renderer API intentionally narrow. Do not expose ipcRenderer,
// require(), or the Electron event object to the web page.
// Apply native visual preferences inside the isolated preload.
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
    ipcRenderer.on('app-mac-titlebar-state', (_event, state: unknown) => {
      if (!state || typeof state !== 'object') return;
      const value = state as { title?: unknown; fullscreen?: unknown };
      if (typeof value.title === 'string') title.textContent = value.title;
      document.documentElement.classList.toggle('mac-native-fullscreen', value.fullscreen === true);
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
  appearance: process.isMainFrame ? {
    get: () => ipcRenderer.invoke('app-appearance-get'),
    set: (profile: string): Promise<boolean> => ipcRenderer.invoke('app-appearance-set', profile)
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
