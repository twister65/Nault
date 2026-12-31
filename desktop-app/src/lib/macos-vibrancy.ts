/**
 * Never enable the native material on another platform or with unknown
 * accessibility settings. Keep the opaque stylesheet as the default.
 */
export function allowsMacVibrancy(
  platform: string, reducedTransparency: unknown, increasedContrast: unknown
): boolean {
  return platform === 'darwin' && reducedTransparency === false && increasedContrast === false;
}

/**
 * Electron chooses the native widget's compositing mode at construction.
 * Seed the menu material even when accessibility is initially restricted,
 * so the same window can enable it later. Start with an opaque background;
 * configureMacAppearance immediately applies the fail-closed policy before
 * loading the wallet document. Do not use transparent:true: it hides the
 * standard macOS title controls.
 */
export function macVibrancyWindowOptions(platform: string) {
  return platform === 'darwin' ? {
    titleBarStyle: 'hiddenInset' as const,
    titleBarOverlay: true,
    vibrancy: 'menu' as const,
    visualEffectState: 'active' as const,
    backgroundColor: '#19191B'
  } : {};
}

/**
 * Retain the NSVisualEffectView installed at window creation. In Electron
 * 45.8.2, setVibrancy(null) removes its NativeViewHost from the AppKit view
 * hierarchy; on the tested macOS build the application menu stopped opening
 * after selecting the opaque profile. Cover the material with an opaque
 * BrowserWindow background instead (also sets Chromium's page base color).
 * The renderer independently removes its transparent shell class.
 */
export function applyMacVibrancyAppearance(
  win: { setVibrancy(material: 'menu' | 'popover'): void; setBackgroundColor(color: string): void },
  material: 'menu' | 'popover', enabled: boolean, dark: boolean
): void {
  if (enabled) {
    win.setVibrancy(material);
    win.setBackgroundColor('#00000000');
  } else {
    win.setBackgroundColor(dark ? '#19191B' : '#ffffff');
  }
}

type MacFullscreenWindow = {
  isDestroyed(): boolean;
  isFullScreen(): boolean;
  isSimpleFullScreen(): boolean;
  setFullScreen(value: boolean): void;
  setSimpleFullScreen(value: boolean): void;
};

/**
 * One menu action for both profiles. Always leave the active fullscreen
 * mode first, even if a native window control entered the other mode.
 * Only enter a new mode from a windowed state.
 */
export function toggleMacFullscreenForProfile(
  profile: string, win: MacFullscreenWindow | null
): boolean {
  if (!win || win.isDestroyed()) return false;
  if (win.isSimpleFullScreen()) {
    win.setSimpleFullScreen(false);
  } else if (win.isFullScreen()) {
    win.setFullScreen(false);
  } else if (profile === 'vibrancy') {
    win.setSimpleFullScreen(true);
  } else {
    win.setFullScreen(true);
  }
  return true;
}

/** Leave an incompatible fullscreen mode when the appearance changes. */
export function exitMismatchedMacFullscreen(
  platform: string, profile: string, win: MacFullscreenWindow | null
): boolean {
  if (platform !== 'darwin' || !win || win.isDestroyed()) return false;
  if (profile === 'electron' && win.isSimpleFullScreen()) {
    win.setSimpleFullScreen(false);
    return true;
  }
  if (profile === 'vibrancy' && win.isFullScreen()) {
    win.setFullScreen(false);
    return true;
  }
  return false;
}
