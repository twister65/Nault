/** Cosmetic opt-in only: never use this platform hint for permissions or security. */
export interface ApplePwaNavigator {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standalone?: boolean;
}

export function isAppleStandalonePwa(
  navigator: ApplePwaNavigator,
  standaloneDisplayMode: boolean,
  desktop: boolean,
): boolean {
  if (desktop || !(standaloneDisplayMode || navigator.standalone === true)) return false;
  // Android emulation can expose the host MacIntel platform. Prefer the explicit
  // Android UA over the legacy platform hint so the two PWA themes cannot overlap.
  if (/\bAndroid\b/i.test(navigator.userAgent)) return false;
  const ios = /\b(iPhone|iPad|iPod)\b/i.test(navigator.userAgent);
  // Desktop-class iPad Safari and installed macOS web apps both report Macintosh.
  const mac = navigator.platform === 'MacIntel' || /\bMacintosh\b/i.test(navigator.userAgent);
  return ios || mac;
}

export const APPLE_PWA_ACCESSIBILITY_QUERIES = [
  '(prefers-reduced-transparency: reduce)',
  '(prefers-contrast: more)',
  '(prefers-contrast: custom)',
  '(forced-colors: active)',
] as const;

/** Unknown media features do not match. The local decorative base stays opaque,
 * even when WebKit does not expose a system preference. */
export function applePwaVibrancyActive(preferences: readonly boolean[]): boolean {
  return !preferences.some(Boolean);
}
