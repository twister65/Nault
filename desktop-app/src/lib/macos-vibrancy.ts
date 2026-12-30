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
 * Keep the native role visible. macOS 27 can show both its Globe+F command
 * and Electron's Control+Command+F equivalent. An explicit empty accelerator
 * suppresses Electron's role-default shortcut without hiding the native role.
 * Older/unknown systems retain the default accelerator.
 */
export function nativeFullscreenAccelerator(platform: string, systemVersion: string): string | undefined {
  const major = /^(\d+)(?:\.|$)/.exec(systemVersion);
  return platform === 'darwin' && major && Number(major[1]) >= 27 ? '' : undefined;
}

/** Simple fullscreen hides the macOS menu bar; leave it before disabling Vibrancy. */
export function exitVibrancyFullscreen(
  platform: string, profile: string,
  win: { isDestroyed(): boolean; isSimpleFullScreen(): boolean; setSimpleFullScreen(value: boolean): void } | null
): boolean {
  if (platform !== 'darwin' || profile !== 'electron' || !win ||
      win.isDestroyed() || !win.isSimpleFullScreen()) return false;
  win.setSimpleFullScreen(false);
  return true;
}
