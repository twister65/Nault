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
 * macOS 27 exposes its own visible Full Screen command (Globe+F) in View
 * alongside Electron's togglefullscreen role (Control+Command+F).
 * Hide the redundant role on affected systems, retaining its accelerator.
 * Keep the existing explicit command on older/unknown macOS and other OSes.
 */
export function showElectronFullscreenMenuItem(platform: string, systemVersion: string): boolean {
  if (platform !== 'darwin') return true;
  const major = /^(\d+)(?:\.|$)/.exec(systemVersion);
  return !major || Number(major[1]) < 27;
}
