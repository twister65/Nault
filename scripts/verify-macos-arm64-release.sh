#!/usr/bin/env bash
# Verify actual Apple Silicon release bundles, including both archive formats.
set -euo pipefail
test "$(uname -m)" = arm64
version="$(node -p "require('./package.json').version")"
out="$PWD/desktop-app/build-macos-arm64"
base="Nault-macOS-${version}-arm64-experimental"
app_path="$out/mac-arm64/Nault.app"
tmp="$(mktemp -d)"
mnt="$tmp/dmg"
mounted=0
cleanup() {
  if [[ "$mounted" = 1 ]]; then hdiutil detach "$mnt" >/dev/null || return; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mkdir -p "$mnt" "$tmp/zip"
shopt -s nullglob
dmgs=("$out"/*.dmg)
zips=("$out"/*.zip)
test "${#dmgs[@]}" -eq 1
test "${#zips[@]}" -eq 1
test -s "$out/$base.dmg"
test -s "$out/$base.zip"
test -z "$(find "$out" -maxdepth 1 -name 'latest-mac*.yml' -print)"
verify_bundle() {
  local bundle="$1" ticket_required="${2:-1}" plist binary
  local root_sig nested_sig
  # Verify the full code signature before executing any packaged binary.
  codesign --verify --deep --strict --verbose=2 "$bundle"
  root_sig="$(codesign -d --verbose=4 "$bundle" 2>&1)"
  if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
    grep -q '^Authority=Developer ID Application:' <<<"$root_sig"
    grep -Fxq "TeamIdentifier=2RGCDMD92L" <<<"$root_sig"
    grep -Eq '^CodeDirectory .*flags=.*runtime' <<<"$root_sig"
    local entitlements
    entitlements="$(mktemp "$tmp/entitlements.XXXXXX")"
    codesign -d --xml --entitlements - "$bundle" >"$entitlements"
    test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.device.camera' "$entitlements")" = true
    for key in com.apple.security.device.audio-input com.apple.security.device.microphone; do
      test "$(/usr/libexec/PlistBuddy -c "Print :$key" "$entitlements" 2>/dev/null || true)" != true
    done
    rm -f "$entitlements"
  fi
  local nested="$bundle/Contents/Helpers/Nault Unlock.app"
  local helper="$nested/Contents/MacOS/Nault"
  test -s "$nested/Contents/Resources/Nault.icns"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$nested/Contents/Info.plist")" = Nault
  codesign --verify --strict "$nested"
  if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
    nested_sig="$(codesign -d --verbose=4 "$nested" 2>&1)"
    grep -q '^Authority=Developer ID Application:' <<<"$nested_sig"
    grep -Fxq "TeamIdentifier=2RGCDMD92L" <<<"$nested_sig"
    grep -Eq '^CodeDirectory .*flags=.*runtime' <<<"$nested_sig"
  fi
  test -x "$helper"
  test "$(lipo -archs "$helper")" = arm64
  codesign --verify --strict "$helper"
  printf '%s' '{"action":"available"}' | "$helper" | grep -Eq '"available":"(yes|no)"'
  plist="$bundle/Contents/Info.plist"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")" = cc.nault
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$plist")" = 'Nault by Twister'
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")" = "$version"
  local bundle_version
  bundle_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$plist")"
  # Electron Builder derives the build version from the release (and optional CI build number).
  [[ "$bundle_version" = "$version" || "$bundle_version" = "$version".* ]]
  binary="$bundle/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")"
  test "$(lipo -archs "$binary")" = arm64
  /usr/libexec/PlistBuddy -c 'Print :NSCameraUsageDescription' "$plist"
  /usr/libexec/PlistBuddy -c 'Print :CFBundleURLTypes' "$plist"
  cmp LICENSE "$bundle/Contents/Resources/LICENSE"
  for legal_file in THIRD-PARTY-NOTICES.txt SBOM.cdx.json notices.json license-review.json; do
    test -s "$bundle/Contents/Resources/legal/$legal_file"
  done
  test ! -e "$bundle/Contents/Resources/app-update.yml"
  if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
    if [[ "${NAULT_MACOS_SIGN_ONLY:-0}" != 1 ]]; then
      if [[ "$ticket_required" = 1 ]]; then xcrun stapler validate "$bundle"; fi
      spctl --assess --type execute --verbose=4 "$bundle"
    fi
  else
    grep -Fxq 'Signature=adhoc' <<<"$root_sig"
  fi
}
if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
  codesign --verify --strict "$out/$base.dmg"
  dmg_sig="$(codesign -d --verbose=4 "$out/$base.dmg" 2>&1)"
  grep -q '^Authority=Developer ID Application:' <<<"$dmg_sig"
  grep -Eq '^Authority=Developer ID Application: .* \(2RGCDMD92L\)$' <<<"$dmg_sig"
  if [[ "${NAULT_MACOS_SIGN_ONLY:-0}" != 1 ]]; then
    xcrun stapler validate "$out/$base.dmg"
    spctl --assess --type open --context context:primary-signature --verbose=4 "$out/$base.dmg"
  fi
fi
verify_bundle "$app_path"
binary="$app_path/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app_path/Contents/Info.plist")"
export NAULT_SMOKE_APP="$app_path/Contents/Resources/app.asar"
export NAULT_EXPECT_REMOTE_POW=0
if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 || "${NAULT_MACOS_REMOTE_POW:-0}" = 1 ]]; then
  export NAULT_EXPECT_REMOTE_POW=1
fi
ELECTRON_RUN_AS_NODE=1 "$binary" -e '
  const fs = require("fs"), p = require("path"), app = process.env.NAULT_SMOKE_APP;
  if (process.arch !== "arm64") throw Error("Expected arm64 Electron");
  for (const f of ["dist/index.html", "desktop-app/dist/desktop-app.js", "desktop-app/dist/preload.js", "desktop-app/dist/lib/wallet-permissions.js", "desktop-app/dist/lib/web-hid.js"]) {
    if (!fs.existsSync(p.join(app, f))) throw Error("Missing " + f);
  }
  const html = fs.readFileSync(p.join(app, "dist/index.html"), "utf8");
  if (process.env.NAULT_EXPECT_REMOTE_POW === "1") {
    if (!/name="nault-pow-mode"\s+content="remote-only"/.test(html) || html.includes("assets/lib/pow/")) throw Error("Remote-only PoW index required");
    for (const asset of ["dist/assets/lib/pow", "dist/assets/lib/cpupow.js", "dist/pow.wasm"]) {
      if (fs.existsSync(p.join(app, asset))) throw Error("Unexpected local PoW asset: " + asset);
    }
  }
  const manifest = JSON.parse(fs.readFileSync(p.join(app, "package.json"), "utf8"));
  if (manifest.name !== "nault") throw Error("Expected release app identity");
  const req = require("module").createRequire(p.join(app, "package.json"));
  req("node-hid"); req("usb"); req("@ledgerhq/hw-transport-node-hid-noevents");
  console.log("ARM64 Electron", process.versions.electron, "native modules OK");
'
ditto -x -k "$out/$base.zip" "$tmp/zip"
verify_bundle "$tmp/zip/Nault.app"
hdiutil attach "$out/$base.dmg" -readonly -nobrowse -mountpoint "$mnt"
mounted=1
verify_bundle "$mnt/Nault.app" 0
# Same signed application in all three locations; the DMG carries its outer ticket.
cdhash() { codesign -d --verbose=4 "$1" 2>&1 | grep '^CDHash='; }
app_hash="$(cdhash "$app_path")"
zip_hash="$(cdhash "$tmp/zip/Nault.app")"
dmg_hash="$(cdhash "$mnt/Nault.app")"
test -n "$app_hash"
test "$app_hash" = "$zip_hash"
test "$app_hash" = "$dmg_hash"
hdiutil detach "$mnt"
mounted=0
if [[ "${NAULT_MACOS_SIGN_ONLY:-0}" = 1 ]]; then
  echo 'PASS: signed candidate only; notarization still required; DO NOT DISTRIBUTE'
else
  echo 'PASS: macOS ARM64 DMG and ZIP, verified signatures, no updater feed'
fi

