# Mandatory authentication before accessing a configured wallet (design draft)

## Status and scope

Maintainer approved the direction on 29 December 2026. This is a design/implementation
plan, not an implemented security feature, not a release approval. Implement and
review separately from #202 (legal notices) and #205 (appearance). Rebase/synchronize
with master before code acceptance. Applies to Electron and the PWA, including the
home page, both software and hardware (Ledger) wallets.

## Current behavior inspected at master 8fc6384

- `src/app/services/wallet.service.ts`: `lockWallet()` clears software-wallet
  password/key references and keeps authenticated ciphertext; it requires software
  key material. `unlockWallet()` explicitly excludes Ledger.
- `generateWalletExport()` stores the configured account IDs, indexes and
  selection alongside software ciphertext, or Ledger metadata without a seed,
  under `nanovault-wallet`. These account metadata are not currently encrypted
  merely because a software wallet is locked.
- `src/app/app-routing.module.ts`: existing configured-wallet guard on send and
  receive is not an authenticated-session guard for all private routes.
- `src/app/app.component.ts`: existing inactivity checks depend on a software
  password. Startup, deep links, Electron IPC and wallet restoration must be
  considered together.
- `src/app/services/receivable-push.service.ts`: sync can disable wallet alerts
  if no configured wallet/accounts are visible. A *locked* wallet must never
  accidentally be interpreted as a removed wallet.
- Existing device unlock is optional: web WebAuthn PRF, packaged macOS ARM64
  Secure Enclave helper. Windows web PRF is currently disabled; password fallback
  is required. Ledger is excluded from current password wrapping. See
  [device unlock](device-unlock-webauthn-prf.md),
  [macOS device unlock](macos-device-unlock.md) and
  [software wallet encryption](S01-software-wallet-encryption.md).

## Proposed policy (to be implemented and approved)

A configured wallet must start locked after every cold start/reload, including
the home page and navigation. Show a neutral accessible authentication screen
without balances, account identities, history, wallet settings, QR codes or
private notification previews. No-wallet first-run onboarding, documentation
and help remain available without authentication, but never expose a configured
wallet's data. Do not retain an unlocked flag in persistent storage.

| Wallet type | App access | Transaction authorization |
| --- | --- | --- |
| Software (seed, privateKey, expandedKey) | Existing verified wallet password; optional enrolled device unlock with cryptographic password unwrap on supported devices | Existing key/signing and confirmation rules |
| Ledger Nano S Plus / Nano X | A separate local app-access credential, set up explicitly; device-backed access only if a reviewed implementation and supported platform are available | Existing verified Ledger identity and physical device approval; never bypass device confirmation |

The Ledger PIN is entered only on the hardware, never in Nault. Connecting a
Ledger, WebHID or BLE permission, obtaining a public account or receiving a
successful device prompt alone must not grant app access. Do not request
arbitrary transaction signatures for login. Ledger offline/read-only browsing
after local authentication should remain available. No seed or PIN is requested
from hardware wallets.

A separate local app-access credential for Ledger is a design proposal requiring
maintainer acceptance and security review. Prefer authenticated encryption of
the local private metadata with a reviewed versioned password-derived envelope
over a UI-only PIN or local boolean. Do not reuse the PoW vault password,
extract hardware keys, or change existing wallet/export formats casually.

## Phased implementation

1. **Threat model/storage inventory:** wallets, address book, preferences,
   cached accounts/balances, activity/events, routes and backup/import paths.
   Distinguish at-rest protection, rendering privacy, actual spending
   authorization and background metadata processing. A compromised device or
   origin is not protected by a UI lock. Public blockchain records are public.
2. **App access state machine:** unknown/loading, unconfigured, enrollment
   required, locked, unlocking and unlocked. Fail closed; render no private
   content before assessment completes. One in-memory session with revision
   token invalidates late asynchronous unlock/refresh results on cancel, lock,
   wallet switch or logout. Do not persist unlock state or plaintext passwords.
3. **Credential and migration:** reuse verified software-password/device unlock
   and existing legacy migration; no re-encryption of existing software secrets
   solely for UI lock. For configured Ledger profiles provide a forced first-run
   enrollment screen without private content. Require documented recovery and
   explicit backup confirmation before modifying stored data. Use atomic,
   validated storage writes, preserve old exports, do not erase or overwrite on
   failure, and provide compatible recovery paths. If local access credential is
   lost, recover via verified wallet backup or reconnect/re-import under an
   explicitly documented flow; do not silently bypass authentication. Review
   rollback and legacy access risks. Never weaken or disable the existing
   software-password recovery or PoW vault.
