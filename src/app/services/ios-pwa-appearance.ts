/** Cosmetic opt-in only: never use this platform hint for permissions or security. */
export interface IosPwaNavigator {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standalone?: boolean;
}

export function isIosStandalonePwa(
  navigator: IosPwaNavigator,
  standaloneDisplayMode: boolean,
  desktop: boolean,
): boolean {
  if (desktop || !(standaloneDisplayMode || navigator.standalone === true)) return false;
  const ios = /\b(iPhone|iPad|iPod)\b/i.test(navigator.userAgent);
  // iPadOS desktop-class Safari can report a Mac user agent and platform.
  const desktopIpad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return ios || desktopIpad;
}
