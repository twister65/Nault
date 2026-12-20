# Portable encrypted wallet QR (version 1)

## Scope
Software wallets only: seed, private key and expanded key. Ledger recovery secrets never leave Ledger. A source wallet must be unlocked and use the modern encrypted format and password policy. Export is available on Electron and web/PWA, without requiring a source camera. The destination uses Nault's own scanner (Electron and PWA/web when a video input is available), including the file-import panel for an unconfigured wallet. File export remains available.

## Format and threat model
The QR is plain ASCII text starting with `nault-wallet-qr:v1:`, followed by JSON with exactly `kind`, `indexes` and `ciphertext`. No URL, password, plaintext seed, private key, mnemonic, biometric record or address book is included. The secret is freshly encrypted using the existing PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM implementation, with independent random salt and IV. A domain-separated associated-data context authenticates both the wallet kind and ordered account indexes; ordinary wallet ciphertext cannot be substituted for a transfer envelope. Indexes and wallet kind are visible metadata. The receiving wallet is encrypted again with the ordinary v2 context before storage. Old file formats are unchanged.

The destination requires the source password; WebAuthn PRF is not portable across origins/devices and is not included. An offline attacker who captures a QR can try passwords, so keep QR codes private and use long unique passwords. A QR code does not expire cryptographically; closing or locking the application hides it but cannot revoke a copied image. No external URL is opened. QR input is parsed with strict size/type/version/index validation before KDF. Transfer data passes through transient Angular navigation info, not URLs or persistent router state.

## Replacement and failure behavior
An existing destination wallet must be unlocked (if software) and replacement explicitly confirmed. Authenticate the transfer, derive accounts and encrypt the destination backup before committing it to storage. Recheck destination state and cancellation before commit. RPC/WS refresh is best-effort after commit; the local wallet is usable without a successful RPC refresh. On successful import the previous device binding no longer matches. The QR display is cleared on locking, replacement, password change, dismissal and teardown.

QR size is capped at 1800 ASCII characters and 128 account indexes; some combinations may exceed the size cap. Use JSON for large or legacy wallets. Electron camera permission is confined to video-only requests from the trusted bundled main frame. Camera detection does not start capture; the scanner starts after opening it and releases its tracks on cancellation or departure. Microphone and screen sharing remain denied, and the regular encrypted-only wallet import rules apply. Physical camera behavior and scan reliability must be tested before merging.

## Validation checklist
- Round trip software seed and both single-key kinds, including noncontiguous indexes and exact addresses.
- Wrong password, altered ciphertext/indexes/kind, malformed input, unsupported version, raw seed and oversized input.
- Locked source, cancellation, lock/replacement during encryption, overlapping operations; no stale QR display.
- Existing destination: locked, unchecked confirmation, canceled import, successful replacement, persistence failure, reload, old device binding invalid.
- PWA fresh wallet import via file panel; configured wallet via balance camera; encrypted transfer in both directions between Electron and PWA; camera present/absent/denied, cancellation and track release on both; QR readability at multiple screen sizes.
- Legacy file and URL import regression; verify no secrets in URLs/logs or requests.
- Verify language labels, CI and physical devices; no production-wallet secrets for tests.