4. **UI, home page and routes:** central shell gating (not just CSS), route
   guards including startup URLs, direct links, deep links, notification clicks,
   QR/merchant mode, IPC and browser history. No private UI or sensitive network
   action may initialize early. Gate sensitive service methods as well; defer
   intended navigation until verified unlock and revalidate the destination.
   Keep external PWA identity, Electron app identifiers and storage origin.
   Once verified, replace the planned welcome-page wording in all 14 locales
   with truthful implemented behavior. Until then do not advertise mandatory
   authentication as live.
5. **Session lifetime:** explicit lock; configurable inactivity (proposed
   initial 5 minutes, confirm with maintainer), relock on cold start and
   system suspend/session lock when reliably surfaced. Define PWA background
   grace policy; use elapsed timestamps rather than trusting throttled timers.
   No forced interruption of an in-progress Ledger confirmation; prevent
   new operations and safely resolve/cancel current work. Re-authenticate
   for sensitive exports/password changes with existing stronger checks.
6. **Background Web Push:** retain previously authorized subscription binding
   and server-side monitoring without unlocking the wallet. Do not interpret
   the locked state as opt-out, account deletion or wallet removal. Separate
   managed background state from private UI, avoid broadening retention or
   duplicating secrets, and defer mutations requiring inaccessible account
   data until unlock; explicit opt-out/deletion must still work. Existing
   user-selected OS notification visibility remains distinct from app lock.
   Do not trigger automatic software signing while locked.
7. **Migration/validation:** implement in small, reviewable commits and run
   full CI. Use disposable wallets on test origins, never production funds.

## Required acceptance tests (all pending)

- No-wallet onboarding and all configured software wallet types, legacy/v2,
  existing encrypted export/restore, incorrect password and cancellation.
- Ledger Nano S Plus/HID and Nano X USB/BLE, app credential setup and recovery,
  disconnected/reconnected/wrong hardware, PIN never enters application.
- Cold start, normal upgrade, refresh, multiple tabs/windows, direct URLs,
  deep links, notification clicks, merchant/QR, back navigation, offline,
  sleep/resume, idle timeout, failed/cancelled/late device authentication,
  wallet change and removal. No private content flash or pre-unlock signing.
- Device unlock on supported Android/ChromeOS/macOS, unsupported cases and
  Windows web password fallback; platform-specific Electron testing.
- At-rest inspection and plaintext checks: no password, key or new private
  metadata in logs, backups, IPC, browser storage or telemetry; review
  residual data and previously made copies. Verify re-import/recovery and
  rollback from prior release using dummy wallets.
- Web Push: existing test/production-equivalent subscriptions survive lock
  and unlock; incoming/outgoing/release alerts, opt-out and no duplicate
  delivery; no new backend retention requirements.
- Unit, integration and E2E tests, full CI, real device acceptance on Linux,
  Windows, macOS, Android, ChromeOS and iOS/iPadOS as applicable. Security
  review before merge. No production deployment until explicitly approved.

Non-goal: claim that a local screen lock stops malware, browser developer
tools, compromised renderers, or reveals no public blockchain data. The
proposal is not a guarantee of absolute security.


## 31 December 2026 — maintainer decisions and implementation checkpoint

- Merge #206 before #202; do not merge until the security acceptance matrix is complete.
- The user chose a dedicated local Nault password for Ledger profiles, with an
  optional passkey (Touch ID on supported macOS ARM64 Electron, WebAuthn PRF on
  supported PWA environments). The Ledger PIN stays on the hardware.
- This draft implements a cold-start gate before the shell/router outlet is
  created. Software wallet password verification reuses the existing encrypted
  wallet; Ledger profiles must enroll a local password on first opening and
  authenticate before their accounts are restored. An enrolled passkey is
  attempted once automatically; cancellation or unsupported platforms fall
  back to password entry, not an unlocked session.
- The Ledger password authenticates a dedicated AES-256-GCM envelope with
  PBKDF2-SHA256 (600,000 iterations) and an independent authenticated context.
  The random token inside is not a wallet seed. Passkey wrapping uses a
  separate purpose and is bound to the exact envelope. No Ledger transaction
  signature or hardware PIN is requested for application login.
- The local Ledger credential is an application UI access control, NOT
  encryption of public account metadata at rest. Existing wallet exports,
  address book and preferences remain in their current formats. A local
  attacker able to change origin storage can bypass this UI protection.
- Existing Ledger wallets require enrollment on next startup; no password
  reset/bypass is exposed while locked. Before production, finish and validate
  a documented loss/recovery workflow (using a verified Ledger backup and
  reconnect/re-import, without entering its seed into Nault). Clearing local
  application data is destructive to local preferences and subscriptions and
  is not an ordinary password reset.
- Remaining before merge: encrypted metadata policy, session relock/lifecycle,
  full route/deep link and service audit, Web Push and PoW continuity, E2E
  migration tests, real hardware and PWA testing, translation review.
