# Windows PWA WebAuthn PRF — isolated validation (December 2026)

**Status: test proposal; no Windows hardware results recorded. DO NOT MERGE until the acceptance gates below pass.**

This test branch removes only the November Windows browser/PWA exclusion from
`DeviceUnlockService.isSupported()`. The existing HTTPS/localhost, secure context,
platform authenticator, `userVerification: 'required'`, 32-byte PRF result,
AES-256-GCM encrypted password envelope, resource binding, and password recovery
requirements remain unchanged. The production restriction was introduced by
[Nault PR #109](https://github.com/twister65/Nault/pull/109).

## Evidence and scope

- [Chromium issue #446157741](https://issues.chromium.org/issues/446157741)
  is reported fixed; see [Chromium review 7600513](https://chromium-review.googlesource.com/c/chromium/src/+/7600513)
  and the earlier [PRF-on-create implementation](https://chromium.googlesource.com/chromium/src/+/3f6bbd8e2c14beb824eac357eab07600b611a526%5E%21/).
- `kWebAuthnWinPrfOnCreate` is enabled by default in Chromium M147, but relies
  on the native Windows WebAuthn API supporting PRF-on-create (version >= 8).
  This does **not** by itself prove the PWA can successfully create and
  retrieve a matching PRF-derived secret on a particular Windows build.
- [Chromium issue #572750567](https://issues.chromium.org/issues/572750567)
  is reported `Won't Fix (Not Reproducible)`; it is not evidence that all
  Windows/credential-provider combinations pass.
- A platform-authenticator capability result of `true`, successful Hello/PIN
  dialog or a WebAuthn `UV` flag alone is **not** proof of PRF capability.

**Target:** an up-to-date Windows 11 24H2/25H2/26H2 PC, Chrome Stable and
Edge Stable, installed HTTPS PWA. Record exact Windows edition, OS build,
browser version and WebAuthn provider type in the report. Windows 10 must be
tested and assessed **separately**, and should not be declared supported without
its own passing evidence.

## Staging prerequisites

1. Deploy **this branch only** to an HTTPS **test-only origin**, not the
   production Nault domain. A Vercel Preview may be used, but record its exact
   hostname, URL, deployment SHA and deployed branch. Confirm the test build
   actually contains the removal of the Windows gate. **Do not enable a
   production deployment or automatic merge.**
2. Use a disposable software wallet containing only test funds, a dedicated
   PoW Nano.to test API key, and unique test passwords. Back up the test seed
   offline. Do **not** import real wallet seeds, Ledger recovery phrases, real
   Nano.to keys, or production vault data into the staging origin.
3. Ensure Windows Hello is configured and the OS/browser are updated.
   Test one browser/profile at a time; each browser + origin has separate
   WebAuthn credentials and localStorage. Do not copy records between origins.
   Disable third-party credential providers for the initial native Windows
   Hello comparison, then document other providers as separate cases.
4. Save only **redacted** diagnostics. Do not log, print, screenshot or upload
   passwords, seeds, decrypted API keys, PRF input salts, PRF output bytes,
   credential IDs, full localStorage values, or exported wallet/vault data.

## Execute for each combination (Windows build × Chrome/Edge Stable)

| ID | Action | Expected result |
| --- | --- | --- |
| W1 | Start fresh PWA/profile with software wallet and PoW vault both locked | Password unlock remains available; no automatic WebAuthn prompt |
| W2 | Unlock software wallet by password and explicitly enroll device unlock | Windows Hello approval; PRF result is available during create or valid follow-up get, exactly 32 bytes; no plaintext secret persisted |
| W3 | Lock wallet, close all PWA windows, restart PWA, unlock with device | Same credential/PRF reliably unwraps password; correct wallet is unlocked |
| W4 | Repeat W2–W3 for Nano.to PoW vault separately | PoW key can be used after unlock; wallet and PoW credentials are independent |
| W5 | Cancel Hello prompt, provide incorrect verification or remove credential | No unlock; normal password works; cancellation never increments destructive PoW wrong-password counter |
| W6 | Reload, restart browser and PC, use offline/online as appropriate | Valid enrollment survives ordinary restart; device unlock does not silently bypass user verification |
| W7 | Rotate wallet password/recreate vault/change encrypted binding | Old enrollment fails closed; password works; no stale credential bypass |
| W8 | Corrupt/remove only test enrollment and verify password fallback | No secret leakage or irreversible loss of test wallet/vault |
| W9 | Verify Ledger Nano S Plus/X and receive/send workflows separately | Ledger confirmation is never replaced by WebAuthn; WebHID/Bluetooth unaffected |
| W10 | Check Android/ChromeOS PWA regression and Electron Desktop behavior | Previously supported PRF remains available; Electron file:// path remains excluded |

**Important:** in Nault, a PRF output of 32 bytes is used as an AES key.
Do not merely compare two visually printed PRF hex values: success is a
real AES-GCM round-trip via W2→W3 / W4 and correct binding, with no logging
of the PRF result. For diagnosis, record only a boolean success/failure and
the browser/OS metadata. If `prf.results.first` is absent, wrong-sized, or
a different key, enrollment/unlock must reject and the password remains
available.

## Results (fill after real tests)

| Environment | W1–W10 | OS build | Browser full version | Notes / issue link |
| --- | --- | --- | --- | --- |
| Windows 11 + Chrome Stable | NOT TESTED | — | — | — |
| Windows 11 + Edge Stable | NOT TESTED | — | — | — |
| Windows 10 + Chrome Stable | NOT TESTED | — | — | Separate compatibility decision |
| Windows 10 + Edge Stable | NOT TESTED | — | — | Separate compatibility decision |
| Android/ChromeOS regression | NOT TESTED | — | — | — |
| Electron/Ledger regression | NOT TESTED | — | — | — |

## Release decision

- Do not merge this test PR until CI is green and Windows 11 Edge + Chrome
  tests have reproducibly passed for **both** wallet and PoW vault, including
  cancellation, password fallback, persistence and credential invalidation.
- Record exact builds, test evidence without secrets, and any provider-specific
  exceptions. Repeat on Windows 10 separately; keep Windows 10 blocked if
  PRF cannot be validated there.
- A later production PR may replace the blanket Windows gate with a documented
  OS/browser capability policy after review; do not assume Windows 10 and 11
  have equivalent support. A test-branch preview is not a production release.
