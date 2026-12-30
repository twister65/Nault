# Replacing nanocurrency 2.5.0

This change removes the direct GPL-3.0 dependency [nanocurrency 2.5.0](https://github.com/marvinroger/nanocurrency-js/tree/master/packages/nanocurrency), including its private bignumber.js dependency, from the package manifest and both lockfile representations. It does not change the root MIT license, historic releases, or independently licensed components. The final distribution-license review remains part of PR #202.

## Implementation

- Address checks use the existing MIT-licensed nanocurrency-web 2.0.0 (including legacy xrb addresses); input validation enforces canonical raw balances (uint128), uint32 account indexes and fixed-size hex fields.
- Legacy key derivation, account encoding, state-block serialization and software signatures reuse the existing Nault implementations. The offline signing and multisignature flows use these helpers, and the sweeper constructs open/receive/send state blocks then calls the existing NanoBlockService signing method. Ledger transport and signing paths are unchanged.
- Decimal conversions use the existing nanocurrency-web / BigNumber implementation; payment URIs reject malformed raw amounts rather than silently rounding.
- Work validation uses BLAKE2b with an eight-byte digest, little-endian nonce and difficulty, including equality at the threshold. See [Nano work generation](https://docs.nano.org/integration-guides/work-generation/).
- CPU-only workers use an original, MIT-licensed specialized WebAssembly module for public PoW only. Its readable generator (`scripts/generate-nano-pow-wasm.cjs`) implements the fixed 40-byte, unkeyed, one-final-block BLAKE2b-64 case from [RFC 7693](https://www.rfc-editor.org/rfc/rfc7693). The nonce search runs in batches inside Wasm; no per-candidate host calls or heap allocations. All hash rounds and the 64-bit unsigned threshold are preserved. No imported host functions, no signing or key handling, no external compiler or additional runtime dependency. The earlier generic `hash-wasm` prototype is removed from the manifest, lockfile and production bundle.
- Workers reserve low bits for disjoint nonce partitions with a power-of-two stride, leaving starts uniform within partitions. Termination remains the cancellation mechanism, and results are checked independently by `blakejs` before acceptance. No CSP relaxation, no new signing algorithm, and no changes to GPU or remote work providers. The follow-up direct-distribution desktop PoW change reuses this same worker across platforms; the explicit remote-only profile remains available.
- The previous package is used only as an isolated, temporary reference while capturing public test vectors; neither its code nor its installation is included in this repository, CI or artifacts.

## Qualification

Automated tests cover legacy seed/index vectors, address checksums, malformed inputs, raw boundaries, open/receive/send hashes and signatures, exact conversion, PoW thresholds and nonce partitions, and absence of the removed package. The Merge Gate also exercises compiled CPU workers against the production CSP and independent work validation. Verify license inventory for each release target (PWA and packaged Electron) separately.

Before merge/release, require successful Merge Gate and security checks; test receive/send/change representative, sweep, offline signing, multisignature, and Ledger on test devices; verify CPU/GPU/remote PoW with a test RsNano node at actual network thresholds, including cancellation, and compare CPU latency on representative devices. Run PWA and Linux/Windows/macOS Electron platform checks. No test should use a public fixture key for actual funds or modify production. The old package's elimination is not a blanket legal assessment of every other dependency or asset.


## CPU performance

The first generic `hash-wasm` prototype was slow in three user observations (61.3 s mean versus 25.6 s for the earlier deployed library, different roots). The optimized module was then measured on an identical fixed workload locally: median of three single-worker trials, 1,000,000 candidates per trial, specialized 8.189 MH/s versus generic 2.486 MH/s (3.29×). A separate identical-root first-valid-nonce fixture gave median 158.8 ms specialized versus 276.8 ms for the old library. These are development-environment measurements, not guaranteed target-device performance.

Reproduce the fixed-work benchmark with:
```bash
node scripts/benchmark-cpu-pow.cjs 11 1000000
```
For a comparison, install the previous generic package into an isolated temporary directory (never into the project), and pass its absolute package path as the third argument:
```bash
bench="$(mktemp -d)"
npm install --prefix "$bench" --ignore-scripts --no-audit --no-fund hash-wasm@4.12.0
node scripts/benchmark-cpu-pow.cjs 11 1000000 "$bench/node_modules/hash-wasm"
```
No network or transactions are used by the benchmark itself. The generator is deterministic and verified by the Node compatibility suite; the CI browser test executes the published worker under the production CSP. Before merge, repeat the PWA and Linux tests with the optimized worker, validate CPU send/receive/change and cancellation, and confirm performance on representative hardware.
