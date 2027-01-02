# Android test APK — Nault (Chrome Trusted Web Activity)

This is a **test-only APK launcher**, not a standalone/offline Angular Android application.
Android Chrome renders a deployed HTTPS instance of Nault. The launcher has a separate
package ID (`cc.nault.android.testing`) and no wallet storage or secret signing keys.
The build neither deploys nor publishes a website.

## Why a TWA instead of Capacitor WebView?

The Ledger Nano X tests require **Web Bluetooth**, which Chrome supports on Android.
Android WebView does not provide Nault's current Web Bluetooth transport automatically.
A TWA uses the installed Android browser engine and preserves the website's origin,
permission prompts, and browser storage. USB/WebHID on Android is **not supported by
this launcher**; validate Ledger Nano X BLE only, before considering transactions.

The TWA is full-screen only when the web origin serves an Android Digital Asset
Links file (`/.well-known/assetlinks.json`) matching the package and signing
certificate. **Without it, Chrome displays a Custom Tab with an address bar**.
That fallback is intentional and suitable for the initial BLE tests. Do not claim
full-screen trust or production readiness with an unverified origin.

## GitHub Actions: produce an APK

1. Deploy the exact Nault source revision you want to test to an **HTTPS** site
   under your control (for example, a protected Vercel deployment). Confirm the
   site works directly in Chrome on Android. Never point a test APK at an
   untrusted site or assume `nault.cc` runs the fork.
2. In **Actions → Android APK (Chrome TWA test) → Run workflow**, choose the
   branch and supply `pwa_url` (for example, `https://your-preview.example/`).
   `workflow_dispatch` becomes available in the UI when the workflow exists on
   the repository default branch. Before merge, pushes to
   `feature/android-apk-twa` also run a build.
3. Download `nault-android-twa-icon-upgrade-<run>` under **Artifacts**.
   It contains `01-baseline.apk`, `02-upgrade.apk`, `SHA256SUMS`, and a candidate
   `assetlinks.json` for exactly that run's debug certificate. Check the URL
   in the job summary. The default is the dedicated #205 preview
   `https://nault-tablet-css-test.vercel.app/`, not the upstream or production wallet.
   A configured `NAULT_ANDROID_TEST_URL` overrides it; verify the exact target.
4. Verify the checksums (`sha256sum -c SHA256SUMS` on Linux). Install only the
   baseline APK from this run. Both APKs have the same test package and signer.
   If a previous, independently signed **test-only** package is installed, an
   initial uninstall of that test package may be necessary; use disposable
   wallet data and verify recovery first. Never remove the production PWA.
5. Launch baseline, pin its old test N icon on the Android Home Screen, and
   record the app drawer and Home Screen. Install `02-upgrade.apk` **over it**;
   Android should offer an update (versionCode 1 to 2). Do not clear any data
   or uninstall between steps. Recheck both launcher surfaces and restart.
   The new icon is the approved shield/tornado PNG bundled in the second APK.
   A pass confirms a native APK icon update, not a WebAPK icon refresh.
6. Without changing the test website, verify its origin and normal operation.
   Fullscreen TWA verification is separate: the exact test certificate in
   `assetlinks.json` must be served from the test site's
   `/.well-known/assetlinks.json`. Do not deploy this debug trust to production;
   the CI workflow does not deploy it anywhere. Without DAL, this test uses
   Custom Tabs and demonstrates the native icon upgrade only.

## Local build (Ubuntu with Android SDK)

Requires JDK 17, Gradle 8.13, Android SDK platform 36 and build-tools 36.0.0.
No npm install, Angular rebuild or release keystore is needed.

```bash
gradle -p android :app:assembleBaselineDebug :app:assembleUpgradeDebug --no-daemon -PnaultUrl='https://nault-tablet-css-test.vercel.app/'
adb install android/app/build/outputs/apk/baseline/debug/app-baseline-debug.apk
# After pinning and inspecting the original icon:
adb install -r android/app/build/outputs/apk/upgrade/debug/app-upgrade-debug.apk
```

Use the same debug key and machine for both builds, or the two artifacts from
one CI run. A different CI run has a different ephemeral signing key.

## Minimum safe validation

1. Launch **Nault Android Test** and verify the exact HTTPS origin. Authenticate
   in Chrome if the preview is protected. In fallback mode, the address bar
   makes the origin visible.
2. Start with a watch-only wallet or existing hardware-backed account. **Never
   type a Ledger recovery phrase into Nault or an Android browser.**
3. Enable Bluetooth on the Nano X, unlock it, open the Nano app. In Nault, choose
   Ledger via Bluetooth. Verify the Nano address directly on the Ledger screen.
4. Check RPC/WebSocket connectivity and reconnect behavior. Do not send funds
   until the complete transaction flow is independently validated on a test account.
5. Record Android version, Chrome version, website commit/URL and relevant errors,
   **never secrets, raw APDUs, private keys or seed words**.

