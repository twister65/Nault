# Desktop release compliance review — v2.0.0 (draft)

Scope: Nault by Twister, Electron macOS and Windows; Linux packaging and Docker image
distribution are included where notices are shared. The maintainer confirms:
free of charge, no commission, subscription or paid affiliation; individual publisher in
France; official distribution channels are limited to GitHub and a Docker image repository. No Mac App Store
or Microsoft Store submission is planned. Do not publish this draft as a final policy.

## Publication blockers

- [ ] Confirm the publisher's civil name, public contact address and private vulnerability
  reporting route. The maintainer designated `twister32@orange.fr` for privacy, compliance
  and security; verify receipt and reply from that mailbox before setting `contactVerified`.
  Keep private GitHub vulnerability reporting as an alternative where available.
- [ ] Document Twister32's actual RPC, WebSocket and PoW logging, retention, access,
  rotation/deletion, backups, hosting/subprocessors and applicable legal bases.
- [ ] Confirm actual egress, recipient roles and international transfers; review the privacy
  terms of all active nodes/providers. No blanket assertion of anonymous requests.
- [ ] Verify applicable MiCA status, including operation of public RPC/PoW infrastructure,
  CRA/product liability scope, consumer and cryptography/export obligations with qualified
  advice where appropriate. Free, non-custodial operation helps but is not a certification.
- [ ] Review exact redistributed fonts, assets, native libraries and npm components; resolve
  missing/ambiguous notices and include copyright and required license/NOTICE texts.
- [ ] Check the Nano/Nault/Ledger/Bluetooth marks and the new visual identity; an attribution
  does not itself confer a trademark license. Do not imply endorsement.
- [ ] Review accessibility, privacy, permissions, diagnostics, update/signing and uninstall
  behavior on the actual Windows installer and signed/notarized macOS candidate. Verify
  the legal files and license notices are present in both final packages.
- [ ] Review the planned Docker distribution (PWA and, separately, self-hostable Web Push
  backend), image provenance, licenses and notices, SBOM, default network configuration
  and documentation of operator responsibilities. Confirm the official Docker repository
  before merging this PR. No Docker publication is part of this PR.
- [ ] Approve the French and English source notices and review all 12 additional draft
  translations for semantic and legal equivalence before publication. Update every locale together.
  `src/assets/legal/notices.json`, clear the pending review list and only then approve it.

## Twister32 technical audit — 2026-12-27/28 (configuration applied; review open)

The server-side inventory confirms daily Apache log rotation with 14 archives, compression
and empty logs not rotated. This is a rotation count, not a guaranteed maximum age.
The combined log format includes remote host/IP, time, request line (potentially with
query parameters), status, response size, referrer and user agent. Existing detailed
logs and error messages still require review for excessive or sensitive data.

The maintainer applied and reported successful validation of the following production
configuration changes on 27 December:

| Control | Observed configuration / validation |
| --- | --- |
| ModSecurity | Relevant-only auditing with default parts `AHZ`; request and response inspection remain enabled. A local phase-5 rule removes response body part E that CRS rules can re-enable. Apache config test and graceful reload passed. |
| Minimal HTTP security events | A separate conditional Apache log sends virtual host, source IP, HTTP status, transaction ID and WAF anomaly indicator to the system journal. The format does not include URL/query, user agent, cookies, headers or bodies. |
| Security event validation | A local HTTP test returned 405 and was recorded; a second controlled disallowed-method test returned 403 with the WAF anomaly indicator set. No test wallet data was submitted. |
| System journal | Explicit `MaxRetentionSec=180day` and `MaxFileSec=1day` applied; restart and test message succeeded. Disk-size limits may shorten retention; age-based deletion is file-granular. |
| System backup | Exclusions added for contents of Apache and persistent journal directories; script syntax and targeted diff validated. System and wallet-related database backup mechanisms were left unchanged. |
| Availability | All seven application services were reported active after Apache changes; journald and those services remained active after restarting journald. |

No raw access log contents, addresses of individual clients or transaction identifiers
are included in this review. The first scheduled run with the new exclusions completed
successfully on 28 December 2026 (exit status 0).
The incremental system sync processed 167,036 filesystem entries and transferred 48
regular files (4,260,904 bytes). Wallet database backups, Web Push SQLite backups,
EFI synchronization and final boot-configuration checks passed. This is not a physical
boot test. A subsequent read-only inventory showed no backup log files modified after
the exclusions were installed, while production logs had changed.

On 28 December, after the maintainer explicitly authorized removal of the historical
backup copies, the Netac backup filesystem was identified by UUID and mounted separately.
The scheduled backup timer was temporarily suspended. Regular files in the backup's
Apache and persistent journal directories were deleted, leaving directories intact.
The reported disk usage fell from 231 GiB to 228 GiB (rounded), and remaining regular
file counts were zero in both directories. The Netac was unmounted successfully,
the timer was reactivated and the next backup was scheduled for 29 December at 03:00
local time. All eight production services remained active; the production Apache
and system journal directories remained populated. This is logical file deletion,
not verified physical erasure of SSD data. Other production log retention and
backup data categories remain subject to review.

Outstanding validation:

- [x] Verify actual sections in a new blocked ModSecurity audit record: A, H, Z only.
- [ ] Review the remaining H section, rule messages, application/system logs, and
  detailed access/error log formats for sensitive data, without exporting raw logs.
