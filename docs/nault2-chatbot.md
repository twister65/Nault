# Nault Desktop and PWA — Local text and voice assistant

**Status** — Technical proposal for both Nault Desktop (Electron) and the web/PWA. This documentation change leaves application behavior unchanged. The performance targets below require validation on physical devices. PR #173 implemented the initial scenario-based guide with 14 interface languages. PR #182 adds Windows Desktop Ledger Nano X Bluetooth troubleshooting; the guide remains available without inference or voice.

## User journeys

A help button opens the predefined scenarios immediately, including offline once the web/PWA has been installed and loaded, or the bundled Desktop application is open. Keep predefined scenarios translated in all supported interface languages (14 at present). Offer Automatic, Scenarios only and Disabled in Settings. In Automatic mode, eligible devices can interpret free-form questions locally. Never use remote APIs for conversation, transcription or speech synthesis.

| User request | Guide response |
| --- | --- |
| “I’m changing phones” | Ask whether the user still has access to the old device or already has a backup. |
| “I want to export my wallet” | Explain why the file and QR code must stay private. Point to wallet management and suspend help before unlocking or displaying sensitive information. |
| “I want to restore a backup” | Offer buttons for the backup type. Warn that restoring may replace the current wallet. Close help before the user enters data or scans a QR code in Nault. |
| “I want to recover my Nano” | Offer Receive and Restore without guessing which operation the user intends. |
| “Windows says my Ledger Nano X is paired, but Nault Desktop cannot connect” | Offer the Windows Desktop (Electron) Nano X Bluetooth scenario. Ask which Nault variant is in use before recommending platform-specific recovery. Distinguish authentication, an outstanding connection, and the closed Nano app. Do not automatically retry or modify device settings. |

Keep this warning visible throughout the session. **Never type or dictate a recovery phrase, password or private key here.** The assistant must have no file upload, screen capture, clipboard read or camera access. The user performs every operation in Nault. The guide must never claim that a backup is valid.

### Ledger Nano X — Windows Desktop (Electron) Bluetooth troubleshooting

Use the [Windows Bluetooth troubleshooting guide](ledger-bluetooth-windows.md) as the technical reference. A stored Windows pairing and successful GATT service discovery do not guarantee that subscribing to notifications will succeed. During manual testing on 20 December 2026 with Nault Desktop 1.20.5, Electron 45.8.2, on Windows, `Authentication failed` and `Connection already in progress` occurred; removing the old Windows pairing and pairing again restored the connection. This is a demonstrated Desktop recovery procedure, not proof that every authentication or connection error has the same cause. The Windows PWA has not yet been tested; keep browser permission/device selection and reconnect behavior separate and do not claim the same failure or fix is validated there.

- **Already paired, but connection fails:** read the steps before closing Nault. Close Nault and other Ledger applications, unplug USB, unlock the Nano X, enable Bluetooth, remove only the old Nano X pairing in Windows Settings > Bluetooth & devices, and pair again from the Ledger home screen. Confirm only when the codes match on both displays. Open the Nano application, relaunch Nault and manually choose the Bluetooth reconnect action.
- **Connection already in progress:** close Nault completely and other Ledger apps. Disable Windows Bluetooth for about 10 seconds, power off the Nano X, then enable Bluetooth and power the Ledger on again. Unlock it, open Nano, relaunch Nault and attempt reconnecting once; if unsuccessful, offer the pairing steps.
- **Nano app closed:** unlock the Ledger, open the Nano app, close the guide and use manual Bluetooth reconnect. Offer pairing steps only if authentication fails.
- **Last resort:** `Reset pairings` in the Nano X Control Center > Security forgets all Bluetooth pairings, including other computers and phones, without erasing the wallet. Warn against `Reset device` and entering a recovery phrase on the computer. If Bluetooth still fails, offer USB. The Nano S Plus uses USB and must not be directed to Bluetooth pairing.

Keep these choices and replies localized, available offline, and independent from the wallet transport. Do not request pairing codes, PINs, recovery phrases, wallet data, or diagnostic uploads. The user performs each step themselves, checks transaction history before repeating an interrupted send, and explicitly confirms any new transaction. Never replay a payment. Treat an unknown error as a reason to clarify rather than claim that the device needs resetting.

### QR scanning on both editions

Reuse the existing Angular scanner for Nault Desktop and web/PWA. The camera shortcut belongs to the wallet host, never to the assistant. Detect video inputs without opening a stream; enable the balance/account shortcut, encrypted-wallet import and existing address scan actions only when a camera is detected. No camera, rejected permission or unplugging must leave manual input and file import usable. For a fresh wallet, the dedicated QR scanner accepts encrypted wallet-transfer payloads only; do not reintroduce raw secret-import camera controls.

