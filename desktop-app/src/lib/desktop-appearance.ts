/** Cosmetic profiles. The main process validates every persisted and requested value. */
export type DesktopAppearance = 'electron' | 'vibrancy' | 'windows' | 'linux';

export function platformAppearanceProfile(platform: string): DesktopAppearance {
  if (platform === 'darwin') return 'vibrancy';
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  return 'electron';
}

export function validDesktopAppearance(platform: string, value: unknown): value is DesktopAppearance {
  return value === 'electron' || value === platformAppearanceProfile(platform);
}

export function resolveDesktopAppearance(platform: string, value: unknown): DesktopAppearance {
  return validDesktopAppearance(platform, value) ? value : platformAppearanceProfile(platform);
}
