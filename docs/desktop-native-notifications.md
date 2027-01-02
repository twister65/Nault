# Native desktop notifications — post-v2.0.0 design draft

Status: **documentation only, deferred until Nault by Twister v2.0.0 is
published**. No feature, backend endpoint, auto-start policy or production
deployment is approved or implemented by this PR. Keep this PR in draft and
refresh it against master after release and hardware validation of the release.

## Current behavior and reason for a separate implementation

PR #92 introduced the installed-PWA Web Push feature. It uses standard Web Push
with VAPID, Angular service worker/SwPush and the separately deployed
nault-web-push-backend on Debian-salon. It intentionally excludes Electron:
`ReceivablePushService.supported` rejects the desktop environment, and the
Electron window loads the packaged application from a local file URL.
Simply enabling the existing PWA switches for the desktop build would not
provide a valid browser PushSubscription or equivalent background delivery.

Electron provides a native Notification API in its main process. It displays
OS notifications but is not, on its own, a delivery transport for new events
when the application has completely exited. Preserve the existing PWA flow
and the existing Electron updater; do not install Firebase or assume an
external notification provider is required.

## Goals

- Windows, Linux and macOS signed/notarized desktop packages where applicable.
- Separate opt-in preferences for incoming receivable XNO, outgoing confirmed
  XNO, and verified desktop release/update availability; all off by default.
- Display amounts off by default; localize notices and preferences in every
  supported application language. Prefer neutral text while the wallet is locked.
- Keep notifications independent of transaction signing, Ledger connection,
  Proof of Work and automatic receipt. Do not require a separate third-party account.
- Reuse the existing Web Push backend's event semantics, verification and
  deduplication where practical, rather than maintain two conflicting definitions.
- Preserve the ordinary desktop update checks, explicit install/restart choices,
  integrity checks and Ledger safety guards. PWA deployment notifications must
  never be mistaken for an Electron release.

## Delivery model and phases

1. **Foreground / process running.** Investigate the existing selected-node
   WebSocket and verified RPC confirmation path. A narrow, trusted desktop
   event pipeline can emit a local native notification without new server-side
   subscriptions. Check confirmation, direction and account membership;
   deduplicate by verified event identity, including reconnects, and handle
   outgoing transactions initiated on another device. A disconnected node
   must not produce speculative alerts. Do not monitor private wallet data
   before approved startup authentication. Establish this phase independently
   of a closed-window experience.
2. **Optional keep-running in the background.** Only after explicit user
   approval, consider a main-process/tray mode. Closing the window is not the
   same as quitting the process; offer a clearly labelled Quit action which
   stops connections and notification delivery. No hidden background process or
   launch-at-login enabled by default. Assess Linux desktop tray support,
   Windows notification area and native macOS behavior. Never keep the wallet's
   decrypted secrets or a hidden unlocked renderer alive just to monitor events.
3. **Completely quit / process absent.** Not part of phase 1 or 2. Research a
   separately approved OS-supported mechanism or optional background agent
   if uninterrupted delivery is genuinely required. Platform-specific push
   services have separate constraints; no promise of delivery while terminated.
   Prefer the installed PWA for this requirement until the implementation is
   reviewed. No external provider, paid service or OS registration assumed.
4. **Backend reuse, if justified.** If a persistent backend transport is
   required, design a dedicated authenticated desktop event subscription
   (for example a bounded stream or polling endpoint with reconnect/backoff
   and cursor/TTL). Do not accept invented PushSubscription endpoints or
   arbitrary callback URLs; preserve the existing PWA HTTPS/VAPID API and
   same-origin restrictions. No publicly exposing a privileged deployment API.
   Evaluate a separate PR in nault-web-push-backend using the Docker test
   deployment, isolated test VAPID credentials and SQLite. No production
   schema migration or service restart until explicitly approved.

## Security and privacy requirements

- The main-process notification module accepts only a narrow typed event with
  validated values, from the trusted local main frame or verified event
  pipeline. No arbitrary renderer-supplied native titles, commands, URLs or
  notification actions. Maintain Electron sandbox, context isolation, CSP,
  nodeIntegration restrictions and existing navigation/IPC controls.
- A click brings the verified local application forward, or opens a fixed
  internal route only after the mandatory wallet authentication gate from
  #206 permits it. A click must never authenticate, unlock the wallet, execute
  a send, select a Ledger device or install an update automatically.
- Treat OS notification history, lock screen and screen sharing as potential
  disclosure channels. Keep amounts, account IDs, balances and other details
  hidden by default. Even if amounts are enabled, suppress sensitive values
  while locked; no address, seed, private key, Ledger PIN, PoW API key or
  authentication credential in a native notification, event stream, log or URL.
- Independent preferences and revocation. No account monitoring before opt-in;
  release-only monitoring must not require a wallet or an address list.
  Replace monitored account mappings atomically on wallet replacement; stop
  on revocation/deletion. Distinguish a locked wallet from a deleted wallet.
- If server-side desktop enrollment becomes necessary, only consented public
  account identifiers may be transmitted for transaction monitoring. Treat
  association with an installation/endpoint as sensitive metadata. Use
  authenticated management capabilities, rate limits, bounded replay and
  deduplication, lifecycle cleanup and no telemetry on private events.
- Existing approved backend retention and privacy policy remain in force:
  reconcile any new tables with the 180-day history and 24-hour notification
  validity rules, preserve only necessary deduplication and active
  subscriptions, update legal documentation before release, and avoid
  introducing additional retention without approval.
- Never treat a notification as proof of ownership or of an unauthorized
  transaction. Delivery is best-effort, not a financial security guarantee.

## Platform acceptance and regression tests (after v2.0.0)

- Windows 10/11: installed signed package where available, notification identity
  and activation, permission and Quiet Hours/Do Not Disturb, foreground,
  minimized, window-closed behavior, explicit Quit, restart.
- Linux: Ubuntu/Debian and supported packages (DEB, RPM, Pacman, AppImage);
  desktop notification service availability, tray support where present,
  GNOME/KDE and session variability; graceful unsupported state.
- Apple Silicon macOS: verify signed and notarized application, notification
  permissions, Notification Center, Focus, window close and Cmd+Q. Electron
  uses the native notification framework and requires code signing on macOS;
  a development build alone is insufficient release validation.
- All platforms: no wallet / release-only, software wallet and Ledger USB/BLE,
  confirmed incoming/outgoing, duplicate replay, restart, offline/reconnect,
  permission denied, amounts hidden and explicit opt-in, language change,
  account replacement and clearing, authentication on notification click,
  no private content before unlock, update notifications only for verified
  desktop builds. No duplicate or false notifications from service worker,
  existing updater or replay.
- Protect existing PWA Web Push for Android, ChromeOS, iOS, Windows, macOS
  and Linux where supported; run backend unit tests and isolated Docker
  integration tests without touching the production Debian-salon service.

## References

- [Current PWA Web Push backend contract](pwa-receivable-web-push-backend.md)
- [PR #92](https://github.com/twister65/Nault/pull/92)
- [PR #206: mandatory wallet access authentication](https://github.com/twister65/Nault/pull/206)
- [Electron native Notification API](https://www.electronjs.org/docs/latest/api/notification)
- [Electron Tray tutorial](https://www.electronjs.org/docs/latest/tutorial/tray)

Implementation, transport selection, opt-in background operation and
production deployment are reserved for later review following v2.0.0.