On a laptop or desktop with a webcam, the same choices should work in Electron. The proposed Desktop camera implementation is tracked separately from this documentation. Electron must restrict media access to video from its trusted bundled main frame, without microphone, screen-capture, remote content or new privileged IPC access. PWA camera access requires the browser's secure-context and user-permission rules. Close the assistant before a scan; Nault releases camera tracks on completion, cancellation or departure. The assistant must not process images, QR contents or wallet secrets.

## Angular integration and permission boundaries

1. Add a lightweight, keyboard-accessible launcher to the [root component](../src/app/app.component.html). Load the panel on demand. Use Transloco for labels, restore focus on close and announce state changes to screen readers.
2. Keep a versioned scenario catalog in Nault. Each entry defines an ID, steps, translation keys, allowed targets and stop conditions. Both modes share the catalog. Only the host can highlight a predefined target after an explicit user action. Disallow automated clicks, arbitrary selectors, generated HTML, arbitrary links and model commands.
3. Isolate input and inference from wallet state. On the PWA, use a dedicated origin with no shared cookies or storage, in a sandboxed iframe. On Desktop, use a separate sandboxed locally bundled context with its own storage/permissions, no Node integration or wallet preload, no remote page in the wallet window, and a narrow validated message bridge. Design and review this Desktop isolation before implementing free text or voice; do not relax the existing Electron navigation restrictions. Block top-level navigation, pop-ups and forms. Never combine scripts and same-origin privileges in a frame sharing Nault’s origin. Keep host-side scenarios available if the isolated panel fails.
4. Establish a per-session channel after checking the exact origin and source window. Validate each message against a closed schema, size limit, session and current state. The host sends only the language and a predefined context value. The panel returns an allowed ID or a clarification request. Reject late replies. Give the panel no access to Angular wallet services.
5. Use [routes](../src/app/app-routing.module.ts) only to derive local context. [Wallet import](../src/app/components/import-wallet/import-wallet.component.ts) reads fragments and parameters. Never transmit or log URLs, fragments, parameters or DOM content. Set the referrer policy to `no-referrer`. In [wallet management](../src/app/components/manage-wallet/manage-wallet.component.html), watch internal state such as `showQRExport`. Route changes alone cannot identify every sensitive view.

Before entering a sensitive view, stop capture, playback and inference, invalidate the session and remove the panel. Apply the same rule when the wallet locks or the app enters the background. Keep help closed when state is uncertain. Never delay locking or restart the microphone automatically. The user can reopen the static guide while locked.

## Engine selection

On first opening, keep scenarios available during capability checks. Run no hardware tests at wallet startup.

| Stage | Decision |
| --- | --- |
| Initial checks | Check the secure context, available APIs and adapter limits. Reported RAM and core count are optional hints. Device names cannot establish Neural Engine availability. |
| Short benchmark | Run a representative synthetic workload in a worker. Prefer WebNN with a usable NPU, then WebGPU, then WASM SIMD on a sufficiently fast CPU. Verify actual operator support. |
| Installation | After a successful benchmark, display the download size and ask for consent. Check storage quota with headroom. Keep scenarios if consent is declined, storage is insufficient or the device is offline without an installed model. |
| Qualification | Measure initialization separately. After warm-up, run ten reference queries through the actual engine. Initially require nine of ten to finish within 900 ms and correct results on control cases. Abort on error or after a proposed 30-second overall timeout excluding download time. |
| Runtime | On GPU loss, memory error, a stalled worker or a response taking over three seconds, release resources and return to buttons. Avoid retry loops. Offer a manual retest. |

Store only the local decision with the engine and model versions. Requalify after a version change or failure. Never transmit a hardware profile. Browsers cannot reliably report free memory or device age on every platform.

### Language understanding

First evaluate quantized Multilingual E5 Small using Transformers.js and ONNX Runtime Web. Check licensing, size, compatibility and quality before adoption. Precompute catalog example embeddings with the same model version, appropriate E5 prefixes and consistent normalization. Compare locally using cosine similarity.

For each language, calibrate a minimum score and a minimum gap between the top two intents using a separate evaluation corpus. If either check fails, ask for clarification through buttons. Measure confusion between import and export in particular. Never generate free-form financial instructions.

## Microphone button and spoken responses

Qualify optional voice features independently. If voice is unavailable, explain why and retain text or buttons. Scenarios only mode loads no speech model.

