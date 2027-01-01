# Wallet recovery and non-disclosure — v2.0.0 (draft)

This security change must merge into master before #202. Do not publish or merge before validation.

## Policy

- Nault must never offer plaintext seed, mnemonic or private-key display, copy, export or QR output. An externally held recovery secret remains accepted in a masked migration input; this is required for Natrium interoperability.
- A new software wallet or external migration stages an authenticated encrypted recovery file before installation. The existing `nault-wallet-qr:v1:` transfer format is shared between the file and QR scanner: AES-256-GCM, salted PBKDF2-SHA256 (600,000 iterations), authenticated wallet kind and account indexes. No new crypto dependency or change to the existing storage format. The user must verify the download and retain the password; a browser cannot prove durable filesystem storage.
- Existing Nault storage and legacy encrypted backups remain supported. Existing external Nano seed and 24-word Nano mnemonic derivation must remain identical; BIP39 index/passphrase and single-key imports keep their previous meaning. Discovery uses public addresses only, checks the first 20 indices as before, and falls back to index 0 if no used account is detected. Accounts beyond this range require manual account addition.
- Passkeys remain local unlock credentials; portable recovery uses the password. Ledger does not export its device secret.
- Web/desktop software memory is not a hardware vault: passwords and secrets can be transiently present in JavaScript memory and privileged inspection is outside this guarantee.

## Required acceptance before merge

- Full Angular compilation/lint, Vitest, Chromium Playwright and applicable CI; reconcile all old guide text, UI selectors and translations; review every remaining secret sink (including URL/router state, QR parser, clipboard, logs, offline signing/sweep and legacy backup readers). No claim of exhaustive secret-sink review yet.
- Independent known-answer comparisons of restored addresses for native Nano seed and mnemonic (including Natrium), BIP39 with index/passphrase, private and expanded key. Confirm existing wallet indexes, signing, lock/unlock, legacy ciphertext upgrade and no seed disclosure.
- File save and subsequent restore in a fresh profile on Windows, Linux, macOS, Android and iOS PWA; existing QR transfer across platforms, wrong password, modified ciphertext/indexes, cancellation, inaccessible filesystem, and old-wallet preservation for storage/crypto failure and concurrent replacement.
- Verify that the backup format and password guidance are understandable, all 14 translations, download UX and account discovery when offline or RPC fails. Existing wallets and hardware must not be forced into migration.
- Update #202 legal notices where recovery and storage behavior is described; synchronize after this security PR is merged and re-run its checks. No publication or production deployment.
