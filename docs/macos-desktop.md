# macos-desktop

This standalone GitHub Actions matrix builds the local Angular wallet in
Electron with bundled Chromium. No browser installation is required.
It does not publish releases or a macOS updater feed.

Pull requests touching the workflow or packaging configuration build
ad hoc signed test DMGs. Once on the default branch, use Actions →
macos-desktop → Run workflow. Select arm64 for Apple Silicon or x64 for
Intel when downloading the artifacts. Verify with
`shasum -a 256 -c SHA256SUMS.txt` in the extracted artifact directory.
Gatekeeper may block test builds. Keep macOS security controls enabled.

For Developer ID builds, run on the default branch with sign enabled.
Configure repository secrets MAC_CSC_LINK (base64 Developer ID Application
PKCS#12), MAC_CSC_KEY_PASSWORD, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD
and APPLE_TEAM_ID. The workflow checks the notarization ticket and
Gatekeeper assessment of the app inside the DMG.

## Hardware checks before distribution

On both architectures, record macOS and Ledger firmware versions.
Use a test wallet only. Copy Nault to Applications and launch without Chrome.
Allow Bluetooth, unlock Nano X, open Nano, select Bluetooth in Nault and
verify the pairing code. Compare the address on the device, disconnect,
reconnect and reject a signing request. Verify cancellation in Nault.
Separately test USB with Nano S Plus and Nano X, including unplugging and
reconnecting on Sequoia. A native USB crash was previously reported there.
Module loading in CI does not establish hardware compatibility.
