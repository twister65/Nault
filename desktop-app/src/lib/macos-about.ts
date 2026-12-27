/** Native About panel: preserve upstream attribution and real build metadata.
 * The build number is supplied by the bundle's Info.plist, not Electron's
 * runtime version. Keep both versions distinct.
 */
export function macAboutPanelOptions(name: string, release: string, electronVersion: string) {
  return {
    applicationName: name,
    applicationVersion: release,
    copyright: 'Copyright © 2020 The Nano Community / Andrew Steele',
    credits: `Twister32 · github.com/twister65/Nault\nElectron ${electronVersion}`
  };
}
