# Preview RPC node selection and unopened-account responses

Status: **fix proposed; new explicit-node failover regression awaiting CI and Windows browser validation**.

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

- A **manually chosen public RPC** remains the selected endpoint while its
  wallet RPC or availability health check succeeds. On confirmed transport or
  compatible-wallet RPC failure, Nault may select a *healthy* public backup
  (RPC + WebSocket together); successful requests never trigger failover.
- `serverPinned` remains true only for private/authenticated, RPC-only, and
  Offline choices. A historical public-node pin saved by the initial PR #147
  Preview is normalized to false when loading settings.
- Explicitly saving a server **without any configured wallet** now checks
  `block_count` through the selected RPC, even if a WebSocket URL is
  configured. The bounded check shares an in-flight health probe with the WS
  failure handler; it does not invent an account or block wallet creation.
- `The best` is the proactive selection mode; manually selected public
  endpoints use the normal reactive failure checks. Neither mode retries
  signed transactions, switches nodes because of a WebSocket-only outage
  when RPC works, nor replays authentication credentials across hosts.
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

The earlier commit `d2812a2` passed GitHub Merge Gate, lint, CodeQL,
Electron and Docker checks. The new health-based manual failover commits
require a fresh CI run and Windows Chrome/network trace before merging.


## Follow-up from Windows Chrome HAR (13 December 2026)

The user first observed **automatic** failover from Twister32 to a healthy
Rainstorm RPC, then explicitly selected Twister32. At that point:

- Rainstorm `block_count`, `confirmation_quorum` and `version` requests had
  succeeded with HTTP **200** before the manual switch.
- All four recorded Twister32 `POST /proxy` attempts failed at browser level
  (status 0) even though `OPTIONS /proxy` returned HTTP 204: Chrome logged
  missing `Access-Control-Allow-Origin`; the associated WebSocket handshake
  also failed.
- The health diagnostic reported `Candidate pool:
  { selected: 'twister32-rsnano', totalEndpoints: 1 }`. This is direct
  evidence that `serverPinned` was preventing all automatic alternatives.
  Reconnect attempts repeated without switching the selected RPC.
- The user then explicitly restored Rainstorm and its RPC stats succeeded
  with HTTP 200; its WebSocket connected.

Root cause of *no second failover*: the first PR #147 pin policy treated
all manual selections as permanently pinned, including the public Twister32
endpoint. It conflated "prefer my chosen public node while healthy" with
"never fail over even after transport failure". The fix keeps permanent
pinning only where required for private/RPC-only nodes.

The HAR records request URLs, headers and potentially wallet-related payloads.
Do not attach an unredacted HAR to a public GitHub PR. Only the sanitized
host/action/status summary above is retained in this documentation.

### Required follow-up verification

- [ ] Start with a walletless app; let Twister32 fail over to Rainstorm.
- [ ] Manually select Twister32 and click **Update Server Settings**.
      When both WS and RPC fail, Nault must automatically revert to a
      verified healthy fallback such as Rainstorm (without user intervention).
- [ ] Once Rainstorm is healthy, check for **no repeated Twister32 requests**
      after the fallback completes.
- [ ] Manually select Rainstorm (or Nano.to) and keep it reachable. It must
      remain selected without speculative queries to Twister32.
- [ ] Save an authenticated private/RPC-only endpoint. No automatic public
      fallback or credential leakage is permitted.
- [ ] Verify a WebSocket failure **alone** does not force failover when
      the selected RPC answers correctly.
- [ ] Test with an existing encrypted wallet and with an unconfigured wallet.

## CodeQL cleartext RPC credential remediation

A subsequent PR #147 CodeQL check flagged
[`js/clear-text-storage-of-sensitive-data`](https://github.com/twister65/Nault/security/code-scanning/26)
at `AppSettingsService.saveAppSettings()`: `serverAuth` could contain an
RPC Authorization credential, which was serialized directly to
`nanovault-appsettings`. Locally added nodes also serialized `auth` into
`nanovault-rpc-local-nodes`.

The remediation deliberately does **not** disable authentication, encrypt a
token with a hardcoded key, or downgrade private RPCs to public fallbacks:

- `AppSettingsService.saveAppSettings()` stores only the non-secret settings
  fields. The locale normalization code uses this sanitized writer too.
- Local node preferences persist only an `authRequired` boolean, endpoint
  URLs and non-sensitive node metadata; RPC credentials stay in memory.
- On first load, old saved `serverAuth` and local-node `auth` secrets are
  **scrubbed from localStorage**. The private/authenticated classification
  survives without retaining the token itself.
- After reloading the PWA, an authenticated RPC may need its Authorization
  credential to be **re-entered**. Until then, it is excluded from automatic
  public fallback, and no secret is forwarded to another endpoint.
- Credentials are bound to their **exact RPC URL** in session memory, and
  are never prefilled into the server settings form. Editing an authenticated
  node to point at another URL requires entering its token again; keeping
  the existing URL retains the session token without rewriting it to storage.
- Tests cover no plaintext credentials in either storage key, existing
  in-session authentication, and a legacy token migration that preserves
  the chosen private node without silently enabling failover.

CI and CodeQL must pass on the final commit before merge; the earlier failing
check #151218736082 is not a functional RPC regression.

## Acceptance checks

- [ ] CI: Angular/Vitest, lint, CodeQL/Merge Gate all green.
- [ ] Open the **stacked PR Preview** (includes PR #146's wallet-creation
      change); create a *disposable* new wallet.
- [ ] Save `Rainstorm City` in the RPC server dropdown, then refresh; if
      Rainstorm is healthy, Network must show wallet reads to Rainstorm only.
- [ ] Save `Nano.to`, then refresh; if its required wallet RPC reads work,
      Nano.to remains selected. If they fail, choose a verified responsive
      fallback or report an actionable error if none are available.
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
