# Windows PWA WebAuthn PRF — isolated validation (December 2026)

**Decision (14 December 2026): keep Windows browser/PWA device unlock disabled. Retain the enrollment self-check for supported platforms; smartphone wallet biometric enrollment and unlock succeeded in maintainer testing.**

The isolated test originally removed the November Windows browser/PWA
exclusion from `DeviceUnlockService.isSupported()`. The test failed on
Windows and this PR restores the original restriction introduced by
[Nault PR #109](https://github.com/twister65/Nault/pull/109). The existing
HTTPS/localhost, secure context, platform authenticator,
`userVerification: 'required'`, 32-byte PRF result, AES-256-GCM envelope,
resource binding and password fallback remain unchanged. Supported platforms
now require a fresh assertion and successful AES-GCM decryption before
persisting enrollment.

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

## Historical staging prerequisites (for any future Windows-only experiment)

The current PR no longer removes the Windows gate. The following protocol
applies only to a separately authorized future isolated experiment.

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
| W2 | Unlock software wallet by password and explicitly enroll device unlock | Windows Hello create() then a fresh get() proof; a 32-byte PRF reproduces the AES-GCM key and decrypts the trial envelope **before** local enrollment is saved; expect another verification prompt |
| W3 | Lock wallet, close all PWA windows, restart PWA, unlock with device | Same credential/PRF reliably unwraps password; correct wallet is unlocked |
| W4 | Repeat W2–W3 for Nano.to PoW vault separately | PoW key can be used after unlock; wallet and PoW credentials are independent |
| W5 | Cancel Hello at either enrollment or unlock, provide incorrect verification or remove credential | Enrollment/unlock fails closed; any previously stored enrollment is unchanged; password still works; cancellation never increments destructive PoW wrong-password counter |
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

## Windows Hello findings (13 December 2026, before enrollment self-check)

- On the same staging origin `https://nault-tablet-css-test.vercel.app`,
  Windows Hello **created** a Nault credential but **failed to use** it when
  unlocking. This was not an origin/RP-ID mismatch.
- Windows 11 Pro 26H2 build **26300.10253**, Chrome Stable
  **159.0.8154.59**: Windows Security showed a passkey connection error.
  Event log `Microsoft-Windows-WebAuthN/Operational`, event **1025**, recorded
  **0x8009000B** (`NTE_BAD_KEY_STATE`) repeatedly.
- Edge Stable exhibited the same symptom; exact Edge build was not recorded.
- HTTP HAR and JavaScript console exports did not contain a useful WebAuthn
  error; the OS WebAuthn operation is not an ordinary HTTP request.
- These results reproduce the symptom class of Chromium
  [#572750567](https://issues.chromium.org/issues/572750567), but do not prove
  the root cause or the same underlying bug.
- The post-create validation change does **not** repair Windows Hello; it
  prevents Nault from claiming a usable device enrollment if get() fails.

### New enrollment behavior

- When create() yields PRF, use its 32-byte value to encrypt the existing
  password, then require a fresh get() assertion to decrypt that same trial
  AES-GCM envelope. An assertion with absent/wrong PRF or a mismatched key
  fails without saving an enrollment record.
- When create() does not yield PRF, obtain the initial key with get() and
  perform a **second** independent get() for verification. One or two follow-up
  Windows Hello / biometrics prompts may therefore occur after creation.
- An existing Nault enrollment record is **not overwritten on failure**.
  Existing wallet/vault password and ciphertext remain unchanged.
- Windows can retain a newly created **unused** passkey even if Nault rejects
  enrollment. Nault does not silently delete Windows passkeys; avoid repeated
  registration attempts or resetting Windows Hello during diagnosis.
- This is not a PRF equivalent to normal Windows Hello passkey sign-in:
  unrelated services such as Vercel working with passkeys do not alone prove
  successful PRF-derived decryption.

## Follow-up results (14 December 2026)

- The staging alias `https://nault-tablet-css-test.vercel.app` was verified
  to point to commit `99e34266e7d9954626b742a38b5b993e28deb584` containing
  the new enrollment self-check.
- After disabling the earlier local device-unlock association, the maintainer
  attempted fresh enrollment under Windows. The Windows passkey dialog
  reappeared after PIN entry; cancellation led to Nault's device-unlock
  failure notification. The activation button remained available and the
  wallet stayed unlocked. No successful enrollment was reported.
- The cause of the repeated OS prompt is not established. Nault has no
  retry loop in enrollment: it invokes create(), followed by one or two
  get() assertions. A failed operation may leave an unused OS passkey.
- The maintainer subsequently reported successful creation of a biometric
  passkey and successful device unlock on a smartphone with the modified
  enrollment flow, with two fingerprint confirmations during activation.
  The maintainer also reported two PIN prompts during ChromeOS activation,
  consistent with the fresh assertion check. Exact OS/browser versions,
  ChromeOS subsequent unlock, PoW vault and restart/cancellation permutations
  were not separately confirmed. The UI now explains that multiple biometric
  or PIN confirmations may be needed during enrollment.
- The separate Web Push revocation issue seen during attempted wallet
  deletion does not diagnose PRF compatibility and was not changed here.

## Results

| Environment | Before self-check | After self-check | OS build / browser | Notes |
| --- | --- | --- | --- | --- |
| Windows 11 + Chrome Stable | FAIL get() | FAIL fresh enrollment (repeated dialog, then cancellation) | 26300.10253 / Chrome 159.0.8154.59 (13 Dec) | 14 Dec test browser/build not independently re-recorded |
| Windows 11 + Edge Stable | FAIL get() | NOT TESTED | 26300.10253 / Edge version not recorded | Same Windows Hello symptom |
| Windows 10 + Chrome Stable | NOT TESTED | NOT TESTED | — | Separate compatibility decision |
| Windows 10 + Edge Stable | NOT TESTED | NOT TESTED | — | Separate compatibility decision |
| Smartphone wallet biometric unlock | Previously supported | PASS (maintainer report) | Not recorded | Fresh enrollment with two fingerprint prompts and device unlock |
| ChromeOS wallet enrollment | Previously supported | Activation tested (maintainer report) | Not recorded | Two PIN prompts; subsequent unlock not separately confirmed |
| Electron/Ledger regression | NOT TESTED | NOT TESTED | — | — |

## Release decision

- Restore the existing Windows web runtime restriction for wallet and PoW
  enrollment and assertions, including already-enrolled profiles. Keep
  previous encrypted records and normal password fallback intact.
- Retain the enrollment self-check and its automated regressions for supported
  platforms. The smartphone wallet flow passed maintainer testing; this does
  not establish a pass for all PoW, ChromeOS or hardware permutations.
- Before v1.20.0, require successful CI and confirm the restored gate in a
  Windows browser/PWA. Additional supported-platform regression checks are
  recommended. No Windows support claim and no Electron native biometric
  support claim are made.
- Future Windows re-enablement requires a separate isolated test with
  successful PRF enrollment and unlock for wallet and PoW, on each supported
  OS/browser combination, with the original protocol above. Never weaken the
  PRF check or replace it with a successful PIN/biometric prompt alone.
