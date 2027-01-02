# Nault by Twister — display identity and upgrade compatibility

The v2.0.0 branding identifies this independently maintained fork of Nault.
It does not replace the original project attribution, license or third-party
notices, and does not change wallet formats, protocols or network endpoints.

## What changes

- Browser title, install manifest names, loading screen, mobile navigation,
  sidebar branding, About headings and Electron menu/window/update labels.
- Linux desktop entry and AppStream display name.
- Windows NSIS shortcut and uninstall display labels.
- macOS main bundle display name (not its bundle filename or helper identity).

## Logo source and generated assets

The maintainer approved the cobalt shield and tornado on 29 December 2026,
and requested closing the shield on 1 January 2027 to avoid suggesting a security breach.
The revised artwork is `branding/nault-by-twister.png`. The generator
removes its presentation background to produce `branding/nault-by-twister-transparent.png`
and a simplified transparent SVG adaptation of the same symbol. Regenerate the favicon, PWA, Electron,
Linux and SVG variants with `node scripts/generate-brand-icons.cjs` (Node.js
and ImageMagick 7). The committed assets do not require ImageMagick at build time.
Ordinary application icons (including merchant mode, launch screen, Electron,
Linux and favicons) have true alpha transparency; SVG variants have no background.
Only the dedicated maskable icons have an opaque backing and additional clearance
to prevent clipping. The alternate manifest distinguishes ordinary and maskable
icons. Operating systems may apply their own background or mask. Historical
upstream artwork in `src/assets/logo_source` is preserved, not used as the
application's active brand. Nano currency and merchant acceptance marks are unchanged.

Installed icons may update only after the operating system or browser refreshes
its icon cache. Do not clear application data or reinstall merely to refresh
the icon.

## Stable technical identifiers

Keep the npm package name `nault`, Electron Builder product name `Nault`,
application/bundle ID `cc.nault`, Linux executable `nault`, desktop entry
`cc.nault.desktop`, AppStream ID `cc.nault.Nault`, existing release filenames,
GitHub update repository, protocol handlers and macOS `Nault.app` /
`Nault Unlock.app` layout. Do not call `app.setName` or change Electron's
default profile directory as part of this rebrand. The product name remains
unchanged to avoid implicitly changing profile and installer paths.

The PWA continues to use the same served manifest, implicit ID, start URL,
scope, service worker, storage keys and deployment origin. Its short name
remains Nault; browsers and operating systems may retain the prior installed
label until their normal manifest refresh. Do not uninstall/reinstall to force
a label refresh, as this can remove local wallet data.

## Required upgrade validation before release

Use a disposable test wallet and backup, not a production wallet.

- Windows 10/11: install v1.20.5, set up wallet/settings and upgrade using the
  actual NSIS update/install path. Check wallet/account visibility, password,
  optional device unlock, update feed, Nano links, shortcuts (including stale
  or duplicate shortcuts) and uninstall display label.
- Linux: repeat with DEB, RPM, Pacman and AppImage; verify the installed
  desktop entry, AppStream metadata, pinned launcher and retained profile.
- macOS ARM64: replace the old bundle in place (same Nault.app filename),
  verify the main bundle display name, bundle ID, signing/notarization,
  Touch ID unlock, QR camera and Ledger USB/BLE. Check Dock/Finder labels.
- Existing installed PWA on Android, iOS/iPadOS, ChromeOS and desktop:
  update without changing origin or reinstalling; confirm account data,
  settings, passkey/device unlock, service worker and Web Push subscription.
  Check full and short names, including a narrow mobile viewport.
- Before and after each desktop upgrade, confirm that Electron uses the same
  existing profile directory. Do not copy, rename, delete or migrate it as
  part of the branding change.

The static tests enforce unchanged identifiers, not successful real-device
upgrades. Keep the PR in draft until the required upgrade checks are done.
