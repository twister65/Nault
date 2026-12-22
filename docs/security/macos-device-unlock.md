# Experimental Apple device unlock

Use the packaged macOS ARM64 build on a Mac with enrolled biometrics and a
Secure Enclave. In Manage Wallet, enable device unlock with the wallet password.
Lock the wallet and select device unlock. On a Mac with Touch ID, use the
enrolled finger. The system chooses the available biometric method. A camera
alone does not provide Face ID. Keep the password and recovery backup.

The existing [PWA flow](device-unlock-webauthn-prf.md) uses WebAuthn PRF.
The local Electron file origin uses a bundled Swift helper instead. Each
enrollment creates a Secure Enclave P-256 key restricted to the current
biometric set and a separate ephemeral peer. Only the peer public point
and the device-bound encrypted key representation form the stored handle.
Enrollment checks that a protected key agreement reproduces the AES-GCM
wrapping key before saving. HKDF uses a random salt and a versioned label.
The renderer receives the derived wrapping key and handles password plaintext,
as in the web flow. A compromised renderer during unlock remains a risk.

Removing the local record does not revoke copies in backups. Changing enrolled
fingerprints can invalidate the handle. Use the original password to re-enroll.
Wallet and PoW vault use separate records. Ledger wallets remain excluded.

## Hardware checks before release

1. Use a disposable wallet. Cancel enrollment, then enable and lock it.
2. Cancel unlock and verify the wallet stays locked. Test password fallback.
3. Unlock with Touch ID after restart and again after installing a second ad hoc build.
4. Check password change, wallet replacement, disabling and independent PoW unlock.
5. Check behavior with unavailable biometrics and after biometric set changes on a test Mac.
6. Verify that wallet export still requires the password. Repeat PWA regression tests.
