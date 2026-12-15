# Local error reports

The About page provides a local preview of a bounded, structured diagnostic report. No screenshot API, console interception, raw exceptions, stack traces, URLs, request/response data, account identifiers, amounts, keys, or device identifiers are collected. Global JavaScript and Angular errors contribute only generic event codes; selected application call sites record fixed categories for RPC, Ledger, PoW, Web Push and Service Worker updates. Existing console output is not copied. The Electron main process and Service Worker console are not collected.

The RAM buffer retains up to 2,000 fixed codes (well below 512 KiB), with no persistent storage or timestamps. Reloading the application or selecting Erase diagnostics clears the buffer. A preview is an immutable-in-practice snapshot detached from ongoing collection. Reports include only bounded build versions, build commit, platform and coarse OS/browser families. No raw user-agent.

Users can copy the preview or export TXT/JSON after reviewing it, and manually open GitHub Issues. The GitHub link contains no report data. Add a description on GitHub after reviewing it; never include private wallet information or screenshots. GitHub Issues are public. No telemetry, backend, automatic upload or new dependencies. Existing About version checks are unchanged.

Validation: run npm test, npm run test:i18n, npm run lint:flat and PWA/Desktop builds; on both platforms trigger known RPC/PoW/LEDGER failures with a test wallet, verify event codes, inspect preview, copy/download, verify GitHub link contains no payload, erase and reload, check both themes. Test that offline or denied clipboard access leaves the preview usable. No production rollout before review.
