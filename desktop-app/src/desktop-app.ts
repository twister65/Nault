import { runDeviceUnlock } from './device-unlock';
import { macAboutDocument, macAboutWindowOptions } from './lib/macos-about';
import { DesktopAppearance, resolveDesktopAppearance, validDesktopAppearance } from './lib/desktop-appearance';
import { allowsMacVibrancy, macVibrancyWindowOptions, nativeFullscreenAccelerator, exitVibrancyFullscreen } from './lib/macos-vibrancy';
import 'core-js/stable';

import { app, net, BrowserWindow, shell, Menu, screen, dialog, ipcMain, IpcMainEvent, IpcMainInvokeEvent, nativeTheme, systemPreferences, nativeImage } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as url from 'url';
import * as path from 'path';
import { accessSync, constants } from 'fs';
import { initialize } from './lib/ledger';
import { configureWebBluetooth } from './lib/web-bluetooth';
import { configureWebHid } from './lib/web-hid';
import { configureWalletPermissions } from './lib/wallet-permissions';
import { desktopLabels } from './lib/desktop-locale';
import { DiagnosticReloadHandoff } from './lib/diagnostic-reload';
import * as settings from 'electron-settings';
const log = require('electron-log');

// Chromium's BlueZ-backed Web Bluetooth on Linux; no raw-socket capability.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'WebBluetooth');

// Diagnostic-only listener: record native main-process exceptions without
// swallowing them or changing Electron's normal uncaught-error behavior.
// This must not log wallet secrets, APDUs, or account addresses.
process.on('uncaughtExceptionMonitor', (error, origin) => {
  console.error('[Nault main uncaught exception]', origin,
    error instanceof Error ? error.stack : error);
});
// Don't want errors to display when checking for update
// Too annoying if there would be long-term problems with the source
// Error would pop up on every launch
let showUpdateErrors = false;
let manualUpdateCheck = false;
let updatePromptOpen = false;
let saveTimeout: ReturnType<typeof setTimeout> | null = null;
let isDownloading = false;
let takeBluetoothChooserCancellation: () => number | null = () => null;
// Display branding only; do not change app.getName() or Electron storage paths.
const displayName = 'Nault by Twister';
const nano_schemes = ['nano', 'nanorep', 'nanoseed', 'nanokey', 'nanosign', 'nanoprocess'];

/**
 * By default, the logger writes logs to the following locations:
  on Linux: ~/.config/nault/logs/{process type}.log
  on macOS: ~/Library/Logs/nault/{process type}.log
  on Windows: %USERPROFILE%\AppData\Roaming\nault\logs\{process type}.log

  error, warn, info, verbose, debug, silly
 * */

 // determine log location
let logLocation = 'Unknown';
switch (process.platform) {
  case 'win32':
    logLocation = '%USERPROFILE%\\AppData\\Roaming\\nault\\logs\\main.log';
    break;
  case 'linux':
    logLocation = '~/.config/nault/logs/main.log';
    break;
  case 'darwin':
    logLocation = '~/Library/Logs/nault/main.log';
    break;
}

// Keep track of window size and position
function windowStateKeeper() {
  type WindowState = {
    x?: number;
    y?: number;
    width: number;
    height: number;
    isMaximized?: boolean;
  };
  let trackedWindow: BrowserWindow | null = null;
  let windowState: WindowState = { width: 1000, height: 600 };
  let newWidth = 1000;
  let newHeight = 600;
  try {
    const dimensions = screen.getPrimaryDisplay().size;
    newWidth = Math.max(newWidth, Math.round(dimensions.width * 0.8));
    newHeight = Math.max(newHeight, Math.round(dimensions.height * 0.85));
  } catch {
    log.warn('Could not calculate default screen size');
  }

  function setBounds(): void {
    const key = 'windowState.main';
    if (settings.hasSync(key)) {
      const candidate = settings.getSync(key);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        const saved = candidate as Partial<WindowState>;
        if (typeof saved.width === 'number' && typeof saved.height === 'number') {
          windowState = { ...saved, width: saved.width, height: saved.height };
          return;
        }
      }
    }
    windowState = { width: newWidth, height: newHeight };
  }

  function saveState(): void {
    if (saveTimeout !== null) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
      if (!trackedWindow || trackedWindow.isDestroyed()) return;
      // Do not persist the screen-sized bounds of either macOS fullscreen mode.
      if (process.platform === 'darwin' && (trackedWindow.isFullScreen() || trackedWindow.isSimpleFullScreen())) return;
      if (!trackedWindow.isMaximized()) {
        windowState = { ...windowState, ...trackedWindow.getBounds() };
      }
      windowState.isMaximized = trackedWindow.isMaximized();
      settings.setSync('windowState.main', windowState);
    }, 100);
  }

  function track(win: BrowserWindow): void {
    trackedWindow = win;
    win.on('resize', saveState);
    win.on('move', saveState);
  }
  setBounds();
  return { ...windowState, track };
}

