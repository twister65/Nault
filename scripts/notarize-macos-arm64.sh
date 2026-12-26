#!/usr/bin/env bash
# Submit once, retain the receipt, then resume on the same workflow run.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="$1"
test "$#" -eq 1
test "$(uname -m)" = arm64
: "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}"
: "${APPLE_API_KEY:?}" "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER:?}"
test -s "$APPLE_API_KEY"
out="$PWD/desktop-app/build-macos-arm64"
version="$(node -p "require('./package.json').version")"
base="Nault-macOS-${version}-arm64-experimental"
dmg="$out/$base.dmg"
zip="$out/$base.zip"
test -s "$dmg"
test -s "$zip"
# The receipt binds the submission to the exact candidate bytes and workflow run.
NOTARY_DMG_SHA="$(shasum -a 256 "$dmg" | cut -d ' ' -f1)"
NOTARY_ZIP_SHA="$(shasum -a 256 "$zip" | cut -d ' ' -f1)"
[[ "$NOTARY_DMG_SHA" =~ ^[0-9a-f]{64}$ && "$NOTARY_ZIP_SHA" =~ ^[0-9a-f]{64}$ ]]
export NOTARY_DMG_SHA NOTARY_ZIP_SHA
auth=(--key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
if [[ "$mode" = submit ]]; then
  echo '=== Submit signed DMG to Apple (without waiting) ==='
  response="$(xcrun notarytool submit "$dmg" "${auth[@]}" --output-format json)"
  printf '%s\n' "$response" | node -e '
    const fs = require("node:fs");
    const result = JSON.parse(fs.readFileSync(0, "utf8"));
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(result.id)) throw Error("Missing Apple submission ID");
    const receipt = {id: result.id, commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID,
      dmgSHA256: process.env.NOTARY_DMG_SHA, zipSHA256: process.env.NOTARY_ZIP_SHA};
    fs.writeFileSync("notary-receipt.json", JSON.stringify(receipt, null, 2) + "\n", {flag: "wx"});
    console.log("Apple submission ID:", receipt.id);
  '
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf 'Apple submission ID: %s\n' "$(node -p "require('./notary-receipt.json').id")" >> "$GITHUB_STEP_SUMMARY"
  fi
elif [[ "$mode" = finalize ]]; then
  id="$(node -e '
    const r = require("./notary-receipt.json");
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(r.id) ||
        r.commit !== process.env.GITHUB_SHA || r.run !== process.env.GITHUB_RUN_ID ||
        r.dmgSHA256 !== process.env.NOTARY_DMG_SHA || r.zipSHA256 !== process.env.NOTARY_ZIP_SHA)
      throw Error("Notary receipt does not match this workflow and signed candidate");
    console.log(r.id);
  ')"
  echo "=== Check Apple submission $id ==="
  # Bound each attempt; re-run the failed job later without re-submitting.
  for ((attempt=1; attempt<=30; attempt++)); do
    response="$(xcrun notarytool info "$id" "${auth[@]}" --output-format json)"
    status="$(printf '%s' "$response" | node -e '
      const r=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
      if (r.id !== process.argv[1] || typeof r.status !== "string") throw Error("Unexpected Apple response");
      console.log(r.status);
    ' "$id")"
    echo "Apple status ($attempt/30): $status"
    case "$status" in
      Accepted) break ;;
      'In Progress') if [[ "$attempt" -lt 30 ]]; then sleep 60; fi ;;
      *)
        xcrun notarytool log "$id" "${auth[@]}" || true
        echo 'Apple did not accept the candidate; do not distribute.' >&2
        exit 1 ;;
    esac
  done
  if [[ "$status" != Accepted ]]; then
    echo 'Apple still processing. Re-run failed jobs on this run later; do not rebuild or resubmit.' >&2
    exit 1
  fi
  xcrun notarytool log "$id" "${auth[@]}"
  echo '=== Staple DMG and the matching app, then recreate ZIP ==='
  xcrun stapler staple "$dmg"
  xcrun stapler validate "$dmg"
  mkdir -p "$out/mac-arm64"
  test ! -e "$out/mac-arm64/Nault.app"
  ditto -x -k "$zip" "$out/mac-arm64"
  app="$out/mac-arm64/Nault.app"
  codesign --verify --deep --strict "$app"
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  # A ZIP cannot itself be stapled: archive the stapled app without re-signing.
  ditto -c -k --sequesterRsrc --keepParent "$app" "$out/stapled.zip.tmp"
  mv "$out/stapled.zip.tmp" "$zip"
else
  echo 'Usage: notarize-macos-arm64.sh submit|finalize' >&2
  exit 2
fi
