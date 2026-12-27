# Encrypted Nano PoW API-key vault — PR #86

## Scope

Nault optionally integrates **Nano.to** for authenticated `work_generate` requests only.

| Third-party provider | Exact HTTPS PoW endpoint | Authentication |
| --- | --- | --- |
| Nano.to | `https://rpc.nano.to/` | `Authorization: Bearer <key>` |

This integration is compatible with **Nault's MIT-licensed source code**, but
Nano.to is an **independent third-party service**, not part of Nault and not
licensed by Nault's MIT license. The service has its own contractual and privacy
terms. Nault does not claim sponsorship, endorsement or affiliation.

- [Nano.to privacy policy](https://rpc.nano.to/privacy)
- [Nano.to terms of service](https://rpc.nano.to/terms)
- [Nano.to API key management](https://rpc.nano.to/account/api-keys)
- [Nault MIT license](https://github.com/twister65/Nault/blob/master/LICENSE)

Users obtain and manage their own Nano.to API keys outside Nault. Electron on
macOS and Windows does not offer API-key acquisition links, account creation,
credit purchases or checkout. A previously obtained key can still be entered
into the encrypted local vault, **never** into a URL; the two third-party policy
links remain informational. The PWA and Linux desktop retain the external key
management link. The local wallet assistant explains existing-key use only.

Only the **PoW service** may read decrypted credentials, and only after explicit
unlock. The chosen key is sent exclusively in an HTTPS `Authorization: Bearer`
header to `https://rpc.nano.to/` when generating `work_generate`; no wallet RPC
reads, signed `process` request, WebSocket, node-probe, backup QR code,
other provider endpoint or saved AppSettings receive any credential.

Never put an API key in a URL, custom server string, source control, issue, log,
browser console, screenshot or exported Nault configuration.

## Persistence and unlock

- Each origin/profile has its own encrypted localStorage envelope under
  `nault-pow-provider-keys-v2`. No plaintext or password is stored there.
- WebCrypto AES-256-GCM with 96-bit random IV, 128-bit authentication tag and
  authenticated context binds the ciphertext to the PoW key vault.
- PBKDF2-HMAC-SHA256 with 600,000 iterations and 128-bit random salt derives
  the key from a separate passphrase of at least 12 characters.
- Credentials are decrypted **into memory only after explicit unlock** and
  cleared on Lock or application reload. A fresh Android PWA / Electron launch
  **does not auto-unlock**; unauthenticated/default PoW remains available.
- Nano.to may have multiple encrypted named API keys, with a single **active**
  key used for `work_generate`. Creating a key adds it and makes it active.
  The first key requires a new vault passphrase. Later keys can only be added
  when the vault is already unlocked; the existing session-only AES key
  re-encrypts the collection with a fresh IV, without re-entering or changing
  the vault passphrase. Switching the active key also reuses the unlocked
  session key without re-entering the passphrase. The passphrase input is
  disabled while unlocked. Deleting a selected key requires an unlocked vault
  and explicit confirmation, but not a new API key or re-entry of the
  passphrase.
- The version 2 vault stores Nano.to credentials only. Removing an active
  key selects another saved Nano.to key when available.
- Key labels, provider names and the active flag are **public non-secret metadata**
  visible while the vault is locked, and authenticated on unlock through AES-GCM
  associated data; API-key values stay encrypted.
- Removing the last saved key deletes the ciphertext entirely.
- After confirmation, both **Advanced options → Delete wallet data** and
  **Delete all data** erase the PoW API-key vault (v2), labels
  and active-key metadata from localStorage and clear decrypted keys from
  memory. These operations do not require the passphrase to destroy the
  local ciphertext; the confirmation dialog warns that saved API keys are
  deleted as well. Cancel preserves the vault. **Clear PoW work cache**
  intentionally does not delete the credential vault.

## Optional device unlock (PR #89; PWA)

When explicitly enabled after a correct vault-password unlock, a separate
per-origin WebAuthn PRF credential wraps an **encrypted local copy of the
vault password** in `nault-device-unlock-prf-v1-pow`. The original PoW vault
envelope remains PBKDF2/AES-GCM v2 and never stores the plaintext password.
Platform biometric verification or a system PIN may release the PRF output;
a mere successful OS prompt never bypasses decryption. Device unlock still
requires an explicit click after every application restart; cancellation
leaves the conventional password flow intact.

This wrapper is optional, cannot be copied as a recovery backup, and is
removed when the last PoW API key or entire vault is deleted. Unavailable
WebAuthn PRF (notably some Electron/OS combinations) does not unlock keys.
See [device unlock threat model](device-unlock-webauthn-prf.md).

## Three failed vault password attempts

- Users enter a **vault password** (at least 12 characters when creating
  the vault). It is independent of the wallet password and Ledger PIN.
- Three consecutive AES-GCM authentication failures erase **only** the local
  encrypted Nano.to PoW API-key vault, its keys and labels. Wallets, seeds,
  Ledger keys, RPC selection and saved application settings are unaffected.
- The first two errors display the attempts left. Both the startup prompt
  and configuration page share the counter, which survives reloads and contains
  no secret. A successful unlock or vault deletion/creation resets it.
- Malformed envelopes, crypto setup errors and concurrent changes must not
  count as bad passwords. An AES-GCM authentication failure can also indicate
  corrupted/tampered ciphertext: cryptography cannot distinguish this from a
  wrong password. Both count toward three failures.
- API keys may need to be recreated after erasure. Same-origin code with
  storage access can still delete the vault or tamper with the counter.

## Network and trust boundaries

- Only the exact Nano.to HTTPS URL/path match can receive a credential.
  Requests use `POST`, `redirect: error`, `credentials: omit`,
  `referrerPolicy: no-referrer`, and an abort timeout.
- Never place credentials in query strings or URL userinfo. The settings UI
  refuses credential-bearing URLs for the supported providers.
- A provider's `work_generate` reply is validated locally against the
  requested PoW root and difficulty before use.
- After **Later**, the Nano.to vault remains locked: do not attempt an
  anonymous Nano.to `work_generate` or report it as a failed RPC/PoW provider.
- In **Best available** mode, Nano.to is eligible only when its encrypted
  vault has a currently unlocked, active API key. A saved Nano.to wallet RPC
  address alone is never evidence that Nano.to PoW can be used. The displayed
  provider is a candidate until real work has succeeded; a fallback does not
  overwrite the wallet RPC or saved PoW preference.
- Automatic work-only fallback uses **Twister32 RsNano `/pow`** on installed
  Android PWA. On Desktop Electron and ChromeOS PWA it tries Twister32 first,
  then local WebGL only if supported and Twister32 fails. Other public wallet
  RPC entries (including NanoOslo and Rainstorm City) are not automatic PoW
  fallbacks. Authenticated Nano.to is tried first in Best mode only while its
  active key is unlocked, and remains usable when explicitly selected.
- Fallback work is bounded and validated locally. The **wallet's RPC server,
  saved PoW selection and any signed block submission remain unchanged**.
- Authenticated/local RPC settings and private network endpoints stay pinned.
  Never forward private RPC authentication to public PoW services.
- Nano.to authenticated requests from a browser require its CORS policy
  to permit the Authorization header. Successful **production**
  Android/desktop hardware tests are needed before considering the feature
  ready.

## Security limitations

A passphrase-derived local vault protects keys **at rest** from simple
localStorage leakage. It does **not** prevent malware, injected scripts,
compromised same-origin JavaScript, malicious browser extensions, devtools or
a compromised running device from accessing keys while the vault is unlocked.

For secrets that must **never** be accessible to the browser, use a separately
authenticated private server-side proxy with a proper access policy, quota
limits and CSRF protections; merely hiding a key in an Angular build or
unprotected Apache reverse proxy is not protection.

Users should obtain **dedicated, restricted, revocable and usage-limited API
keys** and revoke a key immediately if exposed. Never reuse their wallet seed
or wallet-unlock password as a PoW provider key.