// Match electron-updater's graphical elevation candidates; never fall back to
// interactive terminal sudo when launched from a desktop menu.
function hasGraphicalElevation(): boolean {
  return ['gksudo', 'kdesudo', 'pkexec', 'beesu'].some(helper =>
    (process.env.PATH || '').split(path.delimiter).filter(dir => path.isAbsolute(dir)).some(dir => {
      try {
        accessSync(path.join(dir, helper), constants.X_OK);
        return true;
      } catch {
        return false;
      }
    })
  );
}

class AppUpdater {
  constructor() {
    // Require explicit confirmation before downloading an update.
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.logger = log;

    autoUpdater.on('update-available', (info) => {
      manualUpdateCheck = false;
      if (isDownloading || updatePromptOpen) return;
      showUpdateErrors = false;
      updatePromptOpen = true;
      const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
      void dialog.showMessageBox({
        type: 'info',
        buttons: [t.update, t.askLater],
        defaultId: 0,
        cancelId: 1,
        title: t.newVersion,
        message: t.updateAvailable,
        detail: `${t.downloadPrompt} ${info.version} ?`
      }).then(({ response }) => {
        updatePromptOpen = false;
        if (response !== 0) return;
        isDownloading = true;
        showUpdateErrors = true;
        // The updater emits its own error event; consume the rejected promise.
        void autoUpdater.downloadUpdate().catch(error => {
          log.warn('Update download failed:', error);
        });
      }).catch(error => {
        updatePromptOpen = false;
        log.warn('Could not display update dialog:', error);
      });
    });

    autoUpdater.on('update-not-available', () => {
      const requestedManually = manualUpdateCheck;
      manualUpdateCheck = false;
      showUpdateErrors = false;
      if (!requestedManually) return;
      const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
      void dialog.showMessageBox({
        type: 'info', buttons: [t.ok], title: t.upToDate, message: t.noUpdate
      });
    });

    autoUpdater.on('update-downloaded', () => {
      isDownloading = false;
      showUpdateErrors = true;
      // Native Linux package installations require explicit OS authentication.
      // Do not request a silent installation for deb, rpm or pacman.
      // AppImage updates keep their existing user-space install behavior.
      const isNativeLinuxPackage = process.platform === 'linux' && !process.env.APPIMAGE;
      if (isNativeLinuxPackage && !hasGraphicalElevation()) {
        log.warn('Native Linux update requires a graphical privilege helper (pkexec).');
        showUpdateErrors = false;
        setWalletTitle(mainWindow, `${displayName} - ${autoUpdater.currentVersion}`);
        const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
        void dialog.showMessageBox({
          type: 'error', buttons: [t.ok], title: t.updateError,
          message: t.updateFailed, detail: t.linuxUpdateAuthRequired
        }).catch(error => log.warn('Could not display update error:', error));
        return;
      }
      autoUpdater.quitAndInstall(!isNativeLinuxPackage, true);
    });

    autoUpdater.on('download-progress', progressObj => {
      sendStatusToWindow(progressObj);
    });

    autoUpdater.on('error', error => {
      log.error('There was a problem updating Nault:', error);
      const shouldNotify = showUpdateErrors || manualUpdateCheck;
      isDownloading = false;
      manualUpdateCheck = false;
      showUpdateErrors = false;
      updatePromptOpen = false;
      setWalletTitle(mainWindow, `${displayName} - ${autoUpdater.currentVersion}`);
      if (!shouldNotify) return; // Keep automatic checks silent on network errors.
      const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
      void dialog.showMessageBox({
        type: 'error',
        buttons: [t.ok],
        title: t.updateError,
        message: t.updateFailed,
        detail: `${t.errorLog} ${logLocation}`
      });
    });
  }
}
new AppUpdater();

