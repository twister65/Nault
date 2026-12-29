/** Cosmetic platform hints only, never authorization or wallet capabilities. */
export type PlatformAppearance = 'linux-desktop-appearance' | 'windows-desktop-appearance' | 'android-pwa-appearance';

export function platformAppearance(
  desktopPlatform: string | undefined, userAgent: string, standalone: boolean, desktop: boolean,
): PlatformAppearance | null {
  if (desktop) {
    if (desktopPlatform === 'linux') return 'linux-desktop-appearance';
    if (desktopPlatform === 'win32') return 'windows-desktop-appearance';
    return null; // macOS keeps native Vibrancy, unknown desktop keeps stock CSS.
  }
  return standalone && /\bAndroid\b/i.test(userAgent) ? 'android-pwa-appearance' : null;
}

export function platformAppearanceActive(preferences: readonly boolean[]): boolean {
  return !preferences.some(Boolean);
}
