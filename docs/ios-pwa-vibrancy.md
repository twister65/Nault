# iOS / iPadOS PWA — decorative Vibrancy

The installed home-screen web app uses a local frosted-glass-inspired navigation theme on iPhone and iPad (including iPadOS desktop-class browser identification). Safari/Chrome tabs, Android, desktop web apps and Electron retain their existing styling. Detection is cosmetic only; it is not used for permissions, PoW or wallet security.

WebKit cannot expose the system wallpaper or provide Electron/AppKit's native behind-window material to the PWA. The sidebar/drawer and mobile toolbar therefore use a static, opaque decorative gradient with translucent navigation highlights over that local background. No sensitive page is revealed behind the drawer. Balance cards, account picker, search, payment inputs, confirmations, scanner and routed wallet content retain opaque backgrounds. No animation, external images, extra permissions, dependencies or IPC are introduced.

Both wallet light/dark modes work independently of the OS setting. The effect applies only when the browser positively reports no reduced-transparency and no increased-contrast preference. If either media feature is unsupported or either accessibility preference is enabled, the default opaque Nault appearance remains. Forced colors suppress the decorative backgrounds as well.

## Hardware validation before merge

- Install the branch's PWA build on an iPhone and iPad via Add to Home Screen; open the installed app, not an ordinary browser tab.
- Test both wallet appearances, portrait/landscape, open/close of the mobile drawer, card/representative/search readability, and scroll/thumb behavior. Test in split-view on iPad where available.
- Verify that ordinary Safari/Chrome tabs and other platforms keep their previous appearance.
- Enable Reduce Transparency and Increase Contrast separately in iOS accessibility settings; check that the original opaque navigation returns. Confirm sensitive pages and wallet dialogs stay opaque in all cases.
- Repeat scanner, transaction confirmation and notification checks using a disposable test wallet. Do not enter production recovery secrets into a test build.
- The automated Chromium tests simulate platform and accessibility signals; actual iOS WebKit rendering and OS-level preferences must be checked on physical devices.

This PR does not change the signing/notarization or release workflows.