// Register handler for nano: links
if (process.platform === 'darwin') {
  nano_schemes.forEach((scheme) => app.setAsDefaultProtocolClient(scheme));
} else {
  const args = process.argv[1] ? [path.resolve(process.argv[1])] : [];
  nano_schemes.forEach((scheme) => app.setAsDefaultProtocolClient(scheme, process.execPath, args));
}

// The user's wallet language overrides the OS locale for native menus.
// Accept only registered wallet languages from the trusted renderer.
const supportedMenuLanguages = new Set([
  'en', 'fr', 'es', 'de', 'zh-HK',
  'nb', 'da', 'nl', 'fi', 'pt-BR', 'it', 'ja', 'ko', 'zh-CN'
]);
let applicationMenuLocale: string | null = null;
let mainWindow: BrowserWindow | null = null;
let macAboutWindow: BrowserWindow | null = null;
const desktopAppearanceKey = 'appearance.desktopProfile';
let desktopAppearance: DesktopAppearance = resolveDesktopAppearance(process.platform, undefined);
let refreshMacWalletAppearance: (() => void) | undefined;
let refreshMacAboutAppearance: (() => void) | undefined;
const diagnosticReload = new DiagnosticReloadHandoff();

// The desktop UI is bundled locally. Reject navigation and privileged IPC
// from any page other than this exact file (fragment routes are allowed).
const trustedIndexPath = path.resolve(__dirname, '../../dist/index.html');

function isTrustedWalletURL(candidate: string): boolean {
  try {
    const parsed = new url.URL(candidate);
    return parsed.protocol === 'file:' &&
      !parsed.hostname &&
      !parsed.search &&
      url.fileURLToPath(parsed) === trustedIndexPath;
  } catch (_error) {
    return false;
  }
}

function isTrustedLedgerSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!mainWindow &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    !!event.senderFrame &&
    event.senderFrame === event.sender.mainFrame &&
    isTrustedWalletURL(event.senderFrame.url);
}

// Validate the sender before handling any Ledger IPC, including account reads
// and signing requests. This does not replace transaction confirmation on
// the physical Ledger display.
initialize(isTrustedLedgerSender, process.platform !== 'darwin');

// Read-only desktop locale bridge. Enforce the same main-frame/file origin
// restrictions as Ledger IPC; never expose Electron or general IPC to Angular.
ipcMain.handle('app-device-unlock', async (event, action, id, salt) => {
  if (!isTrustedLedgerSender(event) || !app.isPackaged || process.platform !== 'darwin' ||
      process.arch !== 'arm64') throw new Error('Device unlock unavailable');
  // Only the main process selects the biometric prompt. Never accept renderer text.
  const reason = desktopLabels(applicationMenuLocale ?? app.getLocale()).deviceUnlockReason;
  const result = await runDeviceUnlock(action, reason, id, salt);
  if (!isTrustedLedgerSender(event)) throw new Error('Wallet changed');
  return result;
});

ipcMain.handle('app-system-locale', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted locale request');
  return app.getLocale();
});
// Keep the native menu in sync with the wallet's selected (and saved) language.
// This privileged action is confined to the trusted wallet main frame.
ipcMain.handle('app-menu-language', (event, language: unknown) => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted menu language request');
  if (typeof language !== 'string' || !supportedMenuLanguages.has(language)) {
    throw new Error('Unsupported menu language');
  }
  applicationMenuLocale = language;
  Menu.setApplicationMenu(Menu.buildFromTemplate(getApplicationMenu()));
  if (mainWindow) sendMacTitlebarState(mainWindow);
  return true;
});
// Read-only native connectivity hint. Never expose generic IPC.
ipcMain.handle('app-network-online', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted network status request');
  return net.isOnline();
});

