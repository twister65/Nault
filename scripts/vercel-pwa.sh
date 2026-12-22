#!/usr/bin/env bash
# Vercel manages Node's patch releases; pin npm separately for each build phase.
# This is a web-only install: do not run any dependency lifecycle scripts.
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  install|build) phase="$1" ;;
  *) echo 'Usage: bash scripts/vercel-pwa.sh install|build' >&2; exit 2 ;;
esac
if [[ "$#" != 1 ]]; then
  echo 'Expected exactly one Vercel build phase.' >&2
  exit 2
fi

node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major !== 24 || minor < 15) {
    throw new Error("Vercel requires Node.js 24.x (>=24.15.0); found " + process.version);
  }
'
echo "Vercel PWA $phase: Node.js $(node --version)"

# The platform npm may be older than npm 12. Install the exact CLI into a
# temporary directory outside node_modules, which npm ci clears. Install and
# build commands are separate; neither relies on the other's temporary files.
tool_dir="$(mktemp -d)"
trap 'rm -rf -- "$tool_dir"' EXIT
(
  cd "$tool_dir"
  npm install --prefix "$tool_dir" --ignore-scripts --no-audit --no-fund npm@12.2.3
)
export PATH="$tool_dir/node_modules/.bin:$PATH"
test "$(npm --version)" = "12.2.3"
echo "Vercel PWA $phase: npm $(npm --version)"

if [[ "$phase" == install ]]; then
  node --test scripts/test-npm-install-policy.test.cjs
  npm ci --ignore-scripts --legacy-peer-deps --include=dev --include=optional --no-audit --no-fund
  # Only these reviewed repository scripts may prepare the installed tree.
  # Never enable native USB/HID or other third-party install scripts on Vercel.
  node scripts/prepare-glob-compat.cjs
  node scripts/prepare-nanocurrency-web-compat.cjs
else
  # Fail on missing or unexpected dependency contents, even with cached installs.
  node scripts/prepare-glob-compat.cjs
  node scripts/prepare-nanocurrency-web-compat.cjs
  node --test scripts/test-nanocurrency-web-compat.test.cjs
  npm --ignore-scripts run wallet:build
  node --test scripts/test-service-worker-config.test.cjs
fi
