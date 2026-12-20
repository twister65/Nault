# Experimental Ledger USB over WebHID on macOS Desktop

The native HID crash first seen on Intel macOS Sequoia was reproduced with a Nano S Plus on Apple Silicon macOS 27.3, Nault 1.20.5 / Electron 45.8.2. The crash stack includes `_os_unfair_lock_corruption_abort`, `pthread_mutex_destroy`, `HID.node free_hid_device` and `HID::closeHandle`. This is a native transport failure, not a QR camera failure. No private diagnostic data is included here.

On macOS Desktop only, the renderer uses the same Ledger WebHID SDK and account verification/signing paths as the PWA. The main process does not register native USB Ledger commands on macOS, so there is no silent fallback to node-hid. Windows and Linux remain on their existing native USB transport; the PWA and Web Bluetooth retain their existing transport policies.

The permission check requires the trusted local main frame and the chooser requires explicit user selection of a connected Ledger APDU HID interface (vendor 0x2c97, usage page 0xffa0). The permission descriptor in Electron 45.8.2 omits the physical chooser deviceId: devices with a USB serial number use vendor/product/serial identity, otherwise Electron uses the interface GUID. The custom consent is held only in main-process memory and cleared on document navigation, renderer termination or revocation; indistinguishable physical devices are not selectable. Electron handles serial-less ephemeral grants internally. No serial numbers, HID IDs or APDUs are logged by Nault's chooser. The Chromium HID blocklist remains enabled. Microphone, WebUSB, serial, screen capture, and unrelated HID devices remain denied. A USB selection requires a new user gesture on macOS; background reconnects do not open a chooser. No transaction or signature is retried automatically.

## Apple Silicon CI

The [macOS ARM64 camera test workflow](../.github/workflows/macos-arm64-camera-test.yml) builds test-only packages for relevant non-draft pull requests from this repository and on manual dispatch. The runner is macOS 15 ARM64 with Node.js 24, Python 3.11 and C++20, matching the validated local Apple Silicon build toolchain. The workflow verifies the camera and WebHID permission policies, Ledger regressions, app architecture and ad-hoc signature. It does not publish releases or enable the Intel macOS build.

## Local Apple Silicon test build

Use Node.js 24 ARM64, Python 3.11 and Xcode or its Command Line Tools. From the PR branch checkout:

```sh
NODE_GYP_FORCE_PYTHON="$(command -v python3.11)" \
CXXFLAGS="-std=c++20" \
npm ci --legacy-peer-deps --include=optional
npm run desktop:build
node --test scripts/test-desktop-camera-permission.test.cjs scripts/test-desktop-webhid.test.cjs
node scripts/test-ledger-bluetooth.js
CSC_IDENTITY_AUTO_DISCOVERY=false npx --no-install electron-builder \
  --config desktop-app/macos-arm64-camera-test.json --mac dir --arm64 --publish never
APP="desktop-app/build-macos-camera-test/mac-arm64/Nault Camera Test.app"
codesign --verify --deep --strict --verbose=2 "$APP"
open "$APP"
```

This reuses the isolated test app identity and ad-hoc signing; it is not notarized, not a release, and must not be used to replace the production macOS PWA recommendation.

## Hardware validation before accepting the change

- Nano S Plus and Nano X over USB: setup, chooser cancel, device unplugged, reconnect, locked device, Nano app closed/reopened, two devices present, wrong configured wallet/seed.
- Compare on-device display and the expected account, verify address confirmation, approve/reject a small test transfer, receive and cache/sign paths. Do not retry failed signatures automatically.
- Disconnect while a confirmation is pending and verify Nault stays open; reconnect only on explicit action. If an SDK operation fails to release, restart the test app without retrying a transfer.
- Nano X USB to BLE and back with a user gesture, verification across transitions, no overlapping native handle. 
- Keep Windows/Linux native USB, PWA WebHID/WebUSB and QR camera functionality intact.
- Test on Apple Silicon and, if available, Intel macOS before considering any production distribution.

The prior native HID crash is bypassed, not patched in node-hid. A physical-device test is still required; automated tests cannot establish actual macOS hardware behavior.