// One-shot timestamp of explicit native chooser cancellation; only the trusted
// local wallet can read it. No Bluetooth identifiers or additional access.
ipcMain.handle('ledger-bluetooth-chooser-cancellation', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted Bluetooth chooser request');
  return takeBluetoothChooserCancellation();
});

// The only cross-document diagnostic transfer: the trusted local main frame
// can save a validated BLE-reset snapshot and the next document consumes it.
ipcMain.handle('app-diagnostic-reload-save', (event, events: unknown) => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted diagnostic reload request');
  return diagnosticReload.save(events);
});
ipcMain.handle('app-diagnostic-reload-take', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted diagnostic restore request');
  return diagnosticReload.take();
});

// Fail closed if Electron cannot report either accessibility preference.
function macVibrancyEnabled(): boolean {
  if (process.platform !== 'darwin' || desktopAppearance !== 'vibrancy') return false;
  try {
    return allowsMacVibrancy(process.platform,
      nativeTheme.prefersReducedTransparency ?? systemPreferences.accessibilityDisplayShouldReduceTransparency,
      nativeTheme.shouldUseHighContrastColors);
  } catch {
    return false;
  }
}

// Only a trusted local wallet main frame can read or change its platform's
// cosmetic profile. No generic settings IPC or themeSource override.
ipcMain.handle('app-appearance-get', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted appearance request');
  return desktopAppearance;
});
ipcMain.handle('app-appearance-set', (event, value: unknown) => {
  if (!isTrustedLedgerSender(event) || !validDesktopAppearance(process.platform, value)) {
    throw new Error('Untrusted or invalid appearance request');
  }
  try {
    settings.setSync(desktopAppearanceKey, value);
  } catch {
    return false;
  }
  const changed = desktopAppearance !== value;
  desktopAppearance = value;
  if (exitVibrancyFullscreen(process.platform, value, mainWindow) && mainWindow) {
    sendMacTitlebarState(mainWindow);
  }
  refreshMacWalletAppearance?.();
  refreshMacAboutAppearance?.();
  if (changed && process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate(getApplicationMenu()));
  }
  return true;
});

// Read-only preference; the same trusted local main-frame check as other IPC.
ipcMain.handle('app-mac-vibrancy', event => {
  if (!isTrustedLedgerSender(event)) throw new Error('Untrusted appearance request');
  return macVibrancyEnabled();
});

// About is a read-only, isolated public document, never a wallet renderer.
function showMacAboutWindow(): void {
  if (process.platform !== 'darwin') return;
  if (macAboutWindow && !macAboutWindow.isDestroyed()) {
    macAboutWindow.show();
    macAboutWindow.focus();
    return;
  }
  const title = desktopLabels(applicationMenuLocale ?? app.getLocale()).about;
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const win = new BrowserWindow({ ...macAboutWindowOptions(), title, parent });
  macAboutWindow = win;
  const contents = win.webContents;
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      win.close();
    }
  });

  // Like the wallet, select a native translucent compositor at construction,
  // then apply the fail-closed system accessibility policy before first paint.
  const refresh = () => {
    if (win.isDestroyed()) return;
    if (macVibrancyEnabled()) {
      win.setVibrancy('popover');
      win.setBackgroundColor('#00000000');
    } else {
      win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#19191B' : '#ffffff');
      win.setVibrancy(null);
    }
  };
  refreshMacAboutAppearance = refresh;
  nativeTheme.on('updated', refresh);
  win.on('focus', refresh);
  win.once('closed', () => {
    nativeTheme.removeListener('updated', refresh);
    if (macAboutWindow === win) {
      macAboutWindow = null;
      refreshMacAboutAppearance = undefined;
    }
  });
  refresh();
  const icon = nativeImage.createFromPath(path.resolve(path.dirname(trustedIndexPath),
    'assets/favicon/android-chrome-192x192.png'));
  const name = ['nault', 'Nault'].includes(app.getName()) ? displayName : app.getName();
  const html = macAboutDocument(name, app.getVersion(), process.versions.electron,
    title, icon.isEmpty() ? '' : icon.toDataURL());
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      refresh();
      win.show();
    }
  });
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {
    if (!win.isDestroyed()) win.destroy();
    log.warn('Could not load the local About panel');
  });
}

