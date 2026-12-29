# Replacing nanocurrency 2.5.0

This change removes the direct GPL-3.0 dependency [nanocurrency 2.5.0](https://github.com/marvinroger/nanocurrency-js/tree/master/packages/nanocurrency), including its private bignumber.js dependency, from the package manifest and both lockfile representations. It does not change the root MIT license, historic releases, or independently licensed components. The final distribution-license review remains part of PR #202.

## Implementation

- Address checks use the existing MIT-licensed nanocurrency-web 2.0.0 (including legacy xrb addresses); input validation enforces canonical raw balances (uint128), uint32 account indexes and fixed-size hex fields.
- Legacy key derivation, account encoding, state-block serialization and software signatures reuse the existing Nault implementations. The offline signing and multisignature flows use these helpers, and the sweeper constructs open/receive/send state blocks then calls the existing NanoBlockService signing method. Ledger transport and signing paths are unchanged.
- Decimal conversions use the existing nanocurrency-web / BigNumber implementation; payment URIs reject malformed raw amounts rather than silently rounding.
- Work validation uses BLAKE2b with an eight-byte digest, little-endian nonce and difficulty, including equality at the threshold. See [Nano work generation](https://docs.nano.org/integration-guides/work-generation/).
- CPU-only workers now use the pinned MIT-licensed [hash-wasm 4.12.0](https://github.com/Daninet/hash-wasm) with no runtime dependencies. A pure JavaScript CPU loop using blakejs was substantially slower in a local microbenchmark (~0.17 million hashes/s versus ~1.8 million hashes/s with hash-wasm). The new worker reserves the low bits for disjoint nonce partitions with a power-of-two stride (explicit bit masking, not modulo on secure randomness), leaving the starting nonce uniform within its partition. It supports termination, and its results are checked independently by blakejs before acceptance. This is not a full end-to-end performance qualification. No CSP relaxation, no new signing algorithm, and no changes to GPU or remote work providers. Windows/macOS remote-only build policy is preserved.
- The previous package is used only as an isolated, temporary reference while capturing public test vectors; neither its code nor its installation is included in this repository, CI or artifacts.

## Qualification

Automated tests cover legacy seed/index vectors, address checksums, malformed inputs, raw boundaries, open/receive/send hashes and signatures, exact conversion, PoW thresholds and nonce partitions, and absence of the removed package. The Merge Gate also exercises compiled CPU workers against the production CSP and independent work validation. Verify license inventory for each release target (PWA and packaged Electron) separately.

Before merge/release, require successful Merge Gate and security checks; test receive/send/change representative, sweep, offline signing, multisignature, and Ledger on test devices; verify CPU/GPU/remote PoW with a test RsNano node at actual network thresholds, including cancellation, and compare CPU latency on representative devices. Run PWA and Linux/Windows/macOS Electron platform checks. No test should use a public fixture key for actual funds or modify production. The old package's elimination is not a blanket legal assessment of every other dependency or asset.
