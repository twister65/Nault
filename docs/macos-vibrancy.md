# macOS native appearance

The main window uses Electron's native menu material with active appearance
also when unfocused. The native traffic lights remain in the hiddenInset title
bar; a dedicated draggable strip displays the current version/update status.
The Window Controls Overlay supplies native control geometry.
No dependencies, wallet logic, permission grants or signing changes.

Only the title strip, shell navigation and narrow-window toolbar reveal material. The wallet
view, cards, account/address picker, search and confirmations retain solid
surfaces. Standard editable-field context menus use native roles and omit
Writing Tools and AutoFill. The Nault light/dark palette follows the system appearance automatically,
including live changes. There is no manual theme override.

Reduce Transparency or Increase Contrast disables material; an unknown
preference also disables it. Changes are checked on native theme updates and
window focus, with positive CSS accessibility media queries as a second safeguard.

## macOS 27.3 hardware follow-up

A standalone AppKit NSVisualEffectView was translucent while the initial Nault
candidate remained opaque. Electron 45.8.2 selects its native compositor mode
at BrowserWindow construction; setting vibrancy later is insufficient to
establish that initial translucent widget. Initialize the menu material in
the constructor with a solid bootstrap background, then apply the native
accessibility decision before loading the wallet. Native traffic lights remain intact (no transparent:true). The title strip
is draggable and reserves its own space, including in accessibility modes.
The sidebar tint is reduced and the shell ancestors are cleared explicitly.
After hardware confirmed the material, the remaining opaque rectangle in
the upper sidebar was traced to the `nav-header` background. Its surrounding
shell, representative/status rows and spacing now reveal the same material
as the lower navigation. Balance and incoming cards preserve their own
opaque base colors and light-mode gradients; account-specific representative
headings, the account picker, search and routed wallet content remain opaque.
Accessibility modes still cover the whole sidebar with a solid base.
The theme tint is now fully transparent (previously 8%). The menu material
is requested with visualEffectState active even when the window is unfocused.
macOS still determines the native blur and tint; exact visual match with
system menus and text contrast require hardware validation.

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

Expected with accessibility options off: nativeClass true, sidebar alpha 0,
content opaque. With either accessibility option on, both surfaces are opaque.
The main-process log reports whether the material is enabled, without wallet
or credential data. These indicators do not replace the real Mac visual test.

## Fullscreen on macOS

Native fullscreen moves the window into a dedicated macOS Space. The captured
hardware result showed a uniform background although the CSS veil was zero.
Electron's native behind-window material depends on available background content;
reapplying it on native fullscreen transitions does not guarantee a wallpaper blur.

The View menu has one localized toggle-fullscreen command on macOS
(Command+Shift+F). It reads the current saved appearance on every invocation:
Electron enters native fullscreen (a separate Space); Vibrancy enters simple
fullscreen, retaining the current desktop and auto-hiding the menu bar and Dock.
If either fullscreen mode is active, the same command exits it first.
Changing the appearance while in an incompatible fullscreen mode returns to
windowed mode; invoking the command again enters the mode for the new profile.
No separate Vibrancy item, application-menu rebuild or OS preference change
is needed. The green macOS window control and OS-level behavior are unchanged;
the profile-aware behavior applies to the application's menu and shortcut.
Windows/Linux retain the standard Electron fullscreen role.
Verify on hardware that macOS does not inject a second entry, including
after changing locale, and that both profiles enter and leave the correct mode.
The sidebar has no fullscreen button. The sidebar scrollbar has a
transparent track and translucent thumb with an opaque accessibility fallback.
Both modes hide the dedicated title strip, respect accessibility, and do not
persist fullscreen bounds. The visual effect in simple fullscreen must be
confirmed on the physical Mac; this is not a screenshot or wallpaper workaround.

## Light and dark appearance synchronization

Electron uses `nativeTheme.themeSource = 'system'` on every desktop platform.
The renderer follows Chromium's `prefers-color-scheme` media query, including
live changes. On macOS this keeps the native material, titlebar, menus and
floating About panel synchronized with the wallet. No renderer-to-native
light/dark theme IPC or saved manual color scheme is needed. During a transient appearance
mismatch the sidebar and titlebar use their opaque palette. Reduced
transparency and increased contrast still take precedence.

Display Settings offers Electron (opaque) or Vibrancy (native material,
default). The native process persists the selected profile locally, validates
platform eligibility and updates the main and About windows. The macOS titlebar
and standard native menu should remain available for both profiles.
On macOS 27.3.1 the maintainer reported that menu clicks stopped opening native
menus after changing to Electron, even after rebuilding the application menu.
Electron 45.8.2 removes an AppKit NativeViewHost when calling setVibrancy(null).
Avoid that view-hierarchy change: retain the material behind the fully opaque
BrowserWindow/Chromium background whenever Electron or accessibility requires
opacity, and remove the renderer's transparent shell class. The single
fullscreen command reads the current profile without replacing the menu.
The maintainer confirmed menu access had returned and requested one automatic
fullscreen command; the new unified command still requires hardware validation.
Test switching both ways, including restoration after quitting and the About panel.

## Validation before merge

- Run `node --test scripts/test-macos-vibrancy.test.cjs` and the normal desktop
  compile and Angular tests.
- From the MacBook ARM64: `npm run desktop:macos:arm64`.
- Check startup in both system appearances and switch light/dark while Nault
  is running, with active/inactive windows and accessibility settings toggled.
- Check normal/maximized/fullscreen windows and widths around 940px, keyboard
  focus, native title controls, title drag/double-click, update progress text, sidebar
  and context editing menus. Verify the title strip hides in fullscreen.
- Confirm balance, address, mnemonic, password and transaction confirmation
  surfaces remain opaque; use a test wallet, not production credentials.
- Open and close About repeatedly (including Escape and Cmd+W), compare its
  native blur with the Touch ID panel, and verify its opaque accessibility fallback.
- Retest Touch ID, Nano S Plus USB, Nano X BLE and the unchanged Linux/Windows/PWA.
- Native macOS rendering must be verified on hardware before merging.

### macOS light chrome

The macOS light sidebar uses the browser's semantic light `CanvasText`, neutral gray separators and opaque fallback/search surfaces, and darker semantic status colors (including wallet lock/unlock and representative health). The native macOS material remains unmasked in normal Vibrancy mode. The higher-contrast palette is also applied when native transparency is disabled. The wallet content and its branding keep their existing theme; other platforms and PWA retain their original colors. Native appearance and contrast over real wallpapers still require a MacBook visual check.


### QR scanner dialog
The balance-card camera opens the same in-app scanner dialog as address fields; cancellation preserves the current wallet page. For macOS with native material enabled, the dialog uses translucent, blurred light/dark chrome within the renderer (not a separate native window), with opaque camera preview and device selector. Reduced transparency, increased contrast, forced colors and a native-theme mismatch disable the blur. PWA and other desktop platforms retain their existing modal styling. Verify the dialog on the MacBook in both appearances, including cancellation and camera release.