// Public window chrome state is sent only to the trusted wallet document.
function sendMacTitlebarState(win: BrowserWindow): void {
  if (process.platform !== 'darwin' || win.isDestroyed() ||
      !isTrustedWalletURL(win.webContents.getURL())) return;
  win.webContents.send('app-mac-titlebar-state', {
    title: win.getTitle(),
    fullscreen: win.isFullScreen() || win.isSimpleFullScreen(),
  });
}

function setWalletTitle(win: BrowserWindow | null, title: string): void {
  if (!win || win.isDestroyed()) return;
  win.setTitle(title);
  sendMacTitlebarState(win);
}

// Unlike the native fullscreen Space, simple fullscreen keeps the window
// on its current desktop, so macOS can still supply a behind-window material.
function toggleMacVibrantFullscreen(): boolean {
  if (process.platform !== 'darwin' || !mainWindow || mainWindow.isDestroyed()) return false;
  const win = mainWindow;
  if (win.isFullScreen()) return false; // Leave the native Space before using this mode.
  if (desktopAppearance !== 'vibrancy' && !win.isSimpleFullScreen()) return false;
  win.setSimpleFullScreen(!win.isSimpleFullScreen());
  sendMacTitlebarState(win);
  return true;
}

function configureMacAppearance(win: BrowserWindow): void {
  if (process.platform !== 'darwin') return;
  let previous: boolean | undefined;
  let previousDark: boolean | undefined;
  const refresh = () => {
    if (win.isDestroyed()) return;
    const enabled = macVibrancyEnabled();
    const dark = nativeTheme.shouldUseDarkColors;
    if (previous !== enabled || previousDark !== dark) {
      if (enabled) {
        win.setVibrancy('menu');
        win.setBackgroundColor('#00000000');
      } else {
        // Cover the native layer before removing it, including on startup.
        win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#19191B' : '#ffffff');
        win.setVibrancy(null);
      }
      previous = enabled;
      previousDark = dark;
      log.info('[macOS Vibrancy] Material ' + (enabled ? 'enabled' : 'disabled'));
    }
    if (isTrustedWalletURL(win.webContents.getURL())) {
      win.webContents.send('app-mac-vibrancy-changed', enabled);
    }
  };
  refreshMacWalletAppearance = refresh;
  nativeTheme.on('updated', refresh);
  win.on('focus', refresh);
  win.webContents.on('did-finish-load', refresh);
  const refreshFullscreen = () => {
    previous = undefined; // Reapply native material after the window style changes.
    refresh();
    sendMacTitlebarState(win);
  };
  win.on('enter-full-screen', refreshFullscreen);
  win.on('leave-full-screen', refreshFullscreen);
  // Simple fullscreen does not consistently emit native Space events.
  let wasFullscreen = false;
  win.on('resize', () => {
    const fullscreen = win.isFullScreen() || win.isSimpleFullScreen();
    if (fullscreen !== wasFullscreen) {
      wasFullscreen = fullscreen;
      sendMacTitlebarState(win);
    }
  });
  win.on('close', () => {
    if (win.isSimpleFullScreen()) win.setSimpleFullScreen(false);
  });
  win.once('closed', () => {
    nativeTheme.removeListener('updated', refresh);
    if (refreshMacWalletAppearance === refresh) refreshMacWalletAppearance = undefined;
  });
  refresh();

  // Standard native editing roles only. No selection text, URL, clipboard
  // contents or WebFrameMain is forwarded to Menu (no Writing Tools/AutoFill).
  win.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable || params.frame !== win.webContents.mainFrame ||
        !isTrustedWalletURL(params.frame.url)) return;
    const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
    const flags = params.editFlags;
    Menu.buildFromTemplate([
      { role: 'undo', label: t.undo, enabled: flags.canUndo },
      { role: 'redo', label: t.redo, enabled: flags.canRedo },
      { type: 'separator' },
      { role: 'cut', label: t.cut, enabled: flags.canCut },
      { role: 'copy', label: t.copy, enabled: flags.canCopy },
      { role: 'paste', label: t.paste, enabled: flags.canPaste },
      { role: 'selectAll', label: t.selectAll, enabled: flags.canSelectAll }
    ]).popup({ window: win });
  });
}

