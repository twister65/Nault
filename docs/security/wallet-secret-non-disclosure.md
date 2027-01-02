# Wallet recovery and non-disclosure — v2.0.0 (draft)

This security change must merge into master before #202. Do not publish or merge before validation.

## Policy

- Nault must never offer plaintext seed, mnemonic or private-key display, copy, export or QR output. An externally held recovery secret remains accepted in a masked migration input; this is required for Natrium interoperability.
- A new software wallet or external migration stages an authenticated encrypted recovery file before installation. The existing `nault-wallet-qr:v1:` transfer format is shared between the file and QR scanner: AES-256-GCM, Argon2id v3 (see profile below), authenticated wallet kind and account indexes. The outer transfer format is unchanged; v2 PBKDF2-SHA256 and historical storage remain readable. The user must verify the download and retain the password; a browser cannot prove durable filesystem storage.
- Trusted paste events in the five masked external recovery fields insert the text before attempting to overwrite the current system clipboard text with an empty string. Clipboard access uses the existing browser/Electron permission; a failure is reported without exposing recovery data. No clipboard readback, delayed retry or additional native IPC is used. This does not erase clipboard history, synchronized copies or independent selection buffers. Verify the behavior with a dummy secret on each supported platform.
- Existing Nault storage and legacy encrypted backups remain supported. Existing external Nano seed and 24-word Nano mnemonic derivation must remain identical; BIP39 index/passphrase and single-key imports keep their previous meaning. Discovery uses public addresses only, checks the first 20 indices as before, and falls back to index 0 if no used account is detected. Accounts beyond this range require manual account addition.
- Passkeys remain local unlock credentials; portable recovery uses the password. Ledger does not export its device secret.
- Web/desktop software memory is not a hardware vault: passwords and secrets can be transiently present in JavaScript memory and privileged inspection is outside this guarantee.

## Required acceptance before merge

- Full Angular compilation/lint, Vitest, Chromium Playwright and applicable CI; reconcile all old guide text, UI selectors and translations; review every remaining secret sink (including URL/router state, QR parser, clipboard, logs, offline signing/sweep and legacy backup readers). No claim of exhaustive secret-sink review yet.
- Independent known-answer comparisons of restored addresses for native Nano seed and mnemonic (including Natrium), BIP39 with index/passphrase, private and expanded key. Confirm existing wallet indexes, signing, lock/unlock, legacy ciphertext upgrade and no seed disclosure.
- File save and subsequent restore in a fresh profile on Windows, Linux, macOS, Android and iOS PWA; existing QR transfer across platforms, wrong password, modified ciphertext/indexes, cancellation, inaccessible filesystem, and old-wallet preservation for storage/crypto failure and concurrent replacement.
- Verify that the backup format and password guidance are understandable, all 14 translations, download UX and account discovery when offline or RPC fails. Existing wallets and hardware must not be forced into migration.
- Update #202 legal notices where recovery and storage behavior is described; synchronize after this security PR is merged and re-run its checks. No publication or production deployment.

## Argon2id v3 — 1 January 2027

New encrypted software-wallet and transfer secrets use the same AES-256-GCM
primitive, with Argon2id v1.3, 64 MiB total memory, three passes, four lanes and
32-byte output (RFC 9106 §4, second recommended choice). The 16-byte salt and
12-byte IV are newly random and the 16-byte authentication tag is retained.
Version and context are domain-separated; the transfer still authenticates
kind and indexes. The outer QR/file format is unchanged and old v2 embedded
ciphertexts remain readable. The fixed v3 parameters and shape are checked
before expensive work; hostile payloads cannot choose a larger allocation.

The production implementation uses the MIT-licensed `@noble/hashes@2.2.0`
already present transitively via nanocurrency-web, now pinned directly and run
in a one-shot worker. The upstream 2022 independent audit expressly excluded
Argon2; do not describe the Argon2 implementation as independently audited.
The independent test vectors are generated with Node native crypto; no real
wallet secrets or funds are used. Unit tests use the identical full-cost KDF
without the worker because the Angular Vitest in-memory server cannot serve
the separately emitted worker; actual worker execution is covered by Playwright.
Measure latency and memory on low-resource Android/iOS, Electron and offline
PWA before release; no PBKDF2 downgrade on failure.

Authenticated v2 wallets upgrade after successful **manual password** unlock.
The new ciphertext is encrypted and round-trip verified before committing the
locked replacement; errors and cancellation preserve the old record. Historical
CryptoJS still requires a different strong recovery password. Imported v1/v2
backups use the staged installer, not an in-place destructive transition.
A v2 wallet unlocked via a local PRF/passkey/Touch ID retains its existing
ciphertext and credential until the user manually enters its password. This
deliberate exception prevents locking out a user who relies on a device
credential and has forgotten the password. On the first manual unlock, the
migration invalidates the old device binding; the user can re-enroll without
changing the wallet password. Existing Ledger secrets, BIP39 derivation and PoW
vault are not changed; existing local Ledger app credentials remain readable.

Before release, review the regenerated dependency lock and licenses, qualify
the exact Argon2 implementation and actual worker on each platform, validate
legacy import, account preservation, passkey recovery, and audit remaining
secret sinks (including the separate keypair generator / multisig workflow).
