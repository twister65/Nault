/**
 * Never enable the native material on another platform or with unknown
 * accessibility settings. Keep the opaque stylesheet as the default.
 */
export function allowsMacVibrancy(
  platform: string, reducedTransparency: unknown, increasedContrast: unknown
): boolean {
  return platform === 'darwin' && reducedTransparency === false && increasedContrast === false;
}
