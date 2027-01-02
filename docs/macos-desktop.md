# Nault for macOS — Chromium test build

The macos-desktop workflow builds a DMG on each native architecture.
Run `bash scripts/macos/build.sh` from the repository root on a Mac with
Xcode command line tools to reproduce it. No Chrome installation is needed.
The Swift launcher opens https://twister32.changeip.org/ in Chromium app
mode. It does not register a browser-installed PWA or bundle the wallet code.
The site controls wallet updates. Check the origin before using a test wallet.

The private profile under ~/Library/Application Support/Nault Chromium/Profile
persists across launches and upgrades. Chrome and Electron data are separate.
Keep backups before changing profiles. Never enter a Ledger recovery phrase.

The bundled [Ungoogled Chromium](https://github.com/ungoogled-software/ungoogled-chromium-macos/releases)
has no automatic updates. Review upstream releases and refresh the version and
both SHA-256 digests in build.sh, rebuild and replace Nault.app for security fixes.
Keep Chromium's bundled notices. These artifacts are ad hoc signed for testing.
Gatekeeper may block them. Developer ID signing and notarization of the nested
browser and launcher remain prerequisites for normal distribution.

## Manual validation

Verify the extracted artifact with `shasum -a 256 -c SHA256SUMS.txt`.
On Intel Sequoia and Apple Silicon, copy Nault.app to Applications and check
launch and relaunch without Chrome. Confirm the expected wallet and persistence.
With a test account, unlock Nano X, open Nano, select Bluetooth, grant access
and compare pairing codes. Check the address on the device, reject a signing
request, disconnect and reconnect. Repeat over USB on Nano X and Nano S Plus.
Check denial and retry. CI checks API presence only. Physical pairing, signing
and the previously reported Electron USB crash require hardware testing.
