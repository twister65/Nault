#!/usr/bin/env bash
# Offline orchestration regression: no Apple network, signing or real binaries.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/scripts" "$tmp/bin" "$tmp/desktop-app/build-macos-arm64"
cp "$root/scripts/notarize-macos-arm64.sh" "$tmp/scripts/"
cd "$tmp"
printf '%s\n' '{"version":"1.0.0"}' > package.json
out=desktop-app/build-macos-arm64
base=Nault-macOS-1.0.0-arm64-experimental
printf 'signed dmg' > "$out/$base.dmg"
printf 'signed zip' > "$out/$base.zip"
touch key.p8
printf 'fake key' > key.p8
export APPLE_API_KEY="$tmp/key.p8" APPLE_API_KEY_ID=dummy APPLE_API_ISSUER=dummy
export GITHUB_SHA=fakecommit GITHUB_RUN_ID=123
unset GITHUB_STEP_SUMMARY
export MOCK_LOG="$tmp/calls" MOCK_ID=12345678-1234-4abc-8def-123456789abc
export MOCK_STATUS='In Progress'
export PATH="$tmp/bin:$PATH"
cat > bin/uname <<'EOF'
#!/usr/bin/env bash
echo arm64
EOF
cat > bin/xcrun <<'EOF'
#!/usr/bin/env bash
echo "$1 $2" >> "$MOCK_LOG"
case "$1 $2" in
  'notarytool submit') printf '{"id":"%s"}\n' "$MOCK_ID" ;;
  'notarytool info') printf '{"id":"%s","status":"%s"}\n' "$MOCK_ID" "$MOCK_STATUS" ;;
  'notarytool log'|'stapler staple'|'stapler validate') ;;
  *) exit 99 ;;
esac
EOF
cat > bin/sleep <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat > bin/codesign <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat > bin/ditto <<'EOF'
#!/usr/bin/env bash
case "$1" in
  -x) mkdir -p "$4/Nault.app" ;;
  -c) printf 'stapled zip' > "$6" ;;
  *) exit 99 ;;
esac
EOF
chmod +x bin/*
bash scripts/notarize-macos-arm64.sh submit
test -s notary-receipt.json
expect_failure() {
  if bash scripts/notarize-macos-arm64.sh finalize; then
    echo 'Unexpected successful finalization' >&2
    exit 1
  fi
}
expect_failure
test "$(grep -c '^notarytool info$' "$MOCK_LOG")" = 30
if grep -q '^stapler' "$MOCK_LOG"; then echo 'Unexpected stapling' >&2; exit 1; fi
export MOCK_STATUS=Invalid
expect_failure
if grep -q '^stapler' "$MOCK_LOG"; then echo 'Unexpected stapling' >&2; exit 1; fi
export MOCK_STATUS=Accepted
export GITHUB_RUN_ID=wrong
expect_failure
export GITHUB_RUN_ID=123
printf 'changed' >> "$out/$base.zip"
expect_failure
printf 'signed zip' > "$out/$base.zip"
printf 'changed' >> "$out/$base.dmg"
expect_failure
printf 'signed dmg' > "$out/$base.dmg"
if grep -q '^stapler' "$MOCK_LOG"; then echo 'Unexpected stapling' >&2; exit 1; fi
bash scripts/notarize-macos-arm64.sh finalize
test "$(grep -c '^notarytool submit$' "$MOCK_LOG")" = 1
test "$(grep -c '^stapler staple$' "$MOCK_LOG")" = 2
test "$(cat "$out/$base.zip")" = 'stapled zip'
echo 'PASS: submit once, pending/invalid/tampered receipts fail closed, accepted resumes and staples'
