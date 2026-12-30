# Platform appearance and installed icon upgrade — validation plan

This draft follows branding PR #201, and must be validated after legal PR #202.
It changes presentation only, not the wallet, permissions, service worker
registration, notification subscription, desktop identifiers or update feeds.

## Initial appearance proposal

- Electron Linux: neutral opaque navigation, rounded active rows and clear focus.
  Preserve the user's native window decoration (GNOME, KDE, Xfce and others).
- Electron Windows: cool neutral navigation and a compact active-row treatment.
  Preserve native title bar and menus; this is CSS, not native Mica or Acrylic.
- Android installed PWA on phones and tablets: softly rounded navigation rows,
  48 CSS pixel touch targets, responsive drawer, light/dark palettes. Browser
  tabs and other PWAs keep their existing platform-specific styling.
- Keep the existing macOS native Vibrancy and Apple installed-PWA styling.
- Positive reduced-transparency, high/custom contrast or forced-colors settings
  disable the new styles. No new animation or transparency; wallet cards,
  passwords, seed phrases, amounts, dialogs and routed content are not restyled.

These are initial design choices pending maintainer review, not native tests.

## Automatic system color scheme

All Electron builds (Windows, macOS and Linux) use Electron's native system
theme. The shared renderer and PWA follow the browser's
`prefers-color-scheme` query, including changes while running. The sidebar
toggle and appearance preference are removed; the obsolete saved value is
discarded without modifying other preferences. Fullscreen is available exclusively through the native Electron View menu.
The sidebar footer contains only the brand and upstream attribution.

Start in both system themes, switch light/dark twice without restarting,
verify the logo, wallet surfaces, native menus and accessibility settings,
then reload and check that other saved preferences are preserved. For PWA,
repeat in installed and browser modes on supported platforms. The browser
may override the OS preference; browser/launcher-owned splash screens and
window chrome are not controlled by the app. Linux desktop environment
integration also requires a real-device check.

## Desktop theme profile

Display Settings offers two options per Electron platform:
- macOS: Electron (opaque base) / Vibrancy (default, native menu material).
- Windows: Electron (opaque base) / Windows (default, cool neutral sidebar;
  preserves the native Windows titlebar; no Mica/Acrylic API).
- Linux: Electron (opaque base) / Linux (default, neutral sidebar and rounded
  active rows; preserves the user's window manager decorations).

The native process stores and validates the profile separately from wallet
settings. Selection takes effect immediately, persists after quitting, and
never overrides system light/dark or an accessibility fallback. Real macOS
hardware must verify live removal/restoration of the native material, including
the About window. Apple installed PWAs retain the automatic decorative
appearance with no manual choice; installed Android PWAs keep their automatic
touch-friendly styles. Ordinary browser tabs remain unchanged. The footer links to a dedicated local legal-notices route using the same
localized document as About. #202 must merge first; retain the draft warning
and release gate until the legal review is approved. No external link or
separate copy of the notices.

## Existing installed icon upgrade

The maintainer observed after #201 that Ubuntu Chrome kept the old icon until
reinstallation and Android retained the prior Home Screen icon after update.
The versioned 180 (Apple touch icon), 192 and 512 PNG resource names
are an experiment to avoid reusing the old URL; existing names remain available. No change to the manifest URL,
start URL, scope, implicit ID, short name, storage or subscription.
Browser/launcher policies control whether and when installed icons refresh.
The application cannot guarantee or force an OS icon refresh.

Before starting, use a disposable wallet, record version, profile, browser,
existing icon, wallet settings and push subscription; keep a safe offline backup.
Deploy to the same test origin, update normally, restart and record elapsed time.
Do not uninstall, reset service workers, delete site data or change origin merely
to update an icon. If it stays stale, document it as such, do not claim a pass.

| Platform | Required test | Result |
| --- | --- | --- |
| Ubuntu / Chromium PWA | In-place icon refresh, data and push intact | Pending |
| Android phone and tablet / Chromium PWA | In-place icon refresh, touch/navigation, data and push intact | Pending |
| ChromeOS and Windows PWA | In-place icon refresh and data continuity | Pending |
| iOS PWA | Maintainer appearance and functional checks | Passed; installed Home Screen icon remains stale |
| iPadOS and macOS PWA | Existing appearance, icon, data and push regression | Pending |
| Linux Electron DEB/RPM/Pacman/AppImage | In-place upgrade, launchers, light/dark, window controls, Ledger, QR | Pending |
| Windows 10/11 Electron NSIS | In-place upgrade, pinned shortcut, light/dark, accessibility, Ledger, QR | Pending |
| macOS ARM64 Electron | Existing Vibrancy and native controls regression | Pending |

Check representative UI, merchant mode, 360px phone and tablet viewports,
keyboard focus, reduced transparency/contrast, forced colors, and opaque
wallet controls. Repeat with actual packages and real devices. CI validates
renderer CSS, platform selection and resource references, not OS icon caching.
No production deployment or release until the maintainer approves.
