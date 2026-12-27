/**
 * Only the web build and a positively identified Linux desktop may link to
 * third-party API-key acquisition. Signed desktop profiles and an unavailable
 * or unknown native platform fail closed. Existing credentials remain usable.
 */
export function allowsPowKeyAcquisitionLink(desktop: boolean, localPow: boolean, platform?: string): boolean {
  return !desktop || (localPow && platform === 'linux');
}
