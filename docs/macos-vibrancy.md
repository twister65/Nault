# macOS native appearance

This first iteration uses Electron's native sidebar material, following window
activity. The standard native title bar and its version/update status are
retained rather than extending web content under the traffic lights.
No dependencies, wallet logic, permission grants or signing changes.

Only the shell navigation and narrow-window toolbar reveal material. The wallet
view, cards, account/address picker, search and confirmations retain solid
surfaces. Standard editable-field context menus use native roles and omit
Writing Tools and AutoFill. The existing Nault light/night theme is retained;
macOS controls native appearance. No system-theme option is added.

Reduce Transparency or Increase Contrast disables material; an unknown
preference also disables it. Changes are checked on native theme updates and
window focus, with positive CSS accessibility media queries as a second safeguard.

## macOS 27.3 hardware follow-up

A standalone AppKit NSVisualEffectView was translucent while the initial Nault
candidate remained opaque. Electron 45.8.2 selects its native compositor mode
at BrowserWindow construction; setting vibrancy later is insufficient to
establish that initial translucent widget. Initialize the sidebar material in
the constructor with a solid bootstrap background, then apply the native
accessibility decision before loading the wallet. The standard title bar and
traffic lights remain intact (no transparent:true or custom drag regions).
The sidebar tint is reduced and the shell ancestors are cleared explicitly.
After hardware confirmed the material, the remaining opaque rectangle in
the upper sidebar was traced to the `nav-header` background. Its surrounding
shell, representative/status rows and spacing now reveal the same material
as the lower navigation. Balance and incoming cards preserve their own
opaque base colors and light-mode gradients; account-specific representative
headings, the account picker, search and routed wallet content remain opaque.
Accessibility modes still cover the whole sidebar with a solid base.
The theme tint is now 8% opaque (previously 25%), so the underlying native
blur is more visible. Native menu and sidebar materials are different; the
visual match and text contrast require validation on both macOS appearances.

The floating About panel uses Electron's native macOS popover material, with
no additional CSS veil, and falls back to opaque when accessibility requires
it. It keeps native window controls and uses a separate in-memory session,
no scripts, preload, wallet access or network content. It displays the running
app version, Electron runtime version, Twister32 credit and MIT license.
The original copyright is retained in LICENSE and in packaging metadata;
LICENSE is explicitly included in macOS Resources.
The obsolete fixed build version was removed; Electron Builder derives the
bundle build version from the release and optional CI build number.

For an optional local diagnostic, inspect only the CSS appearance state in the
Electron DevTools console (use a test wallet; never copy wallet data):

```js
({
  nativeClass: document.documentElement.classList.contains('mac-native-vibrancy'),
  reduced: matchMedia('(prefers-reduced-transparency: reduce)').matches,
  contrast: matchMedia('(prefers-contrast: more)').matches,
  sidebar: getComputedStyle(document.querySelector('.nav-container')).backgroundColor,
  content: getComputedStyle(document.querySelector('.content-container')).backgroundColor
})
```

Expected with accessibility options off: nativeClass true, sidebar alpha .08,
content opaque. With either accessibility option on, both surfaces are opaque.
The main-process log reports whether the material is enabled, without wallet
or credential data. These indicators do not replace the real Mac visual test.

## Validation before merge

- Run `node --test scripts/test-macos-vibrancy.test.cjs` and the normal desktop
  compile and Angular tests.
- From the MacBook ARM64: `npm run desktop:macos:arm64`.
- Check both Nault themes with light/dark system appearance, active/inactive
  windows, Reduce Transparency and Increase Contrast toggled while running.
- Check normal/maximized/fullscreen windows and widths around 940px, keyboard
  focus, native title controls, sidebar and context editing menus.
- Confirm balance, address, mnemonic, password and transaction confirmation
  surfaces remain opaque; use a test wallet, not production credentials.
- Open and close About repeatedly (including Escape and Cmd+W), compare its
  native blur with the Touch ID panel, and verify its opaque accessibility fallback.
- Retest Touch ID, Nano S Plus USB, Nano X BLE and the unchanged Linux/Windows/PWA.
- Native macOS rendering must be verified on hardware before merging.
