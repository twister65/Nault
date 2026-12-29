# Experimental Ledger USB over WebHID on macOS Desktop

The native HID crash first seen on Intel macOS Sequoia was reproduced with a Nano S Plus on Apple Silicon macOS 27.3, Nault 1.20.5 / Electron 45.8.2. The crash stack includes `_os_unfair_lock_corruption_abort`, `pthread_mutex_destroy`, `HID.node free_hid_device` and `HID::closeHandle`. This is a native transport failure, not a QR camera failure. No private diagnostic data is included here.

On macOS Desktop only, the renderer uses the same Ledger WebHID SDK and account verification/signing paths as the PWA. The main process does not register native USB Ledger commands on macOS, so there is no silent fallback to node-hid. Windows and Linux remain on their existing native USB transport; the PWA and Web Bluetooth retain their existing transport policies.

The permission check requires the trusted local main frame and the chooser requires explicit user selection of a connected Ledger APDU HID interface (vendor 0x2c97, usage page 0xffa0). The permission descriptor in Electron 45.8.2 omits the physical chooser deviceId: devices with a USB serial number use vendor/product/serial identity, otherwise Electron uses the interface GUID. The custom consent is held only in main-process memory and cleared on document navigation, renderer termination or revocation; indistinguishable physical devices are not selectable. Electron handles serial-less ephemeral grants internally. No serial numbers, HID IDs or APDUs are logged by Nault's chooser. The Chromium HID blocklist remains enabled. Microphone, WebUSB, serial, screen capture, and unrelated HID devices remain denied. A USB selection requires a new user gesture on macOS; background reconnects do not open a chooser. No transaction or signature is retried automatically.

## Apple Silicon CI

The [Electron App Release workflow](../.github/workflows/electron_hash.yml) builds experimental Apple Silicon DMG and ZIP packages on macOS 15 ARM64 for eligible pull requests, manual dispatch and release tags. It uses native Node.js 24.22.1, npm 12.2.3, Python 3.11 and C++20, checks the packaged signature, camera permissions, WebHID and Ledger regressions, and validates both archives. Only tag builds can publish after all release gates pass. The separate [macOS ARM64 Desktop isolated test workflow](../.github/workflows/macos-arm64-camera-test.yml) remains available on manual dispatch for hardware tests using a separate wallet profile. Intel macOS builds remain disabled.

### Developer ID notarization and retry (protected release environment)