## Production and scope

A production APK needs a stable release-signing key, managed release process,
verified Digital Asset Links, a controlled HTTPS origin and mobile security review.
Do **not** ship this debug APK to Google Play or represent it as an offline vault.
The current Angular and Electron sources are unaffected; this workflow packages whichever
already-deployed web version is supplied, not the working-tree Angular bundle.

## Google Play feasibility — 31 December 2026 (preliminary, no submission)

### Eligibility and distribution

- Google Play explicitly provides a non-custodial software wallet declaration
  option (policy updated October 2026). Declare the wallet accurately; do not
  claim a crypto exchange or a license that is not held. Confirm the option
  in the actual Play Console per selected country and keep supporting evidence.
- Google requires an Organization developer account for cryptocurrency software
  wallets, normally with a D-U-N-S number and verified organization details.
  The maintainer's individual Apple account does not satisfy this requirement.
  Confirm an eligible, genuine legal structure with Google before opening an
  account or committing to distribution. Free/open-source status does not waive it.
- EU MiCA recital 83 excludes non-custodial wallet software providers in principle.
  Confirm the actual activities against Article 3 and applicable local law,
  including user-signed block submission via RPC, remote PoW, Web Push and any
  third-party integrations; have qualified counsel or the competent authority
  verify scope before publication. No claim of regulatory authorization.
- Country availability and language choice are independent. Screen every
  intended Play country/region; begin with eligible jurisdictions only. Keep
  mainland China distribution and its separate stores out of this project.
  Proposed language strategy: general Simplified and Traditional Chinese
  (zh-Hans / zh-Hant), with compatibility mappings from existing zh-CN / zh-HK;
  implement separately with translation review and preference migration.
- Approve #202 legal/privacy documentation and publisher identity first.
  Publish a publicly accessible, app-specific privacy policy and complete
  Play Data safety, financial features, content rating, app access and all
  applicable country disclosures. Include server logs, IPs, RPC, Web Push,
  data retention, third-party services and deletion/unsubscribe flows as applicable.

### Technical production gates (not implemented by this test APK)

- Prefer a verified Trusted Web Activity on the official controlled HTTPS
  production origin. No arbitrary URL, upstream nault.cc, or preview origin
  in a distributable release. Do not equate TWA with a standalone offline app.
- Choose an enduring production package identity (not cc.nault.android.testing)
  and approved Nault by Twister name/icons. Build a release Android App Bundle
  (AAB), not a debug APK; target API 36 or newer as required since August 2026.
  Retain debug test builds separately. Recheck SDK/Gradle/browser-helper versions
  and permissions before production.
- Enroll in Play App Signing; secure the separate upload key outside Git; serve
  /.well-known/assetlinks.json with the production package and actual Play app
  signing certificate fingerprint(s), not merely the upload key. Verify trust
  on Play-installed devices. Decide whether independent APK distribution should
  use a compatible signing identity before choosing keys.
- Prove Android phone/tablet TWA compatibility: Ledger Nano X BLE pairing and
  reconnect, hardware address verification and test transactions; Nano S Plus
  USB/WebHID unverified and not promised. Test QR camera, passkeys/biometrics,
  notifications after background/termination, service-worker offline and update
  behavior, browser-provider fallback, Android 16 layout and accessibility.
  Verify existing PWA/browser origin storage behavior and recovery without
  clearing data, including updates from Play, uninstall and reinstall on a
  disposable wallet. Do not promise migration continuity until tested.
- Audit local Nano transaction Proof of Work versus Google's prohibition of
  on-device cryptocurrency mining; Nano PoW is anti-spam, not a mining reward.
  Obtain Google's review if needed; consider remote-only PoW for the Play
  distribution if a distinct compliant configuration is required, without
  disabling local PoW in the existing browser PWA. No change in this PR.
- Internal/closed testing with disposable wallets and explicit release approval
  before public availability. Existing Android prototype cannot be uploaded as
  production. No publishing or production endpoint changes authorized here.

Official references (checked 31 December 2026):
- [Google Play crypto wallet policy](https://support.google.com/googleplay/android-developer/answer/16329703)
- [Play Console account requirements](https://support.google.com/googleplay/android-developer/answer/10788890)
- [Organization registration](https://support.google.com/googleplay/android-developer/answer/13634885)
- [MiCA regulation (EU) 2023/1114](https://eur-lex.europa.eu/eli/reg/2023/1114/oj)
- [Android Trusted Web Activities](https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities)
- [Target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
- [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)
- [Review and privacy policy](https://support.google.com/googleplay/android-developer/answer/9859455)


## Maintainer distribution decision — 31 December 2026

No company formation or Google Play / Apple App Store publication is planned
at this stage. Distribution remains GitHub and Docker for technical users;
the Google Play study above is retained only for future reference. This
prototype is a local sideload test, not a published release. #202's publication
scope and legal release gate remain unchanged.