function createWindow () {
  // Get window state
  const mainWindowStateKeeper = windowStateKeeper();

  // Create the browser window.
  const currentWindow = new BrowserWindow({
    x: mainWindowStateKeeper.x,
    y: mainWindowStateKeeper.y,
    width: mainWindowStateKeeper.width,
    height: mainWindowStateKeeper.height,
    // Establish the native translucent widget at creation, not after
    // BrowserWindow has already selected an opaque compositor.
    ...macVibrancyWindowOptions(process.platform),
    webPreferences:
    {
      // Renderer code must not have direct access to Node.js or Electron.
      // Only the narrow IPC bridge from preload.ts is exposed to Angular.
      webSecurity: true,
      sandbox: true,
      devTools: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  mainWindow = currentWindow;
  configureMacAppearance(currentWindow);

  // Block navigation in every frame, not just the top-level document.
  // Electron 44 documents will-frame-navigate, but some generated Electron
  // typings omit its WebContents.on() overload. Define only this event's
  // documented shape instead of widening the entire WebContents to any.
  // Unlike will-navigate, the navigation details are ON the event object.
  type FrameNavigationEvent = {
    url: string;
    isMainFrame: boolean;
    preventDefault(): void;
  };
  const frameNavigationEvents = currentWindow.webContents as unknown as {
    on(event: 'will-frame-navigate', listener: (event: FrameNavigationEvent) => void): void;
  };
  frameNavigationEvents.on('will-frame-navigate', event => {
    if (!event.isMainFrame || !isTrustedWalletURL(event.url)) {
      event.preventDefault();
      log.warn('Blocked navigation outside the trusted wallet document');
    }
  });

  // macOS uses the Chromium WebHID path to avoid the native node-hid crash.
  // Windows/Linux keep the native transport and deny all browser HID access.
  const webHidEnabled = process.platform === 'darwin';
  configureWalletPermissions(currentWindow.webContents.session, currentWindow.webContents, isTrustedWalletURL, webHidEnabled);
  configureWebHid(currentWindow, webHidEnabled, isTrustedWalletURL,
    () => applicationMenuLocale ?? app.getLocale());

  takeBluetoothChooserCancellation = configureWebBluetooth(currentWindow, isTrustedWalletURL,
    () => applicationMenuLocale ?? app.getLocale()).takeUserCancellation;

  // Track window state
  mainWindowStateKeeper.track(currentWindow);

  // Use only the local bundled index.html, never a remote wallet site.
  currentWindow.loadURL(url.pathToFileURL(trustedIndexPath).toString());

  // Emitted when the window is closed.
  currentWindow.on('closed', function () {
    diagnosticReload.clear();
    takeBluetoothChooserCancellation = () => null;
    mainWindow = null;
  });

  // The legacy 'new-window' event was removed in Electron 22.
  // Never create a second Electron window for external web links; use the OS browser.
  currentWindow.webContents.setWindowOpenHandler(({ url: externalUrl }) => {
    try {
      // Do not pass arbitrary protocols (e.g. file:, javascript:) to the OS.
      const parsed = new URL(externalUrl);
      if (parsed.protocol === 'https:') {
        shell.openExternal(externalUrl).catch(error => {
          log.warn('Could not open external URL:', error);
        });
      } else {
        log.warn('Blocked non-HTTPS external URL');
      }
    } catch (error) {
      log.warn('Blocked invalid external URL:', error);
    }
    return { action: 'deny' };
  });

  currentWindow.webContents.on('did-finish-load', function () {
    setWalletTitle(currentWindow, `${displayName} - ${autoUpdater.currentVersion}`);
  });

  const menuTemplate = getApplicationMenu();

  // Create our menu entries so that we can use MAC shortcuts
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

function sendStatusToWindow(progressObj: { bytesPerSecond: number; percent: number; transferred: number; total: number }) {
  let log_message = "Download speed: " + progressObj.bytesPerSecond;
  log_message = log_message + ' - Downloaded ' + Math.round(progressObj.percent) + '%';
  log_message = log_message + ' (' + progressObj.transferred + "/" + progressObj.total + ')';

  log.info(log_message);
  // sending message to ipcRenderer can be done as well but not sure where and how to display it
  // using the title bar instead
  // mainWindow.webContents.send('downloading', Math.round(progressObj.percent));
  setWalletTitle(mainWindow, `${displayName} - ${autoUpdater.currentVersion} - Downloading Update: ${Math.round(progressObj.percent)} %`);
}

// run only one app
const appLock = app.requestSingleInstanceLock();

if (!appLock) {
  app.quit();
} else {
  app.on('ready', () => {
    nativeTheme.themeSource = 'system';
    try {
      desktopAppearance = resolveDesktopAppearance(process.platform, settings.getSync(desktopAppearanceKey));
    } catch { /* Keep the platform default if preferences cannot be read. */ }
    // Once the app is ready, launch the wallet window
    createWindow();

    // on windows, handle deep links on launch
    if (process.platform === 'win32') {
      const deeplink = findDeeplink(process.argv);
      if (deeplink) handleDeeplink(deeplink);
    }

    // Check for any updates on GitHub
    checkForUpdates();
  });

  // Refocus the window if the user attempts to open Nault while it is already open
  app.on('second-instance', (event, argv, workingDirectory) => {
    if (mainWindow) {

      // Detect on windows when the application has been loaded using a nano: link, send it to the wallet to load
      if (process.platform === 'win32') {
        const deeplink = findDeeplink(argv);
        if (deeplink) handleDeeplink(deeplink);
      }

      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  // Detect on macos when the application has been loaded using a nano: link, send it to the wallet to load
  app.on('will-finish-launching', () => {
    app.on('open-url', (event, eventpath) => {
      if (!mainWindow) {
        createWindow();
      }
      handleDeeplink(eventpath);
      event.preventDefault();
    });
  });

  // Quit when all windows are closed.
  app.on('window-all-closed', function () {
    // On OS X it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', function () {
    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (mainWindow === null) {
      createWindow();
    }
  });
}

async function checkForUpdates(manual = false) {
  // Source checkouts have no packaged updater configuration. Never contact the
  // release feed while testing a development branch.
  if (!app.isPackaged) return;
  // Experimental macOS packages are ad-hoc signed, without an updater feed.
  // Never send an old Intel installation to an ARM64-only auto-update.
  if (process.platform === 'darwin') {
    if (manual) {
      await shell.openExternal('https://github.com/twister65/Nault/releases').catch(error => {
        log.warn('Could not open manual macOS release downloads:', error);
      });
    }
    return;
  }
  if (manual) {
    manualUpdateCheck = true;
    showUpdateErrors = true;
  }

  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    // The updater error event does not consume the rejected check promise.
    log.warn('Update check failed:', error);
  }
}

// Build up the menu bar options based on platform
function getApplicationMenu() {
  const t = desktopLabels(applicationMenuLocale ?? app.getLocale());
  const template: any = [
    {
      label: t.edit,
      submenu: [
        {role: 'undo', label: t.undo},
        {role: 'redo', label: t.redo},
        {type: 'separator'},
        {role: 'cut', label: t.cut},
        {role: 'copy', label: t.copy},
        {role: 'paste', label: t.paste},
        {role: 'pasteandmatchstyle', label: t.pasteAndMatchStyle},
        {role: 'delete', label: t.delete},
        {role: 'selectall', label: t.selectAll}
      ]
    },
    {
      label: t.view,
      submenu: [
        {role: 'reload', label: t.reload},
        {role: 'forcereload', label: t.forceReload},
        {role: 'toggledevtools', label: t.toggleDevTools},
        {type: 'separator'},
        {role: 'resetzoom', label: t.resetZoom},
        {role: 'zoomin', label: t.zoomIn},
        {role: 'zoomout', label: t.zoomOut},
        {type: 'separator'},
        {
          role: 'togglefullscreen', label: t.toggleFullScreen,
          accelerator: nativeFullscreenAccelerator(process.platform, process.getSystemVersion())
        }
      ]
    },
    {
      role: 'window',
      label: t.window,
      submenu: [
        {role: 'minimize', label: t.minimize},
        {role: 'close', label: t.close}
      ]
    },
    {
      role: 'help',
      label: t.help,
      submenu: [
        {
          label: t.docs,
          click () { loadExternal('https://docs.nault.cc/'); }
        },
        {
          label: 'Reddit (r/nanocurrency)',
          click () { loadExternal('https://www.reddit.com/r/nanocurrency'); }
        },
        {type: 'separator'},
        {
          label: t.github,
          click () { loadExternal('https://github.com/twister65/Nault'); }
        },
        {
          label: t.bug,
          click () { loadExternal('https://github.com/twister65/Nault/issues/new'); }
        },
        {
          label: t.releaseNotes,
          click () { loadExternal('https://github.com/twister65/Nault/releases'); }
        },
        {type: 'separator'},
        {
          label: t.checkUpdates,
          enabled: app.isPackaged,
          click () {
            void checkForUpdates(true);
          }
        },
      ]
    }
  ];

  if (process.platform === 'darwin') {
    template.unshift({
      label: displayName,
      submenu: [
        {label: t.about, click: showMacAboutWindow},
        {type: 'separator'},
        {
          label: t.checkUpdates,
          enabled: app.isPackaged,
          click () {
            void checkForUpdates(true);
          }
        },
        {type: 'separator'},
        // {role: 'services', submenu: []},
        // {type: 'separator'},
        {role: 'hide', label: t.hide},
        {role: 'hideothers', label: t.hideOthers},
        {role: 'unhide', label: t.unhide},
        {type: 'separator'},
        {role: 'quit', label: t.quit}
      ]
    });

    // Separate opt-in fullscreen without moving to a native macOS Space.
    template[2].submenu.push({
      label: `${t.toggleFullScreen} · Vibrancy`,
      accelerator: 'Command+Shift+F',
      click: toggleMacVibrantFullscreen,
      enabled: desktopAppearance === 'vibrancy'
    });

    // Edit menu
    template[1].submenu.push(
      {type: 'separator'},
      {
        label: t.speech,
        submenu: [
          {role: 'startspeaking', label: t.startSpeaking},
          {role: 'stopspeaking', label: t.stopSpeaking}
        ]
      }
    );

    // Window menu
    template[3].submenu = [
      {role: 'close', label: t.close},
      {role: 'minimize', label: t.minimize},
      {role: 'zoom', label: t.zoom},
      {type: 'separator'},
      {role: 'front', label: t.front}
    ];
  }

  return template;
}

function loadExternal(externalurl: string) {
  shell.openExternal(externalurl);
}

let deeplinkReady = false;
ipcMain.once('deeplink-ready', () => deeplinkReady = true);
function handleDeeplink(deeplink: string) {
  if (!deeplinkReady) {
    ipcMain.once('deeplink-ready', (e) => {
      mainWindow?.webContents.send('deeplink', deeplink);
    });
  } else {
    mainWindow?.webContents.send('deeplink', deeplink);
  }
}

function findDeeplink(argv: string[]) {
  const nano_scheme = new RegExp(`^(${nano_schemes.join('|')}):.+$`, 'g');
  return argv.find((s) => nano_scheme.test(s));
}
