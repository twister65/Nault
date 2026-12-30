# Desktop PoW: direct distribution and optional remote-only profile

Windows and macOS direct GitHub releases now use the same local-capable renderer as Linux and the production PWA. CPU PoW is the shared MIT BLAKE2b-64 WebAssembly implementation; GPU/WebGL is hardware-dependent. The Nano PoW is required for network block publication and spam resistance, not mining for rewards ([Nano work generation](https://docs.nano.org/integration-guides/work-generation/)).

- Best, local CPU, local GPU/WebGL (where supported), Nano.to with an existing API key, selected server and custom server remain available. Wallet RPC settings and work validation are unchanged.
- Windows and macOS continue to disallow links to API-key acquisition. Signing, notarization and release gates are unchanged.
- The [Microsoft Store policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) restrict on-device mining for Store submissions; direct GitHub distribution does not constitute a Store submission. No Store eligibility claim is made.
- CI checks the renderer after compilation and again in the packaged ASAR. All direct desktop packages require the compiled CPU Wasm worker and the WebGL assets.

## Builds and optional restriction

Use `npm run desktop:build-local` on Windows/Linux or `npm run desktop:macos:arm64` on Apple Silicon. Build for the target platform with the appropriate native modules. No flag is needed for local PoW.

The previous remote-only renderer remains an explicit compile-time option (`NAULT_WINDOWS_REMOTE_POW=1` or `NAULT_MACOS_REMOTE_POW=1`). Use the same flag during compilation, packaging and verification. It omits local worker and WebGL assets, normalizes old local settings to Best and rejects literal loopback work endpoints. The verifier rejects a renderer not matching the selected build policy. CI continues to test the restricted profile separately.

## Manual validation before release

1. Windows 10/11 and macOS ARM64: verify CPU/WebGL availability, valid work, cancellation and remote Nano.to/Twister32 work, including provider outages and preserved preferences.
2. Run the fixed-work benchmark with `node scripts/benchmark-cpu-pow.cjs` on each device; compare the same worker count, workload and threshold.
3. Confirm signing, Ledger, Touch ID on macOS, and no regression of API-key vault or purchase-link restrictions.
4. Sign and notarize the actual local-capable macOS candidate; require success before publication. No security bypass, signing change or automatic Store publishing.

## Legal notice follow-up (#202)

After merging this change, update the shared PWA/Electron notices in all 14 languages in PR #202 to clarify:

> La preuve de travail (PoW) peut être calculée localement sur votre appareil ou par un fournisseur distant, selon vos préférences et la compatibilité de votre appareil. Ce calcul ne constitue pas une activité de minage et ne génère aucune rémunération. Lors du calcul local, les paramètres de travail ne sont pas transmis à un fournisseur PoW externe. Les échanges nécessaires avec le réseau Nano continuent de s’appliquer.

Keep the existing disclosure for external PoW providers (including Nano.to key handling). The final notices, license inventory and release gate remain in #202; no final legal clearance is implied.