- [ ] Verify retention behavior, including the 14 archive rotation policy, effective
  age and size limits of journald, and completeness/delivery of minimized security events.
- [x] Confirm the first scheduled backup completed its incremental system copy.
- [x] Remove historical regular log files from the Netac backup after authorization
  and verify zero remaining regular files, production service availability and timer restoration.
- [ ] Review older production logs and any other copies for appropriate retention/deletion,
  while preserving necessary security evidence.
- [ ] Confirm service-specific data flows (RPC, WebSocket, PoW and Web Push), backup
  policies, access, hosting, recipients and legal basis before approving the notices.

The retention and processing blockers remain open. No legal notice is approved by
these configuration changes alone.

### Production log sampling and native RsNano configuration — 28 December 2026

The maintainer ran bounded read-only samples locally and reported only counts, not
raw log lines. The Apache access sample (8 files, 9,890 lines) contained 139 HTTP
parameter markers and 4 authentication markers; neither is proof of secret
exposure. The Apache error sample (7 files, 3,941 lines) contained none of the
tested account/hash/authentication/secret/RPC markers. The ModSecurity sample
(4 files, 23,010 lines) contained 9 Nano/Banano account markers and 2 HTTP
parameter markers; it did not distinguish historical from post-change entries.
These samples do not establish absence of personal data or secrets throughout
production logs. Review the current access format and post-change H section
separately.

Service journal sampling identified representative account and peer address
messages in RsNano and work-root identifiers in NanoWork. The latter are
public-protocol work inputs, not private keys and not necessarily account
addresses; their possible linkability and operational purpose remain relevant.
The maintainer elected to retain NanoWork logging; no NanoWork code or runtime
configuration was changed. Other service samples did not show the tested
account/secret/RPC markers, but are not exhaustive.

RsNano V3.1 production configuration was migrated to its native node/RPC
configuration schema. Existing active settings, including voting, P2P port,
loopback RPC/WebSocket bindings, CPU work generation and RPC control disabled,
were preserved. RPC request logging was explicitly disabled; native Rust
logging filters suppress informational and warning messages from the
representative crawler and representative tiers modules while retaining errors.
The old log configuration was archived for rollback. DynDNS configuration
editing was tested with the native TOML schema, and its timer restored.

Post-migration validation reported an active service with no automatic restarts,
successful RPC/WebSocket listener recovery, progressing block confirmations,
outbound telemetry and vote-generation counters, and independent receipt of
the node's telemetry by external network observers. A sample of 866 new journal
messages showed no representative discovery/update or tier messages. Twenty
read-only RPC requests succeeded without request log messages in the test window.
Transient startup handshake warnings subsided. The private monitoring dashboard
reported all three endpoints reachable, no points of attention, and healthy
application, Web Push, PoW, DynDNS and UPS indicators at 11:05 local time.
No external observer's UI attribution behavior is required for local node
availability; telemetry was independently received.

Historical production journal files were not purged during this migration.
Other log sources, including Banano's internal rotated log files, still require
review, as do the exact hold periods and backup coverage for any additional log
directories. These results are maintainer-reported technical evidence, not
a legal compliance certification.

## Dependency and asset verification

The generated SBOM is a conservative inventory of installed lockfile entries, including
build-time dependencies. The notice collector preserves package-root license and
copyright/NOTICE files; Angular's separate extracted license list is also copied when
available. This is not a binary-derived SBOM or a complete license clearance.

Review the exact packaged ASAR, unpacked native modules, Electron/Chromium distribution
notices, and platform-specific dependencies. In particular inspect:

| Source | Evidence / action |
| --- | --- |
| Root Nault MIT | Preserve the original LICENSE and copyright unchanged. |
| DOMPurify | Existing src/assets/lib/base/DOMPURIFY-LICENSE; check bundled version. |
| Nano community representative directory | Existing src/assets/nano-community-representatives-LICENSE.txt. |
| UIkit 3.9.4 vendored JS/CSS | Header identifies YOOtheme and MIT; obtain exact license text. |
| TweetNaCl vendored JS | Source header identifies public-domain port; check all modifications. |
| BLAKE.js, nanoidenticons | Identify exact upstream/version and required notices. |
| Montserrat v15, Open Sans v20, Roboto Mono v13 | Verify metadata and corresponding historical license texts of exact font binaries; do not assume current upstream license applies. |
| PoW scripts/WASM and MuSig | Verify provenance and notices per build profile. Remote-only releases omit specified local PoW assets. |
| Ledger/HID/USB and native Electron modules | Review bundled native library licenses and any redistribution/source obligations. |
| Logos, icons, badges and other artwork | Review origin, license, attribution and trademark usage. |

## Regulatory references (reviewed 2026-12-27)

- [MIT license](https://opensource.org/license/mit)
- [GDPR, Article 13 and data-subject rights (CNIL)](https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre3)
- [MiCA regulation (EU) 2023/1114](https://eur-lex.europa.eu/eli/reg/2023/1114/oj)
- [European Commission — CRA and open source](https://digital-strategy.ec.europa.eu/en/policies/cra-open-source)
- [Apple Developer ID notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
- [Windows code-signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
- [Nano.to terms](https://rpc.nano.to/terms) and [privacy policy](https://rpc.nano.to/privacy)

This is a technical/documentary review, not a legal opinion or a statement that all
requirements are satisfied. Reassess the scope if monetization, custody, service
operation or distribution channels change.
