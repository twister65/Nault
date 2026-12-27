# Installed Apple PWA — decorative Vibrancy

The installed home-screen web app uses a local frosted-glass-inspired navigation theme on iPhone, iPad (including desktop-class Safari), and macOS Safari web apps added to the Dock. Ordinary browser tabs, Android, Windows/Linux web apps and Electron retain their existing styling. Detection is cosmetic only; it is not used for permissions, PoW or wallet security.

WebKit does not provide the native behind-window material to the PWA. The sidebar/drawer and mobile toolbar use a static, opaque decorative gradient with translucent navigation highlights over that local background. No sensitive page is revealed behind the drawer. Balance cards, account picker, search, payment inputs, confirmations, scanner and routed wallet content retain opaque backgrounds. No animation, external images, extra permissions, dependencies or IPC are introduced.

Both wallet light/dark modes work independently of the OS setting. A positive reported Reduce Transparency, Increase Contrast (including custom contrast), or forced-colors preference disables decorative navigation immediately. WebKit does not consistently expose the reduced-transparency media feature ([WebKit bug 175497](https://bugs.webkit.org/show_bug.cgi?id=175497)); the opaque decorative base can therefore still be used when the signal is unavailable. The Vibrancy checkbox next to the appearance toggle is a local persistent opt-out; it cannot override a positive system accessibility signal. When storage is unavailable, the choice is only retained for the session.

## Validation before merge

- Open the branch's **Vercel preview**, not the production PWA. On Mac, use Safari > Add to Dock and open the installed web app. Verify both themes, resize, navigation, scroll thumb, opaque wallet surfaces, and uncheck/recheck Vibrancy; quit and reopen to verify persistence.
- In Xcode use an iOS Simulator (iPhone and iPad), open the same preview in Safari and use Add to Home Screen if available on the simulated OS. Launch from the home screen. A regular tab is intentionally excluded; if the simulator does not offer installation, use a physical device for that test.
- On both devices test portrait/landscape, open/close of the mobile drawer, card/representative/search readability, and scroll/thumb behavior. Test in split-view on iPad where available.
- Verify that ordinary Safari/Chrome tabs and other platforms keep their previous appearance. Electron continues using native macOS Vibrancy.
- Enable Reduce Transparency and Increase Contrast separately in Accessibility settings. If WebKit exposes the signal, the effect switches off; if it does not, manually uncheck Vibrancy. Verify the checkbox cannot override a reported system preference and that disabling the effect returns the ordinary design. Confirm sensitive pages and wallet dialogs stay opaque in all cases.
- Repeat scanner, transaction confirmation and notification checks using a disposable test wallet. Do not enter production recovery secrets into a test build.
- The automated Chromium tests simulate platform and accessibility signals, including unavailable reduced-transparency support; actual WebKit rendering and physical OS preferences require device tests. Simulator tests do not replace camera, biometric or hardware-device validation.

This PR does not change signing/notarization or release workflows.

## Installed PWA update validation

Safari's installed macOS web app uses website data separate from the Safari tab. The update toast in one instance does not prove that the other has detected the update. The app now subscribes to `VERSION_READY` before wallet/network restoration and explicitly checks once controlled by the worker, on return to the foreground or reconnection, and every minute while visible. Checks are throttled to at most one per 15 seconds and non-overlapping. Electron is excluded. Applying the update remains opt-in and is blocked while Ledger signing is in progress.

- Install the preview at a stable branch URL and confirm its build commit in About.
- Deploy a second revision to the same URL with the same application version number; keep the installed app open. In a visible controlled app, wait for the update to finish downloading and verify the persistent “Apply now” action. Repeat after returning from the background and after reconnecting.
- Click Apply now outside a signature operation, confirm the new commit and that the wallet, address book, preferences and local data remain intact.
- Check normal Safari tabs independently. Do not clear site data, unregister the worker, or remove/reinstall a PWA containing wallet data to force updates. The first upgrade from a build without the explicit check may require a normal reload (macOS Cmd+R) or a normal quit/relaunch.

### Observed macOS validation — 2026-12-27

- Installed web app (Safari Add to Dock): on commit `a129cec`, the update notification and Apply now button appeared at 16:31 local time. At 16:32, About displayed `9ebc1c2`, with the same application version, wallet balance, locked state, representative and Vibrancy selection still displayed. This confirms the transition and preservation of the visible state, not yet the new check scheduler (which was introduced in `9ebc1c2`).
- Next: use this documentation-only revision as the second preview deployment, leaving the installed app on `9ebc1c2` open and online. Observe automatic detection and Apply now without reloading manually. Record the new commit and check the same visible state after activation.
