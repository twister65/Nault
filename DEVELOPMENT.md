# Nault Development

This guide applies to the [twister65/Nault](https://github.com/twister65/Nault) fork. For installation and supported platforms, see [README.md](README.md).

## Application structure

- `src/app/`: Angular wallet UI, account management, client-side signing, Ledger transports, Nano RPC/WebSocket integration and proof-of-work coordination.
- `src/assets/i18n/`: translation dictionaries for all 14 supported languages.
- `desktop-app/`: Electron main process, preload, native Ledger integration and desktop packaging.
- `ngsw-config.json`: Angular service worker configuration for the production web/PWA build.
- `scripts/`, `e2e/` and `.github/workflows/`: build tooling, regression tests, Playwright tests and CI/release automation.

Wallet seeds and private keys remain client-side. Nano/RsNano nodes provide network access through RPC and WebSocket; proof of work may be local or delegated to a configured provider. The optional Web Push backend monitors public accounts only and must never sign transactions or hold wallet secrets.

## Development prerequisites

The checked-in [package.json](package.json) and [package-lock.json](package-lock.json) are the source of truth for dependency versions. At the time of this update, the branch uses Angular framework and CLI 22.3.x, TypeScript 6.0.x and Electron 45.5.0.

- Use Node.js **24.22.1** and npm **12.2.3**, matching Debian-salon, current build/validation CI and the Docker build stage. These are build-host versions, not the Node.js version embedded in Electron.
- Git and a Chrome/Chromium installation for browser tests.
- Native C/C++ build tools for Ledger USB/HID dependencies and desktop packaging. On Debian/Ubuntu:

```bash
sudo apt update
sudo apt install build-essential python3 pkg-config libudev-dev libusb-1.0-0-dev
```

On Windows, install the appropriate Visual Studio C++ build tools and Python if native dependencies need compilation. Follow the current CI workflows for platform-specific requirements.

The Angular CLI is installed locally by npm; a global CLI installation is not required. Use the npm scripts or `npx ng` to avoid version mismatches.

## Getting started

Clone the fork, then create or switch to the branch you intend to work on:

```bash
git clone https://github.com/twister65/Nault.git
cd Nault
git switch master
node --version # v24.22.1
npm --version # 12.2.3
node --test scripts/test-npm-install-policy.test.cjs
npm ci --legacy-peer-deps --strict-allow-scripts --include=optional --no-audit --no-fund
```

For an existing feature branch, switch to that branch before running npm ci. Use the committed lockfile and the same installation flags as CI. Do not regenerate the lockfile or run automatic dependency upgrades as part of an unrelated change.

Run the wallet in development mode:

```bash
npm run wallet:dev
```

Use the HTTPS development server when testing browser features that require a secure context, including compatible Ledger transports:

```bash
npm run wallet:dev-ssl
```

Trust a development certificate only in your controlled test environment. Do not disable browser security checks or reuse production wallet seeds for development. VS Code's JavaScript debugger can be used with the browser or Electron.

## npm 12 compatibility

Node.js 24.22.1 and npm 12.2.3 are the reference toolchain for
current CI, release packaging (Linux, Windows and macOS ARM64), GitHub Pages,
Docker and Debian-salon. The shared [CI toolchain action](.github/actions/setup-nault-toolchain/action.yml)
installs npm in an isolated runner directory and checks both versions before use.

npm 12 requires Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` and blocks
dependency install scripts by default. Nault declares `allowScripts` in
`package.json`: native USB/HID modules, Angular/esbuild and optional native
build dependencies are approved only for their locked versions. The
`core-js` postinstall funding message is deliberately denied.

To validate npm 12 without replacing the system npm, from a clean checkout
on a Linux lab machine with the native prerequisites installed:

```bash
test "$(node -v)" = v24.22.1
npm12_dir="$(mktemp -d)"
npm install --prefix "$npm12_dir" --ignore-scripts --no-audit --no-fund npm@12.2.3
export PATH="$npm12_dir/node_modules/.bin:$PATH"
test "$(npm -v)" = 12.2.3
node --test scripts/test-npm-install-policy.test.cjs
npm ci --legacy-peer-deps --strict-allow-scripts --include=optional --no-audit --no-fund
npm run wallet:build
npm run desktop:build
node scripts/test-ledger-bluetooth.js
git diff --exit-code -- package.json package-lock.json
```

Exit the lab shell and remove the temporary npm directory when finished.
The Debian-salon deployment was validated on this toolchain following PR #180. Use separate test wallets/profiles; verify Nano S Plus USB and Nano X USB
and Bluetooth, including disconnect/reconnect, before promotion.

When a dependency with an install script changes, review the script and its
locked registry identity/integrity before updating its exact approval. Use
`npm install-scripts ls` to investigate unreviewed scripts under npm 12, and
`npm install-scripts approve <package>` only after review. Do not use blanket
approvals, `--dangerously-allow-all-scripts` or `--ignore-scripts` to bypass a
failed Nault installation. The dedicated npm 12 workflow validates Linux and
Windows builds without publishing releases.

Script-free metadata parsing, dependency inventory and lockfile-only maintenance
retain explicit `--ignore-scripts`; they do not compile or package the wallet.
The Angular 21 validation/inventory and historical Angular 22 dependency-repair,
migration-sandbox and Playwright-migration workflows retain their original
baseline toolchains. They are not current production build paths and must not
be used to install the master lockfile.
The Vercel deployment workflow calls a remote build API and does not run Node/npm
on the GitHub runner. Its web-only build selects managed Node.js 24.x (>=24.15.0)
and explicitly installs npm 12.2.3. The exact Node patch is managed by Vercel;
third-party install scripts remain disabled and only the reviewed repository
compatibility patches run. See [Vercel staging CI](docs/vercel-staging-ci.md).

## Production web and PWA build

```bash
npm run wallet:build
```

The output is written to `dist/`. This build embeds the release version and Git revision and generates the Angular service worker assets. Do not replace the revision at runtime with the moving HEAD of a branch.

For realistic PWA testing, serve the complete production output from a trusted HTTPS test origin (or localhost for local service worker tests), with SPA fallback routing and correct service worker/manifest delivery. Install the PWA from that origin. The ordinary development server is not a substitute for testing the production service worker, offline cache, Web Push or update activation.

Use separate staging and production origins, browser profiles, test wallets and backend credentials. Verify the served build and service worker assets after deployment. See [Vercel staging CI](docs/vercel-staging-ci.md).

## Electron desktop development and packaging

Build the desktop renderer and compile the main/preload process:

```bash
npm run desktop:build
```

Run the desktop wallet locally:

```bash
npm run desktop:dev
```

The development command recompiles the Electron main/preload code; rebuild the desktop renderer after changing Angular code.

Package an already built desktop application without publishing:

```bash
npm run desktop:local
```

Or build and package in one command:

```bash
npm run desktop:build-local
```

Packages are written to `desktop-app/build/`. The supported desktop release targets for this fork are Windows (NSIS) and Linux (AppImage, DEB, RPM and Pacman). Build and validate native packages on suitable platform runners; packaging on one OS does not establish runtime compatibility on another.

Native macOS release packages are no longer published by this fork. Use the Chrome PWA on macOS as described in the README. The legacy all-platform desktop build command is not part of the current npm scripts.

Keep Electron context isolation, sandboxing and the restricted preload/IPC boundary intact. Do not disable those protections to work around a test failure.

See [desktop preload and IPC](docs/desktop-preload-ipc.md), [Linux packaging](docs/linux-packaging.md), [Ledger Bluetooth on Linux](docs/ledger-bluetooth-linux.md) and [Ledger Bluetooth on Windows](docs/ledger-bluetooth-windows.md).

## Automated tests and code quality

Run Angular unit tests (Vitest / Chromium):

```bash
npm test
```

For a single headless run:

```bash
npm test -- --watch=false --browsers=chromiumHeadless --progress=false
```

Install the Playwright Chromium browser once with `npx --no-install playwright install chromium` (on Linux CI, add `--with-deps`). Vitest runs the Angular suite in a real Chromium browser. Keep the existing Node.js regression scripts and separate Playwright E2E tests.

Run the Playwright end-to-end tests:

```bash
npx playwright install chromium
npm run e2e
```

Playwright starts the local Angular development server automatically, or reuses a running server outside CI. The existing tests are browser smoke/regression tests, not substitutes for physical Ledger or installed-PWA validation. Protractor is no longer used.

Run linting, translation and build checks:

```bash
npm run lint
npm run lint:flat
npm run test:i18n
npm run test:build-info
npm run wallet:build
npm run desktop:build
npm run test:ledger-bluetooth
```

Run the security and cryptographic compatibility regression suite:

```bash
npm run test:nano-crypto-compat
npm run test:electron-updater-security
npm run test:semver-security
npm run test:tar-fs-security
npm run test:lodash-security
npm run test:socketio-security
npm run test:dev-tool-security
```

Review [Nault regression checks](.github/workflows/pr-regression.yml), [Angular 22 validation](.github/workflows/angular-22-validation.yml), dependency audit, CodeQL and the [merge gate](.github/workflows/merge-gate.yml) for the full CI requirements. Do not bypass failing checks or treat a successful build as a security audit.

## Optional PWA Web Push notifications

The frontend supports three independent opt-ins in Display Settings:

- Incoming transactions: a confirmed send makes Nano receivable by a monitored account.
- Outgoing transactions: a confirmed send from a monitored account, including another device's transactions. An alert is not proof of unauthorized activity and cannot reverse a transfer.
- PWA updates: a newly deployed and verified build on the subscribed origin, including for users with no configured wallet.

All preferences share one browser PushSubscription. Notification permission alone never enrolls the user. Transaction amounts are hidden by default and require an explicit choice to display them. Ordinary browser tabs and Electron are not new-enrollment targets.

The Angular implementation is in [receivable-push.service.ts](src/app/services/receivable-push.service.ts); it reuses the production Angular service worker and SwPush. The existing SwUpdate workflow remains responsible for safe update activation, including Ledger signing safeguards.

### Backend and deployment

See [Web Push backend design and API contract](docs/pwa-receivable-web-push-backend.md) for the same-origin API, subscription lifecycle, privacy, confirmation reconciliation, delivery and deployment hook requirements.

The backend is optional and separate from the Angular/Electron source tree. The Debian test deployment uses a Python service, SQLite, VAPID and local RsNano RPC/WebSocket access. Retain SQLite for the tested setup; assess measured workload before considering a database migration. The frontend PR does not contain the separately installed backend source or its server configuration; the linked design document is not proof of a reproducible backend installation.

Expose only the required public routes through the PWA HTTPS origin:

- `GET /api/push/config`
- `POST /api/push/subscriptions`
- `PUT /api/push/subscriptions/{id}`
- `DELETE /api/push/subscriptions/{id}`

Keep backend health/internal endpoints, the deployment hook and native node ports private. Use a separate unprivileged service, protect VAPID private keys and management credentials, validate push endpoints and use encrypted Web Push with provider-specific VAPID audiences. Do not log subscription endpoints, keys, tokens or account-to-device associations. No seed, private key, Ledger secret, vault credential or PoW API key may be sent to this backend.

Without an available and enabled backend, the frontend must remain usable and report notifications as unavailable. Do not enable production subscriptions merely because the frontend builds successfully. Announce PWA updates only after verifying the served build on the matching origin; do not announce a Git tag, failed deployment or rollback as a new release.

### Functional validation

Run the focused frontend tests:

```bash
npm test -- --include=src/app/services/receivable-push.service.spec.ts --include=src/app/components/configure-app/configure-app.component.spec.ts --include=src/app/services/wallet.service.spec.ts --watch=false --browsers=chromiumHeadless --progress=false
npm run test:i18n
```

On an installed staging PWA, use low-value test accounts and verify:

- First launch without automatic permission prompts; allow, deny, dismiss and re-enable notifications through the app/browser/OS settings.
- Incoming and outgoing alerts independently, including locked wallet, disconnected Ledger, external device sends, confirmed versus unconfirmed blocks, and duplicate suppression.
- Amounts hidden by default, explicit amount display, translations and localized Nano currency formatting.
- Update-only subscriptions without a wallet, verified deployment baseline, repeat deployment events, failed deployment, rollback and safe activation.
- Account changes, wallet deletion, preservation of update-only preferences, full revocation, backend outage, service restart and RPC/WebSocket reconnection.
- PWA closed, device locked, offline/reconnect, notification tap routing and battery-saving or Do Not Disturb behavior. OS and browser background policies can delay or suppress notifications; in particular, Windows Firefox delivery while the PWA is closed is not reliable in the observed setup. Do not claim a guaranteed background delivery time.

### Platform validation status (29 November 2026)

Updated on 30 November 2026 with the reported iPhone and Android lock-screen observations.

| Platform | PWA / Ledger | Web Push |
| --- | --- | --- |
| Android / Chrome | Installed PWA; Ledger Nano X via Web Bluetooth on compatible devices | Incoming, outgoing and update alerts functionally tested (Google FCM); delivery timing depends on OS settings |
| Android / Firefox | Installed PWA; no supported Ledger transport | Incoming, outgoing and update alerts functionally tested (Mozilla Autopush); notification taps may open a browser tab |
| ChromeOS / Chrome | Installed PWA | Incoming, outgoing and update alerts functionally tested |
| macOS / Chrome | Intel MacBook Air, macOS Sequoia 15.8.3: wallet, Nano transactions, remote PoW, Nano S Plus USB and Nano X Bluetooth tested | Not tested on real devices |
| iOS / iPadOS | Home Screen PWA via Safari or compatible Chrome; no Ledger support | Incoming alert tested on an iPhone: audible while locked and visible after unlocking; PWA update and notification setup guide observed. Outgoing and PWA-update push alerts, iPadOS and macOS delivery remain unverified (iOS/iPadOS 16.4+ required). |
| Ubuntu / Chrome | Installed PWA | Incoming, outgoing and update alerts functionally tested (FCM) |
| Windows 11 / Edge | Installed PWA | Incoming, outgoing and update alerts functionally tested (WNS); tap opens installed PWA |
| Windows 11 / Firefox | Installed PWA | Incoming, outgoing and update alerts observed (Autopush); intermittent with PWA closed, delivered when opened; tap may open browser instead of standalone window |
| Windows 11 / Chrome | Installed PWA | Incoming alerts tested (FCM); outgoing and update alerts not yet tested |
| Windows / Linux Electron | Supported desktop release targets | PWA Web Push not applicable |

On the tested Android phone and iPhone, an incoming alert was audible while the device was locked and visible after unlocking; lock-screen visual presentation was not observed. Browser/OS notification settings, privacy and power management can affect presentation. A PWA cannot force the screen to light up or a lock-screen banner to appear. The iPhone test did not cover outgoing or release push alerts; a successful PWA update is not evidence of delivery of a release notification.

Apple Silicon has not been hardware-tested. The macOS wallet tests predate the Web Push rollout. Do not infer notification support from PWA installation, API detection or a successful provider unit test. The platform status above records reported functional tests, not a guarantee that every validation case has passed.

## Adding components, services and translations

Use the local Angular CLI, for example:

```bash
npx ng generate component components/component-name
npx ng generate service services/service-name
```

Follow nearby components and services for standalone/module integration, dependency injection, style and test conventions. For user-visible text, update every supported translation dictionary and run `npm run test:i18n`. Keep accessibility, responsive layouts, and PWA/Desktop parity in mind.

## Contribution and release workflow

1. Create an isolated branch from the intended base. Keep changes focused and include regression tests and documentation where appropriate.
2. Open a pull request, review security implications, and complete the applicable CI and real-device validation before merging.
3. Only maintainers should prepare releases after explicit approval. Confirm that the intended commit and package/lockfile versions agree and that the release tag is new. If a version bump is required, use the appropriate `npm version` operation on the approved release branch; do not bump a version already prepared for release.
4. Push the approved release commit and its matching tag (example only, replace the version):

```bash
git push origin master
git push origin vX.Y.Z
```

The [Electron App Release workflow](.github/workflows/electron_hash.yml) builds Windows and Linux packages, checks updater metadata and package installation, verifies provenance and prepares a draft GitHub release. Review the draft, checksums, updater feeds, release notes and CI results before publishing. Provenance and checksums do not replace Windows Authenticode signing.

GitHub Actions uses the repository's `GITHUB_TOKEN` with explicit workflow permissions where appropriate. Do not replace every token with a broad personal access token. Fork maintainers must configure their own workflow permissions and any required deployment secrets; never commit secrets. Docker CI validates the image, but publishing to the upstream Docker Hub repository is restricted to the upstream project.

The master Vercel staging-production workflow and the separately managed Apache PWA deployment have different purposes. A successful CI run, draft release or tag does not by itself verify a live deployment. Verify each deployment independently and retain a tested rollback path.

See also [CONTRIBUTING.md](CONTRIBUTING.md) and [README.md](README.md).
