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