Only version tags and the reviewed manual validation branch can access the `macos-release` environment. Configure `MAC_CSC_LINK` (base64 PKCS#12), `MAC_CSC_KEY_PASSWORD`, `APPLE_API_KEY` (base64 team API private key), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` as environment secrets. Restrict its deployment refs to trusted release tags and, temporarily, the reviewed `feature/macos-notarization` branch. Do not copy secret values into the repository or logs.

- **Build:** tests and Developer ID signatures, including the Swift helper, are verified before storing the DMG and ZIP as `macos-signed-candidate-NOT-FOR-DISTRIBUTION`. These are not release assets. No Apple API key is required for compilation.
- **Submit:** upload the signed DMG to Apple's notary service without waiting. The `macos-notary-receipt` artifact records the Apple submission ID, run, commit and SHA-256 digests of both exact candidate files.
- **Finalize:** query the same ID once a minute for up to about 30 minutes. Only an Accepted response permits stapling the DMG and the matching app, recreating the ZIP with that stapled app, and checking signatures, identical application CDHashes, tickets and Gatekeeper. Apple issues tickets for the outer DMG and nested app; the mounted DMG app need not carry a separate stapled ticket. The ZIP app must carry one. See [Apple's notarization workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).
- **Release:** attest the exact finalized files on version tags and require success before the release assembly and publication gates. Non-tag validation can only upload `notarized-macos-arm64-validation`, never publish a release.

For manual validation, open the Electron App Release workflow, select the reviewed `feature/macos-notarization` branch and enable `validate_notarization`. If Apple is still processing, the finalize job fails deliberately. **Re-run failed jobs on that same run**, not all jobs, after Apple finishes. This reuses the saved receipt and exact signed artifacts, retained for up to 14 days (subject to repository retention policy). Do not start a new workflow to resume an old submission. GitHub reruns also have their own time limits. An Invalid response must be investigated using Apple's submission log before making a new candidate. If the submit job was interrupted before saving its receipt, consult Apple history before resubmitting; a previous submission may exist. If the artifacts are gone, a new signed build and submission are required. The former workflow's discarded `Nault.zip` cannot be recovered solely from the submission ID.

Normal PRs, forks and local unsigned builds remain ad-hoc and never access signing credentials. No macOS update feed is enabled.

## Local Apple Silicon Desktop build

These commands are intended for a native ARM64 Mac (Apple Silicon), such as the MacBook Neo used to validate the camera and both Ledger devices. Install Git, Node.js **24** (ARM64), Python **3.11**, and Xcode or Xcode Command Line Tools. If necessary, install the latter with `xcode-select --install`. Compiling Electron's native dependencies does not require the iPhone Simulator. Use a normal user account; do not run npm as root.

Check the toolchain:

```sh
uname -m
node -v
npm -v
node -p process.arch
python3.11 --version
git --version
clang++ --version
xcode-select -p
```

Both architecture commands must report `arm64`. Clone the repository if needed, or enter an existing clean checkout. Select the reviewed tag (or the PR branch being tested) before installing dependencies:

```sh
git clone https://github.com/twister65/Nault.git
cd Nault
# Optional: select the exact release tag or PR branch to test.
git rev-parse --short HEAD
# Reference toolchain: Node.js 24.22.1 / npm 12.2.3
node --test scripts/test-npm-install-policy.test.cjs
NODE_GYP_FORCE_PYTHON="$(command -v python3.11)" \
CXXFLAGS="-std=c++20" \
npm ci --legacy-peer-deps --strict-allow-scripts --include=optional --no-audit --no-fund
```

The project `.npmrc` preserves the CI peer dependency resolution. C++20 is required when compiling native USB dependencies; keep the explicit compiler flag for installation. The local build script defaults to C++20 while respecting an existing `CXXFLAGS`. To disable Angular analytics globally without changing the tracked project configuration, run `npx --no-install ng analytics disable --global` after installation.

### One-command local build and launch

Quit any running Nault Desktop instance and back up your wallet before launching a replacement. From the repository root, after installing dependencies, run:

```sh
npm run desktop:macos:arm64
```

The command compiles Angular and the Electron main process, runs camera/WebHID/Ledger regression tests, compiles the bundled Swift helper during the packaging hook, creates ARM64 DMG and ZIP archives, verifies their contents, architectures and ad-hoc signatures, checks the native helper's Secure Enclave and biometric availability, then opens the verified Nault app. It stops before launch on any build or verification failure. A valid unavailable response is a warning: password unlock remains available. The probe does not enroll a key or authenticate the user; follow the [Apple device unlock hardware checks](security/macos-device-unlock.md) to test Touch ID itself.

For packaging without opening the app (also used in CI):

```sh
npm run desktop:macos:arm64 -- --no-launch
```

Move any DMG or ZIP artifacts from older versions out of `desktop-app/build-macos-arm64/` before running the command again. The script does not delete old archives. It never publishes artifacts.

### Local PoW, remote-only preview and Developer ID distribution

Direct GitHub distributions use the same local-capable renderer on macOS, Windows, Linux and PWA. CPU PoW uses the shared MIT BLAKE2b-64 WebAssembly worker; GPU/WebGL is available where supported. Existing external sources, cached work and optional Nano.to credentials remain usable. This work is for Nano transaction validation and spam resistance, not cryptocurrency mining or a reward-generating operation; see the [Nano work generation guide](https://docs.nano.org/integration-guides/work-generation/).

Code signing, hardened runtime, entitlements, the Apple notarization submission and ticket checks are unchanged. A signed local-capable candidate must pass notarization before distribution. The [Apple notarization documentation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) distinguishes notarization from App Review; no Mac App Store submission is planned, and approval is not presumed.

The explicitly restricted renderer is still supported for future requirements and tested in CI. To compile it locally:

```sh
NAULT_MACOS_REMOTE_POW=1 npm run desktop:macos:arm64
```

With this explicit flag, local CPU/GPU selection and fallback are disabled, old local preferences migrate to Best, literal loopback PoW endpoints are rejected, and verification checks that local PoW assets are absent. Otherwise the verifier requires the compiled Wasm worker and WebGL assets. Wallet RPC selection remains independent. No API-key purchase link is enabled in macOS or Windows applications.

Before a new Apple submission, test the local CPU/WebGL and remote providers, cancellation, restored preferences, camera, Touch ID and Ledger USB/BLE on the signed candidate. No microphone entitlement is requested. Keep the candidate private until notarization and ticket verification pass.

### Manual equivalent

Alternatively, run the individual build and verification steps:

```sh
npm run prepare:glob-compat
npm run desktop:build
node --test scripts/test-desktop-camera-permission.test.cjs scripts/test-desktop-webhid.test.cjs scripts/test-electron45-compat.test.cjs
node scripts/test-ledger-bluetooth.js
CSC_IDENTITY_AUTO_DISCOVERY=false npx --no-install electron-builder \
  --config desktop-app/macos-arm64-release.cjs --mac dmg zip --arm64 --publish never
bash scripts/verify-macos-arm64-release.sh
APP="desktop-app/build-macos-arm64/mac-arm64/Nault.app"
codesign --verify --deep --strict --verbose=2 "$APP"
printf '%s' '{"action":"available"}' | "$APP/Contents/Helpers/Nault Unlock.app/Contents/MacOS/Nault"
open "$APP"
```

Output: `desktop-app/build-macos-arm64/` contains the local app bundle and `Nault-macOS-<version>-arm64-experimental.dmg` / `.zip`. The real Nault app identity is preserved, so an existing Desktop wallet profile may be reused. Back up the current wallet before testing any replacement; do not enter a Ledger recovery phrase into software.

The package uses an **ad-hoc signature, no Developer ID certificate and no Apple notarization**. It is not automatically updated: the Help menu's update check opens GitHub releases for manual downloads. A locally compiled app may open normally even when a downloaded archive would be rejected by Gatekeeper. Do not disable macOS security protections. If blocked, prefer the [Chrome PWA](https://twister32.changeip.org/) or a local build from reviewed source. Release checksums and [GitHub provenance](security/release-build-provenance.md) do not replace notarization.

### Isolated local hardware test (separate wallet profile)

After compiling the renderer/main process above, use the existing isolated configuration when testing with a separate application identity:

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npx --no-install electron-builder \
  --config desktop-app/macos-arm64-camera-test.json --mac dir --arm64 --publish never
APP="desktop-app/build-macos-camera-test/mac-arm64/Nault Camera Test.app"
codesign --verify --deep --strict --verbose=2 "$APP"
open "$APP"
```

This package is test-only, with separate app identity and ad-hoc signing. It is not notarized and does not receive automatic updates.

## Hardware validation before accepting the change

- Nano S Plus and Nano X over USB: setup, chooser cancel, device unplugged, reconnect, locked device, Nano app closed/reopened, two devices present, wrong configured wallet/seed.
- Compare on-device display and the expected account, verify address confirmation, approve/reject a small test transfer, receive and cache/sign paths. Do not retry failed signatures automatically.
- Disconnect while a confirmation is pending and verify Nault stays open; reconnect only on explicit action. If an SDK operation fails to release, restart the test app without retrying a transfer.
- Nano X USB to BLE and back with a user gesture, verification across transitions, no overlapping native handle. 
- Keep Windows/Linux native USB, PWA WebHID/WebUSB and QR camera functionality intact.
- Test on Apple Silicon before publishing the experimental Desktop packages; Intel Desktop packages are not built.

The prior native HID crash is bypassed, not patched in node-hid. A physical-device test is still required; automated tests cannot establish actual macOS hardware behavior.
