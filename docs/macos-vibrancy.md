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
window focus, with CSS accessibility media queries as a second safeguard.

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
- Retest Touch ID, Nano S Plus USB, Nano X BLE and the unchanged Linux/Windows/PWA.
- Native macOS rendering must be verified on hardware before merging.
