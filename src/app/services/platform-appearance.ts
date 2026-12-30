/** Cosmetic platform hints only, never authorization or wallet capabilities. */
export type PlatformAppearance = 'linux-desktop-appearance' | 'windows-desktop-appearance' | 'android-pwa-appearance';

export function desktopAppearanceOptions(platform: string | undefined): readonly NaultDesktopAppearance[] {
  switch (platform) {
    case 'darwin': return ['electron', 'vibrancy'];
    case 'win32': return ['electron', 'windows'];
    case 'linux': return ['electron', 'linux'];
    default: return [];
  }
}

export function platformAppearance(
  desktopPlatform: string | undefined, userAgent: string, standalone: boolean, desktop: boolean, profile?: NaultDesktopAppearance | null,
): PlatformAppearance | null {
  if (desktop) {
    if (desktopPlatform === 'linux' && profile === 'linux') return 'linux-desktop-appearance';
    if (desktopPlatform === 'win32' && profile === 'windows') return 'windows-desktop-appearance';
    return null; // Electron base or macOS native material (managed by preload).
  }
  return standalone && /\bAndroid\b/i.test(userAgent) ? 'android-pwa-appearance' : null;
}

export function platformAppearanceActive(preferences: readonly boolean[]): boolean {
  return !preferences.some(Boolean);
}