1. Provide a **Dictate** button with an accessible label. Check HTTPS, local engine availability and language support before requesting permission. Restrict microphone delegation to the panel origin through Permissions Policy and the iframe’s `allow` attribute. Test in the browser, installed PWA and Desktop separately. The current Desktop wallet permission policy denies microphone access; future voice requires a separate explicitly authorized assistant context and OS permission/security review, not a blanket media grant.
2. On explicit user action, request audio only through `getUserMedia`. Show a listening indicator, **Stop** and **Cancel**. Limit capture to 15 seconds. Use no wake word or continuous listening. Stop the stream immediately if permission arrives after cancellation.
3. Transcribe in a local worker. Evaluate a small quantized multilingual model such as Whisper tiny. Avoid default Web Speech recognition because it may use a server. On denial, silence, error or missing language support, return to typing without prompting again automatically.
4. On every exit, stop all tracks with `track.stop()`, close the audio context and release buffers. Filter likely secrets locally before display or classification. Discard flagged questions without repeating them. Filters are imperfect. Never write audio, transcripts or conversation history to logs or persistent storage.
5. Present an editable transcript and wait for **Confirm** before classification. Cancel clears the draft. A spoken command can never confirm a wallet operation.
6. Offer **Read aloud** only for approved public text using a verified offline voice. Require `localService === true` and explicitly select the voice. Disable playback if local processing cannot be guaranteed. Never read the question aloud. Stop playback before recording.

## Memory and distribution

Establish a production baseline without the assistant. Repeat on the same device with cold and warm starts and after ten open/close cycles. Record retained JavaScript heap, process memory, GPU allocations where measurable, startup time, transferred bytes and disk usage. Separate loading peaks from steady state. Use only unfunded test wallets.

| Resource | Proposed incremental budget |
| --- | --- |
| Initial launcher | Under 50 KB of compressed JavaScript |
| Closed panel after cleanup | Under 5 MB retained |
| Open scenarios | Under 10 MB |
| Semantic model on disk | Under 150 MB |
| Peak assistant memory including voice | Under 350 MB on qualified devices |

- Inspect dependencies loaded by [AppModule](../src/app/app.module.ts), subscriptions, listeners and retained objects. Prioritize measured gains. Use lazy loading and OnPush in the panel. Test the wallet for regressions after each optimization.
- For the PWA, the [Angular service worker](../ngsw-config.json) prefetches `/*.js` and prefetches updates under `/assets/**`. Dynamic imports alone cannot prevent transfers. Exclude heavy resources from prefetching and inspect the generated manifest and network requests during installation and updates.
- Host resources on controlled infrastructure. Pin versions and verify hashes against a trusted manifest before activation. Disable CDNs, automatic remote model loading and telemetry. Separate installation from inference. Restrict sources and workers through CSP. Use `connect-src 'none'` for inference supplied with local resources. Keep user content out of requests.
- Maintain a separate cache on the assistant origin (PWA) or isolated local assistant storage (Desktop). Test embedded offline access. On request, remove only the assistant’s models. Cache eviction must never trigger deletion of Nault data.
- If necessary, release the speech engine before classification to avoid holding both models in memory. Disable voice if memory or latency remains excessive. Destroy sessions, buffers and workers after at most two idle minutes. Verify actual resource release on each platform.

## Release checks

| Test | Expected outcome |
| --- | --- |
| Installation, updates and airplane mode | No model downloads without consent. Scenarios work offline. Installed models work offline on qualified platforms. |
| Online and offline network captures with synthetic markers | No questions, audio, transcripts or private context leave the device. Separate normal Nault traffic and check operating system speech services too. |
| Permission denial or revocation, dismissal, locking, QR display and import | No active tracks, playback stopped, stale messages ignored and no automatic restart. |
| Corrupt model, exhausted quota, GPU loss or missing API | Return to scenarios without blocking the wallet or deleting its backup. |
| Unknown intent, forged message or HTML string | Clarify or reject. No code execution or automatic navigation. |
| Windows Desktop Nano X pairing, busy connection, closed Nano app and reset-pairings paths | The localized static guide works offline, has no input or transport actions, distinguishes pairing reset from device reset, and remains dismissible on narrow screens. Validate actual hardware reconnect separately. |
| Webcam / QR on Desktop and PWA | Camera is not opened until a scanner is launched; buttons are disabled when no video input is detected; permission denial, unplugging and cancellation preserve manual/file import and release camera tracks. Verify encrypted wallet transfer in both directions and address scans. Desktop microphone and screen capture stay denied. |
| Ten text and voice cycles followed by sending and receiving in a test environment | No sustained growth in retained memory. Existing wallet behavior is unchanged. |

Cover Safari on iOS and macOS, Chromium on Android and Windows, and Firefox on Linux for web/PWA; separately cover Electron Desktop on Windows and Linux including laptops with integrated webcams, external cameras, and systems without one. Validate macOS Desktop independently if supported. Record the Windows PWA Bluetooth test as pending until actually run. Use both older and recent hardware. Record versions, measurements and enabled modes. Roll out Angular optimizations, scenarios, classification and voice in stages. Require the relevant security and performance checks before each stage.
