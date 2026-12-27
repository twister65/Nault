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
