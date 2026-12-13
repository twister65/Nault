# New software wallet creation — offline RPC regression

Status: **code change proposed, browser verification pending**.

## Reported symptom

On 13 December 2026, the Nault Vercel Preview for [PR #144](https://github.com/twister65/Nault/pull/144)
(`https://nault-tablet-css-test-git-test-windows-web-ed4a69-olaverre-1312.vercel.app/`)
failed during creation of a new software wallet. After selecting a password,
generating a test mnemonic, accepting the backup confirmation and clicking
**Create Wallet**, Nault displayed:

> Could not encrypt and securely save this wallet. The previous stored backup was not replaced.

The same symptom was reported from Windows Chrome and reproduced by an
authenticated TinyFish test-browser session (the latter's operating system
could not be confirmed as Windows). The generated test account appeared in
memory, but the wizard did not complete successfully. The English error toast
was observed directly in the web UI; TinyFish did not extract the underlying
JavaScript exception.

TinyFish reproduction (no real funds or seeds):
https://agent.tinyfish.ai/runs/5dfd0094-6e0d-498f-a734-9e0e009f00a9

## Root-cause analysis and fix

The previous `WalletService.createNewWallet()` awaited
`addWalletAccount()` with its default `reloadBalances=true`.
`reloadBalances()` propagates failed `accounts_balances` and
`accounts_frontiers` RPC requests. Because this occurs *before*
`ConfigureWalletComponent.confirmNewSeed()` calls
`setSoftwareWalletPassword()`, a failed/unavailable RPC aborts the
wizard before encryption and persistence. The UI catches the failure with
the generic "Could not encrypt" toast, which is misleading.

The observed failure mode is **consistent** with this control-flow bug.
No original browser stack trace was available to prove that RPC was the
specific exception on the user's machine.

The fix:
1. Derive and register account #0 locally with
   `addWalletAccount(null, false)` while creating the new wallet.
2. Keep the existing PBKDF2-SHA256 (600,000 iterations), AES-256-GCM,
   ciphertext-only storage and password validation unchanged.
3. Persist once through `setSoftwareWalletPassword()`, which only replaces
   stored ciphertext if encryption/storage succeeds and otherwise rolls
   back its in-memory encrypted state.
4. Trigger the RPC balance refresh **after** the encrypted backup has been
   saved, without awaiting it; report a separate network warning on failure.
5. Prevent duplicate Create Wallet clicks while encryption is pending.
6. Avoid a redundant `saveWalletExport()` call in the success handler.
7. Record only the failed stage name (`local-account` or
   `encrypt-and-save`) in a console warning; never log a seed, password,
   ciphertext, error stack or RPC credentials.

## Acceptance and regression checks

- [ ] Unit tests: account #0 derived without a balance RPC.
- [ ] Unit tests: authenticated encrypted backup is persisted and can
      be decrypted even with a rejected RPC promise.
- [ ] Unit tests: a storage write failure preserves a prior backup.
- [ ] Component tests: encrypted persistence precedes the asynchronous RPC
      refresh and a failed refresh does not change the wizard's success state.
- [ ] Component tests: one encrypted write; repeated clicks are ignored.
- [ ] Angular / Vitest / ESLint / CodeQL workflows pass.
- [ ] Deploy **this fix branch** to a dedicated HTTPS Preview and create an
      entirely new disposable wallet. With the selected RPC unavailable or
      returning an error, the wallet should still reach the final panel;
      after reloading the same origin it should prompt for password and
      decrypt the correct test wallet.
- [ ] Repeat online and check balances refresh normally.
- [ ] Confirm backup failure retains the old encrypted wallet without
      writing plaintext or reporting a false success.
- [ ] Verify normal software-wallet import, Ledger setup, Nano RPC and
      WebAuthn PRF behavior are unchanged.

The fix is intentionally **independent** of Windows WebAuthn/PRF testing
in PR #144: it makes new-wallet creation resilient to RPC failures on any
operating system. Do not merge this PR into PR #144 by accident; once
verified, sync PR #144 with the final base branch.

Do not use real funds or recovery phrases in staging.
