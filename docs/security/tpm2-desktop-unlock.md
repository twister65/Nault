# TPM 2.0 desktop device unlock — experimental development

**Status: draft, diagnostic only.** The current code does not create, use or enable a
TPM unlock credential. Do not describe this as an implemented passkey feature or
merge a production enablement until the native backends and hardware tests pass.

This work is stacked on the mandatory app-access PR #206, to retain separate
software wallet, Ledger app-access and PoW vault credentials. It does not change
PWA/WebAuthn PRF, the Windows web restriction, or the macOS Secure Enclave backend.

## Read-only lab inventory (Windows and Linux)

From the repository root with Node 24, as the normal desktop user:

```sh
node scripts/probe-tpm2.cjs
node --test scripts/test-tpm2-probe.test.cjs
```

On Windows the probe reads the reported specification version, enabled and
activated fields of the standard Win32_Tpm CIM provider. On Linux it reads the
kernel TPM class, verifies the reported major version and checks whether the
user can access the kernel TPM resource manager character device. It does not
open the raw device, send a TPM command, create an object, request elevation,
modify access rules or change TPM ownership. A provider access error is unknown,
not proof of absent hardware. On a VM this can be a vTPM. The script does not
report serial numbers, manufacturer data or identifiers. Share only its JSON result.

- `candidate`: inventory checks passed; protected key operations and actual
  user verification have NOT been established.
- `unavailable`: no usable candidate was reported by the inventory checks.
- `unknown`: a provider or version could not be established.

Always report `unlockImplemented: false` and `hardwareBindingVerified: false`
until real native implementations and validation are available. No production
renderer or preload path consumes this result. A TPM presence probe is not an
authentication decision.

## Target security design

Retain the existing authenticated AES-256-GCM password envelopes and password
fallback, with independent bindings for wallet, Ledger app access and PoW.
The hardware provider must reproduce a 32-byte wrapping key only after
user-authorized cryptographic key use. Never use a successful authentication
boolean to release a key stored in ordinary application files, a software
keychain or Electron safeStorage. Never derive the wrapping key from a public
key, signature exposed at enrollment, hardware serial number, PIN alone or
other public/guessable data. Do not extract Ledger secrets or ask for its PIN.

### Windows (10/11, native)

Investigate the Microsoft Platform Crypto Provider (CNG/NCrypt) for a
non-exportable hardware-backed key and mandatory, per-operation authorization.
Investigate Windows Hello's native WebAuthn API as a separate candidate only if
its actual credential produces a supported PRF and the hardware-backed binding
can be established. Do not assume Windows Hello availability, a TPM presence
flag, a CNG provider name or a successful user-consent dialog proves that
the same cryptographic key is protected. A TPM-backed private key operation
must be gated by the user verification policy itself; silent use must fail.
Prove hardware backing and the absence of export/software fallback with
the actual implementation. If the combination is not available, keep password
unlock, rather than silently switching providers.

### Linux (desktop)

Use TPM2-TSS ESAPI through the kernel resource manager, ideally via a packaged
native helper with a bounded pipe protocol. An object bound to the TPM with
fixedTPM, fixedParent and a TPM-enforced authorization policy can be evaluated
for a keyed HMAC/SHA-256 PRF; the result would be used to derive a
purpose-separated wrapping key. Use fresh TPM authorization sessions and
a dictionary-attack-protected authorization policy. Never use an empty
authorization value, a PIN cached in the renderer, an environment variable
or command-line argument for secrets. Do not require root, TPM ownership
changes, clearing PCRs, clearing lockout or loosening /dev permissions.
A desktop PAM/fprintd success alone does not enforce authorization on a
TPM object. The choice of an explicitly enrolled local TPM PIN versus a
cryptographically bound platform authenticator is a product/security decision;
do not claim biometric support without a verified binding.

### Common provider contract and implementation sequence

1. Build the native platform helper(s) and prove the user-authorized
   operation using disposable test credentials (no wallet imports).
2. On enrollment, create a device-bound non-exportable key, with a unique
   random handle per purpose. Prove a second authorized cryptographic
   operation reproduces the same wrapping key and can decrypt the trial
   ciphertext before saving the record. Cancellation preserves existing
   enrollment. Store only opaque protected handles and encrypted envelopes;
   use a versioned backend identifier to prevent cross-provider substitution.
3. On unlock, use a fresh one-operation authorization context and a
   salt/domain-bound PRF or equivalent reviewed key derivation. Validate
   handle identity, record revision and encrypted resource binding before
   committing unlock. No automatic retry after denial, timeout or cancel.
4. Integrate with the existing trusted local main-frame IPC boundary and
   bounded helper stdin/stdout protocol. Keep stdout/stderr redacted, no
   secret command-line or environment data, no network calls. Return no
   reusable authorization flag. Ensure native helper provenance and packaging
   on each distribution; no download or execution of a user-writable helper.
5. The passkey UI stays hidden unless the backend is actually supported.
   Preserve password fallback, software-wallet legacy migration, the local
   Ledger password, transaction approval, and macOS/PWA behavior.
   Remove stale envelopes on password rotation/replacement; define
   cleanup of platform keys without deleting unrelated TPM objects.

## Required validation before turning on unlock

- Ubuntu/Debian and other supported Linux desktop packages; Windows 10 and 11,
  on physical TPM 2.0 devices and a disposable virtual TPM sandbox.
  Test absence, disabled hardware, denied user access, and TPM 1.2.
- Demonstrate a protected operation fails with no authentication, wrong
  authentication, cancellation, timeout, another account and another TPM.
  Demonstrate the provider cannot export private key material and that
  copying the encrypted record does not permit unlock on another device.
- Check anti-hammering behavior without altering system-wide lockout policy.
  Never repeatedly exhaust attempts on a production machine or clear its TPM.
- Successful enrollment and unlock with fresh authorization after cold start,
  after locking from the menu, after restarting and after app update.
  Wrong password, canceled authorization and a late result after dialog
  closure must leave the application locked.
- Software and Ledger profiles with harmless balances only; PoW vault
  credentials separate. Verify Ledger device approval for transactions
  remains unchanged and that Ledger PIN is never requested by Nault.
- OS PIN change, biometric enrollment change, device replacement, OS update,
  TPM reset simulated only on disposable vTPM, revocation and password
  recovery. Verify all failed/missing hardware states fail closed.
- Do not use the TPM path for production wallets or claim support on the
  home page until the full security and hardware validation passes.

## References

- [Microsoft CNG key storage providers](https://learn.microsoft.com/en-us/windows/win32/seccertenroll/cng-key-storage-providers)
- [Windows native WebAuthn API](https://learn.microsoft.com/en-us/windows/win32/webauthn/-webauthn-portal)
- [Win32_Tpm CIM class](https://learn.microsoft.com/en-us/windows/win32/secprov/win32-tpm)
- [TPM2-TSS](https://github.com/tpm2-software/tpm2-tss)
- [TPM2 HMAC command reference](https://tpm2-tools.readthedocs.io/en/latest/man/tpm2_hmac.1/)
- [Existing macOS helper](macos-device-unlock.md)
- [Existing WebAuthn PRF backend](device-unlock-webauthn-prf.md)
