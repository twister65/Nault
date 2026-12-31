# Nault by Twister

![GitHub release (latest by date)](https://img.shields.io/github/v/release/twister65/Nault)
[![GitHub All Releases](https://img.shields.io/github/downloads/twister65/Nault/total)](https://github.com/twister65/Nault/releases/latest).

Nault by Twister is an independently maintained fork of [Nault](https://github.com/Nault/Nault). This fork aims to improve Nault's stability, security, and portability across operating systems and Nano/RsNano nodes. It also maintains and tests hardware wallet compatibility with Ledger Nano S Plus and Nano X devices.

It's a fully client-side signing wallet for sending and receiving [nano](https://github.com/nanocurrency/nano-node/) either directly in your browser at [twister32.changeip.org](https://twister32.changeip.org/) or with the Windows/Linux [desktop app](https://github.com/twister65/Nault/releases/latest).

Seamless integration with any nano compatible RPC backend/websocket and the aim to be more frequently maintained are some of the main features. Those together will greatly increase the stability, performance and uptime.

![Nault Screenshot](/src/assets/img/preview.png)
___

## Optional third-party Nano.to PoW API

This fork can use a user-provided Nano.to API key to request Nano proof of work.
The integration is optional and **compatible with Nault's MIT license**;
[Nano.to](https://rpc.nano.to/) is an independent third-party service and
has its own [privacy policy](https://rpc.nano.to/privacy) and
[terms of service](https://rpc.nano.to/terms).
Keys are encrypted locally in a separate WebCrypto vault and are decrypted only
after explicit unlock. An unlocked Nano.to key is transmitted **only** in the
HTTPS Authorization header for `work_generate` requests to
`https://rpc.nano.to/` — never as part of a wallet seed, signed transaction,
ordinary wallet RPC request, URL, QR backup or log. Other Nano RPC/PoW options
continue to work without a paid provider key.

Nault does not sell API keys or PoW credits. The macOS and Windows apps accept
only previously obtained Nano.to keys; they contain no key-acquisition link or
checkout. The PWA and Linux desktop retain a link to the independent service.
Use dedicated, revocable keys and review the provider's terms. See the
[PoW vault security design](docs/security/pow-api-key-vault.md).

## Legal and privacy information

Draft privacy and legal notices for v2.0.0 are available in all 14 supported languages; the selected application language is displayed in the About
screen and [source](src/assets/legal/notices.json). The
[release review checklist](docs/legal/release-review.md) records outstanding
publisher, data-processing, license and regulatory checks. Desktop builds
generate a third-party notice file and CycloneDX dependency inventory in
`dist/legal`; release packages include these files and the original MIT license.

## How To Use
Nault comes in different flavors to suit your needs.
#### Desktop App
Available for Windows/Linux – just head over to the [latest release](https://github.com/twister65/Nault/releases/latest) and download the version for your OS. Release notes group downloads by **Windows and Linux distribution**. GitHub's native Assets list cannot be manually grouped. Updater feeds (`latest*.yml`) retain their filenames.

If you want to verify the binary checksum there are plenty of apps to do this. One way is using a powershell or bash terminal:

* **Powershell:** `Get-FileHash -Path '.\Nault-Windows-Setup-x.x.x.exe' -Algorithm SHA256`
* **Bash:** `openssl sha256 Nault-Linux-Portable-x.x.x-x86_64.AppImage`

Then compare the output hash with the one listed in the corresponding checksums file that you download.

**Linux installation:** Starting with releases built after this packaging change, download the package for your distribution from GitHub Releases. Native packages install Nault into the application menu (GNOME, KDE, Cinnamon and XFCE), using the Nault icon:

- **Debian / Ubuntu / Linux Mint / Pop!_OS:** `sudo apt install ./Nault-Linux-Debian-Ubuntu-Mint-*.deb`
- **Fedora:** `sudo dnf install ./Nault-Linux-Fedora-openSUSE-*.rpm`
- **openSUSE:** `sudo zypper install ./03-Linux-*.rpm`
- **Arch Linux / Manjaro / EndeavourOS:** `sudo pacman -U ./Nault-Linux-Arch-Manjaro-*.pkg.tar.zst` (pacman packaging is beta; verify on the target distribution)
- **Other Linux distributions:** the portable `.AppImage` remains available; it does **not** automatically add a menu item. Use AppImageLauncher or a manual `.desktop` entry for integration.

Use the downloaded file's exact name if your shell does not expand the sample pattern. Native packages are updated by installing the next release package unless a package repository is configured; GitHub downloads alone do not set up an APT/DNF/Pacman repository. For verification and functional test guidance, see [Linux packaging](docs/linux-packaging.md).

#### macOS (Intel and Apple Silicon)

**Install Nault with Google Chrome.** This is the recommended way to use this fork on a Mac. You do not need a Nault DMG or a Gatekeeper exception. Experimental Desktop DMG and ZIP packages are available with new releases for **Apple Silicon (ARM64) only**. They are ad-hoc signed, not notarized, may be rejected by Gatekeeper, and have no automatic updates. Intel Desktop builds remain disabled. For development or testing, see the [local macOS ARM64 compilation guide](docs/ledger-usb-macos.md#local-apple-silicon-desktop-build). Safari does not support the USB and Bluetooth interfaces Nault uses for Ledger devices.

1. Install or update [Google Chrome for Mac](https://www.google.com/chrome/). Open a regular window in the Chrome profile you intend to use for Nault.
2. Open [https://twister32.changeip.org/](https://twister32.changeip.org/) and verify the address before setting up your wallet.
3. Click the **Install** icon in the address bar. If it is missing, open Chrome’s **⋮** menu and choose **Cast, save, and share → Install page as app…**. Confirm **Install**.
4. Open **Nault** in its own window. To keep it in the Dock, right-click its icon and select **Options → Keep in Dock**. You can also reopen it from `chrome://apps` in the same Chrome profile.

**Switching from another browser or a test DMG?** The Chrome PWA uses separate local storage. Verify your offline backup before removing an old installation or clearing site data. Never enter a Ledger recovery phrase into Nault.

- **Ledger:** Unlock the device, open the Nano app and select the Ledger connection in Nault. Connect a Nano S Plus with a USB data cable or enable Bluetooth on a Nano X. Choose the device in Chrome’s prompt and grant access. For Bluetooth, verify that the pairing codes match.
- **Touch ID:** For a password-protected software wallet, unlock it and go to **Manage Wallet → Unlock with device security → Enable device unlock**. Follow the prompts and keep your wallet password. Ledger wallets use the hardware device for approval.
- **Web Push:** In the installed app, open **Display Settings**, enable the alerts you want and allow notifications when prompted. If alerts do not appear, check **System Settings → Notifications** in macOS and the [Web Push requirements](#optional-pwa-notifications).

**Tested on Mac:** On a MacBook Neo (Apple Silicon), installation through Chrome worked without a Gatekeeper exception. Web Push, Touch ID for a software wallet and Ledger connectivity all worked. On an Intel MacBook Air running macOS Sequoia 15.8.3, tests in November 2026 covered Nano S Plus over USB (WebHID), Nano X over Bluetooth (pairing and reconnection), Nano transactions and remote proof of work. The Intel tests predated Web Push.

#### Web App
You can also use this Nault fork from any device on the web at [twister32.changeip.org](https://twister32.changeip.org/). Encrypted v2 wallet backup QR links created on this site point back to its own `/import-wallet` page. For recovery, also retain a securely stored offline seed or encrypted JSON backup; a QR link alone is not a durable backup.

The Windows/Linux desktop app, experimental macOS ARM64 desktop app and compatible web browsers support Ledger Nano hardware wallets. For macOS, the Chrome PWA is recommended. For help using it, please refer to [this guide](https://docs.nault.cc/2020/08/04/ledger-guide.html).

**Self-hosting with Docker (AMD64 and ARM64):** The maintained fork's PWA images are planned for stable releases starting with v2.0.0 in [`twister32/nault` on Docker Hub](https://hub.docker.com/r/twister32/nault). Once the corresponding stable GitHub Release and Docker image are published, use the exact version tag (no `latest` alias is provided). For example:

```sh
docker pull twister32/nault:2.0.0
docker run --rm -p 127.0.0.1:8080:80 twister32/nault:2.0.0
```

Open `http://localhost:8080` for local testing. For remote access, serve the PWA behind a trusted HTTPS reverse proxy. Wallet data is stored in the browser for that origin, not in the container; verify your recovery backup before changing origins. Optional Web Push requires a separately configured compatible backend. See the [Docker publication guide](docs/docker-publication.md) for image verification and release policy.

The original upstream image, [`nault/nault`](https://hub.docker.com/r/nault/nault), is a different project image and must not be used as an equivalent of this fork.

A full security guide and other useful articles can be found in the [Nault Docs](https://docs.nault.cc).

#### Mobile App
There is no native mobile app, but the web wallet contains a Progressive Web App (PWA). That allows you to run it in offline mode for remote-signing.

Open [twister32.changeip.org](https://twister32.changeip.org/) on your device:

- **Android:** use Google Chrome or Firefox. Use the browser's installation option (or the Nault installation menu when available), then launch Nault from the home screen.
- **iOS / iPadOS:** use Safari or a compatible version of Google Chrome. Open the Share menu, select **Add to Home Screen**, enable **Open as Web App** if offered, and launch Nault from its home screen icon.

The PWA opens on the same HTTPS origin and can work offline once installed and cached.

**Ledger compatibility:** Chrome on Android supports Ledger Nano X via Web Bluetooth. Firefox does not provide the Web Bluetooth or WebHID APIs needed for Nault's Ledger integration. **Ledger hardware wallets are not supported by the Nault PWA on iOS or iPadOS**, over either USB or Bluetooth, including when installed with Chrome. Use a supported desktop or Android setup for Ledger signing.

#### Optional PWA notifications

Installed PWAs on compatible platforms can opt in to incoming transaction, outgoing transaction and new PWA deployment notifications in Display Settings. Transaction amounts are hidden by default. Notification permission alone does not enable subscriptions; the Web Push backend must also be available.

Incoming, outgoing and PWA update alerts have been functionally tested on Android (Chrome and Firefox), ChromeOS (Chrome), Ubuntu (Chrome), and Windows 11 (Edge and Firefox). Windows 11 Chrome (Google FCM) has been tested for incoming alerts only; outgoing and update alerts remain untested on that configuration. Edge uses Microsoft WNS and Firefox uses Mozilla Autopush.

On Windows 11, Firefox delivery was intermittent when the PWA was closed; opening the PWA allowed notifications to arrive. Tapping a Firefox notification may open a browser tab instead of the standalone PWA window (also observed on Android). Edge opened the installed PWA. Update notifications were observed to lead to successful PWA updates after tapping them. Browser and OS background policies can delay or suppress delivery: Web Push is best-effort, not a guaranteed security alarm.

**Recommended iPhone setup for Nault Web Push:** Open Nault in **Google Chrome**, choose **Share → Add to Home Screen**, and enable **Open as Web App** if offered. Launch Nault from its Home Screen icon, select the alerts you want in the app settings, and allow notifications when prompted. Update alerts work without a configured wallet.

In our iOS 27.3 simulator test, a Safari-installed PWA timed out while checking the push subscription despite notification permission being granted. **Retry** restored access to the settings. This test did not establish whether Safari-installed Nault works on a physical iPhone.

Apple supports standard Web Push for Home Screen web apps from iOS/iPadOS 16.4. Nault's frontend and test backend include Apple Web Push support with provider-specific VAPID audience signing. Incoming, outgoing, and PWA update notifications have been functionally tested on a real iPhone running iOS 16.7 with the PWA installed via Google Chrome. The device may have been an iPhone X, but the exact model is unconfirmed. Real-device Web Push delivery on iPadOS and macOS remains untested.

See [Web Push on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) and the [Web Push backend design](docs/pwa-receivable-web-push-backend.md).

## How To Help

Thanks for your interest in contributing! There are many ways to contribute to this project. [Get started here at CONTRIBUTING.md](CONTRIBUTING.md).

If you want to know how to setup the development environment head over to [DEVELOPMENT.md](DEVELOPMENT.md).

## Acknowledgements

Special thanks to the following!

- [Nault](https://github.com/Nault/Nault) - The original upstream
- [Electron](https://www.electronjs.org/) - Build cross-platform desktop apps with JavaScript, HTML, and CSS
- [Angular](https://angular.dev/) - Deliver web apps with confidence 🚀
- [rsnano-node](https://github.com/rsnano-node/rsnano-node) - RsNano is a Rust port of nano-node
- [nano-work-server](https://github.com/nanocurrency/nano-work-server) - A dedicated work server for the Nano cryptocurrency
- [Nano.to](https://rpc.nano.to/) - Nano RPC infrastructure and proof-of-work services
- [Nanonode.de](https://nanonode.de/) - Nano node monitoring and network data API
- [NanoTicker](https://www.nanoticker.org/) - Nano network monitoring, representative statistics, and decentralization metrics
- [ChatGPT](https://chatgpt.com/) - ChatGPT helped me improve the stability and security of Nault.
  
Thanks a lot!
