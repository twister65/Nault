# Preview RPC node selection and unopened-account responses

Status: **proposed; browser validation and CI pending**.

## Reported symptom

After the new-wallet creation fix in PR #146, Nault's Preview
`nault-tablet-css-test-git-fix-wallet-creat-6b36a8-olaverre-1312.vercel.app`
created a wallet, but its balance was not displayed. Changing the selected
Nano RPC node did not stop calls to the default Twister32 endpoint.

The user's browser console captured:
- Default `wss://twister32.changeip.net/ws` failed.
- Automatic RPC health fallback selected Rainstorm City, and its WebSocket
  connected successfully.
- Later wallet reads still queried `https://twister32.changeip.net/proxy`,
  which returned CORS preflight errors and 504 Gateway Timeout responses.
- `accounts_frontiers` was marked `invalid-response` even with the
  user-selected `nano-to` RPC server.

CORS on the Twister32 domain may also require an explicit allowlist entry
for each Vercel Preview hostname. This PR **does not** change Apache or
broaden server CORS to wildcard origins; an explicitly chosen other node
must not depend on Twister32.

## Root causes in Nault

1. Even when the user explicitly saved one public RPC, `ApiService.request()`
   built a fallback list including **all public nodes**, including Twister32.
   A failed action on Nano.to could therefore contact Twister32 in the same
   transaction, despite the visible manual selection.
2. On Nano node V25+, an unopened account can return:
   `{ "errors": { "nano_...": "Account not found" } }`.
   If no accounts have a frontier, the `frontiers` object is **omitted**.
   `ApiService.normalizeWalletRead()` previously rejected that as malformed
   and could leave a brand-new zero-balance wallet uninitialized.
   Official reference: https://docs.nano.org/commands/rpc-protocol/#accounts_frontiers

## Patch

- `serverPinned` is set only when saving an explicit node in Settings.
  The selected endpoint is persisted and remains pinned for wallet RPC
  and health checks, so unrelated fallback endpoints are not contacted.
  `The best` clears the pin and retains automatic failover.
- On successful The best failover, keep the `random` mode and the chosen
  healthy endpoint across app reloads until the background ranking runs.
- Accept `Account not found` **only** for accounts actually requested in
  `accounts_balances` or `accounts_frontiers`, with complete response
  coverage. Normalized empty maps express that there is no opened ledger
  entry; the wallet keeps its existing known balance, rather than inventing
  zero for missing or arbitrary RPC errors.
- Reject bad account syntax, auth errors, unsupported actions, invalid JSON
  maps, and incomplete account coverage. Never use a successful metadata
  probe as proof that required wallet RPC calls are compatible.
- No changes to private-key signing, WebAuthn, PoW, Ledger or encrypted wallet
  storage. This change is separate from PR #144.


## Browser verification on stacked Preview

TinyFish tested an isolated deployment of this branch at code commit
`084b7a1` (subsequent commits only amended tests):
https://agent.tinyfish.ai/runs/a436dd27-1de2-4f1b-b902-36ad2d9aef95

- The agent selected and **saved** Rainstorm City. The dropdown remained
  Rainstorm City after in-app navigation.
- A brand-new disposable software wallet was created successfully. Its first
  account **displayed 0 Ӿ / $0.00**, not a blank/loading balance.
- No red CORS/504/RPC error toasts appeared during this test.
- The wallet/account persisted after page reload; it was locked as expected.
- Re-entering the test password was **inconclusive** because TinyFish could
  not interact with the dynamic unlock dialog after reload.
- The saved node selection after full reload and the absence of all
  Twister32 network requests were **not independently verified**: the
  browser tool could not inspect DevTools/Network. Confirm in Windows Chrome.
- This is a Playwright-style browser automation and does not prove execution
  on Windows Chrome. No real wallet secrets or funds were used.

The latest commit `d2812a2` passed GitHub Merge Gate, lint, CodeQL,
Electron and Docker checks; an additional Windows Chrome/network trace
remains necessary before merging.

## Acceptance checks

- [ ] CI: Angular/Vitest, lint, CodeQL/Merge Gate all green.
- [ ] Open the **stacked PR Preview** (includes PR #146's wallet-creation
      change); create a *disposable* new wallet.
- [ ] Save `Rainstorm City` in the RPC server dropdown, then refresh; Network
      should show wallet reads to Rainstorm only (no Twister32 fallback).
- [ ] Save `Nano.to`, then refresh; wallet RPC requests should go to Nano.to
      only. If Nano.to rejects a required wallet action, show an actionable
      node/RPC warning rather than calling a different node silently.
- [ ] For an unopened account, expect zero known confirmed balance when
      returned a valid V25 `Account not found` response, not a false RPC
      compatibility error. Do not silently overwrite nonzero existing balances
      on an omitted account entry.
- [ ] Select `The best`: verify failover still works, changes RPC+WebSocket
      together, and preserves automatic mode after reload.
- [ ] Verify manual custom/private nodes and Offline never enter the fallback
      pool; avoid broad CORS changes.
- [ ] Test previously opened accounts with nonzero balances and at least one
      receivable; confirmed and receivable values remain correct.
- [ ] Preserve the old encrypted wallet, password unlock, Ledger and Web Push.

This PR is based on `fix/wallet-creation-rpc-independent` (PR #146) so the
Preview can exercise a newly created wallet. Merge PR #146 first, then
retarget/rebase this PR onto `master` after CI and functional verification.
No production deployment authorized.
