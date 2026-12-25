#!/usr/bin/env bash
# Build the same experimental ARM64 package locally and in release CI.
set -euo pipefail
cd "$(dirname "$0")/.."

launch=1
case "${1:-}" in
  '') ;;
  --no-launch) launch=0 ;;
  *) echo "Usage: npm run desktop:macos:arm64 -- [--no-launch]" >&2; exit 2 ;;
esac
if [[ "$#" -gt 1 ]]; then
  echo "Usage: npm run desktop:macos:arm64 -- [--no-launch]" >&2
  exit 2
fi
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]] ||
   [[ "$(node -p process.arch)" != arm64 ]]; then
  echo 'Native Apple Silicon macOS and ARM64 Node.js are required.' >&2
  exit 1
fi
export CXXFLAGS="${CXXFLAGS:--std=c++20}"
xcrun --find swiftc >/dev/null
if [[ ! -x node_modules/.bin/electron-builder ]]; then
  echo 'Install locked dependencies first (see docs/ledger-usb-macos.md).' >&2
  exit 1
fi

out="desktop-app/build-macos-arm64"
version="$(node -p "require('./package.json').version")"
base="Nault-macOS-${version}-arm64-experimental"
# Do not delete earlier builds or let stale archives confuse the verifier.
shopt -s nullglob
for archive in "$out"/*.dmg "$out"/*.zip; do
  if [[ "$archive" != "$out/$base.dmg" && "$archive" != "$out/$base.zip" ]]; then
    echo "Move the old archive outside $out before rebuilding: $archive" >&2
    exit 1
  fi
done

echo '=== Compile Angular and Electron ==='
npm run prepare:glob-compat
npm run desktop:build

echo '=== Verify camera, WebHID and Ledger regressions ==='
node --test scripts/test-desktop-camera-permission.test.cjs scripts/test-desktop-webhid.test.cjs scripts/test-electron45-compat.test.cjs
node scripts/test-ledger-bluetooth.js

echo '=== Package ARM64 DMG and ZIP (includes Swift helper compilation) ==='
if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
  : "${CSC_LINK:?Missing signing certificate}"
  : "${CSC_KEY_PASSWORD:?Missing certificate password}"
  : "${APPLE_ID:?Missing Apple ID}"
  : "${APPLE_APP_SPECIFIC_PASSWORD:?Missing app-specific password}"
  : "${APPLE_TEAM_ID:?Missing Apple team ID}"
  export CSC_IDENTITY_AUTO_DISCOVERY=true
  unset CSC_FOR_PULL_REQUEST
else
  export CSC_IDENTITY_AUTO_DISCOVERY=false
fi
npx --no-install electron-builder \
  --config desktop-app/macos-arm64-release.cjs --mac dmg zip --arm64 --publish never

if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
  xcrun notarytool submit "$out/$base.dmg" --apple-id "$APPLE_ID" \
    --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
  xcrun stapler staple "$out/$base.dmg"
  xcrun stapler validate "$out/$base.dmg"
fi

echo '=== Verify app, archive contents, signatures and native modules ==='
bash scripts/verify-macos-arm64-release.sh
app="$out/mac-arm64/Nault.app"
helper="$app/Contents/Helpers/Nault Unlock.app/Contents/MacOS/Nault"

echo '=== Check Secure Enclave and biometric availability ==='
result="$(printf '%s' '{"action":"available"}' | "$helper")"
# Parse the protocol rather than depending on JSON formatting.
available="$(printf '%s' "$result" | node -e '
  const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (result.available !== "yes" && result.available !== "no") {
    throw new Error("Invalid native helper availability response");
  }
  console.log(result.available);
')"
if [[ "$available" = yes ]]; then
  echo 'Secure Enclave and enrolled biometrics available.'
else
  echo 'WARNING: Secure Enclave or biometrics unavailable; password unlock remains available.' >&2
fi

if [[ "$launch" = 1 ]]; then
  echo '=== Launch verified Nault app ==='
  open "$app"
else
  echo 'Launch skipped (--no-launch).'
fi
