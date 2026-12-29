# Desktop release compliance review — v2.0.0 (draft)

Scope: Nault by Twister, Electron macOS and Windows; Linux packaging and Docker image
distribution are included where notices are shared. The maintainer confirms:
free of charge, no commission, subscription or paid affiliation; individual publisher in
France; official distribution channels are limited to GitHub and a Docker image repository. No Mac App Store
or Microsoft Store submission is planned. Do not publish this draft as a final policy.

## Publication blockers

- [x] Publisher identity and designated contact verified by the maintainer on 29 December 2026: Olivier LAVERRE, `twister32@orange.fr` (receipt and reply confirmed). Keep private GitHub vulnerability reporting as an alternative where available.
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
The historical combined log format included remote host/IP, time, request line
(potentially with query parameters), status, response size, referrer and user agent.
It was subsequently replaced by the minimized production formats described below.
Historical logs and residual error diagnostics remain subject to review.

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
backup copies, the USB backup filesystem was identified by UUID and mounted separately.
The scheduled backup timer was temporarily suspended. Regular files in the backup's
Apache and persistent journal directories were deleted, leaving directories intact.
The reported disk usage fell from 231 GiB to 228 GiB (rounded), and remaining regular
file counts were zero in both directories. The USB drive was unmounted successfully,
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
- [x] Remove historical regular log files from the USB backup after authorization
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
Banano's internal rotated logs were subsequently reviewed and minimized as described
below. Effective retention and processing policies remain subject to review. These results are maintainer-reported technical evidence, not
a legal compliance certification.


### Production minimization and hybrid CRS validation — 28 December 2026

- Apache access format: `%v %t %m %>s %O %D`; dedicated Web Push access
  format: `push %t %>s %D`. New sample records omit URLs, queries, referrers
  and user agents. Conditional HTTP security events still retain source IP,
  transaction ID, vhost, status and WAF marker in journald.
- Banano V26.1 was retained. A bounded internal log sample found representative
  and other account markers. Native configuration was adjusted: RPC logging off,
  representative crawler and vote logging off, network logging retained,
  32 MiB maximum log size and 4 MiB rotation size. Restart, RPC, WebSocket
  and voting checks passed. A daily 04:30 local-time retention timer removes
  closed log files older than 14 days by modification time, excluding open
  files; its first scheduled execution on 29 December 2026 completed successfully (operator-reported systemd Result=success, ExecMainStatus=0). The initial manual run
  completed, and 18 historical backup log files (12,826,622 bytes) were
  removed from the USB backup after authorization; the remaining count was zero.
  Banano log contents are excluded from future USB system backups.
  Production historical logs were not indiscriminately erased.

#### ModSecurity hybrid F

The initial action-update approach caused false positives for chained rules:
the 228-update candidate blocked all five ordinary requests in a controlled
lab test. It was rejected. The replacement combines 176 simple action updates
(including the native body-parser rule) with 52 chained rule adaptations in
13 local CRS copies. Only explicit `logdata` and two dynamic `msg` fields of
the copied rules are changed; the packaged originals and rule order are
preserved. Twenty phrase/data dependencies refer to the installed package files.

The isolated Debian 13/KVM lab used Apache 2.4.72-1~deb13u1,
ModSecurity 2.9.11-1+deb13u1 and CRS 3.3.7-1+deb13u2.

| Test | Result |
| --- | --- |
| Standard and targeted HTTP | 16/16 expected responses; identical rule IDs and scores; 33/33 examined matched-data fields masked |
| Application regression (B2/F/restored B2) | Identical PWA HTTP, simulated Nano/Banano RPC, secure WebSockets and PoW, Web Push maintenance health and internal-route protection |
| HTTPS security corpus | 4/4 normal requests accepted; 14/14 suspicious requests blocked; identical rule IDs and score distributions; 14 audited transactions with A/H/Z only |
| HTTPS log confidentiality | 60/60 examined data fields masked with F vs 12/60 with B2; zero searched synthetic payload markers in F |
| Integrity | Original Web Push SQLite, PWA vhost and packaged CRS preserved; rollback validated |

The real Web Push backend ran with maintenance enabled, registration/delivery
disabled, local simulated nodes and an isolated temporary SQLite filesystem.
The PWA was tested at HTTP level, not full browser interaction. Node consensus,
real PoW and notification delivery were not tested by this corpus. The 228
adaptations were not all triggered individually. Static diagnostic text, header
names, IP addresses, URIs and other transaction metadata may remain in logs;
this is minimization, not guaranteed anonymization.

#### Production deployment and upgrade protection

The lab and production normalized 53-file CRS manifests matched exactly.
The verified F archive was transferred, and only the loader paths were adapted
for production. Local copies reside under `/etc/modsecurity/twister32-crs`.
Existing local protections and per-vhost blocking policies were preserved:
global DetectionOnly, selected vhosts On, relevant-only AHZ auditing,
local rules 32001/32002 and scoped Web Push blocking with auditing disabled.

Compatibility checks cover package versions/status, vendor inventory and hashes,
hybrid hashes, dependency symlinks and hashes. The native CRS fallback preserves
the existing local protections but suspends matched-data redaction. Its
configuration and the hybrid were syntax-tested in private mount namespaces.
Systemd start/reload preflight and APT/dpkg hooks were installed; incompatible
hybrid configurations are not intended to be reused automatically. No package
holds were added. Positive and negative integrity checks, a simulated APT
fallback and a systemd reload passed. Actual package upgrades and all
concurrent-operation paths have not been qualified; direct apachectl reloads
can bypass the systemd guard. Use the guarded service reload and revalidate
before reactivating F after upgrades.

The maintainer reported successful installation and final production checks:

- Hybrid compatibility and Apache configuration syntax passed.
- All three public HTTPS endpoints returned 200; synthetic scanner requests
  to both node frontends returned 403.
- Both live read-only node RPC block-count queries succeeded.
- All seven monitored application services remained active; Apache retained
  its main PID with zero automatic restarts.
- Twelve redaction markers were counted in a recent audit-log tail (not an
  isolated per-request confidentiality test).
- USB backup and Banano retention timers were scheduled for 29 December
  at 03:00 and 04:30 local time respectively. Both scheduled services subsequently
  reported Result=success and ExecMainStatus=0.

The laboratory is shut down, with the snapshot and validation reports retained.
A separate Observatoire integration is planned. The production deployment is
technically validated within the tested scope; final retention behavior, complete
processing disclosures, legal notices, dependency review and final distribution
artifacts remain publication blockers.

## Completion review — 2026-12-29

The prior merge integrated the review framework and release gate, not final
approval. This follow-up records the production audit in the localized notices
and populates the factual log inventory and configured retention fields. These
are observed settings, not a guarantee of effective deletion or comprehensive
anonymization. The `twister32-log-inventory-and-retention` blocker remains open
until residual categories (including application data) and effective retention
are checked. Both scheduled services succeeded on 29 December. The publisher explicitly confirmed on 29 December 2026 the public identity Olivier LAVERRE, receiving and replying via the designated contact, exclusive hosting of Twister32 RPC/WebSocket/PoW/Web Push on Debian-salon in France, and sole access to Twister32 logs. Third-party recipient classification, transfer and legal-basis review remain open; they are not inferred from server output.

The publisher's confirmed name is displayed with the localized publisher label.
The publisher identity/contact blocker is resolved. Approval requires confirmation of remaining processing facts, review of the final wording in all
14 languages, and resolution of the outstanding license, trademark and
regulatory review items. The draft banner and release gate remain in force;
a successful merge does not by itself approve these notices.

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

## Processing and regulatory follow-up — 2026-12-29

The operator confirmed the PWA and Twister32 services are entirely free and not monetized, with no advertising, sale of data, remuneration or transaction commission. Nano/Banano network transactions have no protocol transaction fee; optional independent third-party services may have their own charges. No claim is made that the entire ecosystem is free.

### Processing inventory and proposed legal bases (not final approval)

| Processing | Technical data and purpose | Proposed basis, subject to documented validation |
| --- | --- | --- |
| Twister32 RPC/WebSocket/PoW | Source connection metadata, requested public account addresses, block/hash/work inputs, published signed blocks; provide requested network functionality. | Legitimate interest in operating the requested free service, subject to necessity and balancing. |
| Security and operations | Minimized HTTP metadata, source IP and security events; node and work diagnostics; prevent abuse, detect incidents, maintain availability. | Legitimate interest in network security, subject to proportionality and balancing; distinguish routine logs from incident evidence. |
| Optional PWA Web Push | Browser subscription endpoint and encryption keys, selected public accounts, preferences, management-token hash, notification and deduplication history; deliver chosen notifications. | Freely given, specific, informed and revocable consent; verify opt-in/withdrawal and deletion behavior. |
| Privacy/security enquiries | Contact address and message content voluntarily submitted to the operator; respond to requests and investigate reports. | Determine appropriate basis and retention according to the purpose, including statutory obligations for rights requests. |

Source review (separate [Web Push backend repository](https://github.com/twister65/nault-web-push-backend), `backend/subscriptions.py`, `backend/delivery.py`, `docs/schema.md`): subscription ciphertext is protected with AES-GCM; tokens are hashed; account associations and operational records are stored in SQLite. Revocation deletes subscriptions with foreign-key cascades. Expired push endpoints can be removed after provider responses. Delivery TTL is 86,400 seconds (24 hours), **not** a database retention limit. Schema v5 ([backend PR #9](https://github.com/twister65/nault-web-push-backend/pull/9)) was deployed and verified on 29 December 2026; the historical records now have a finite cutoff distinct from active consent and necessary deduplication state. See the acceptance evidence below. Do not equate revocation with removal from the preceding backup before replacement. No raw subscription data was inspected.

### External recipients and transfers

The shipped Nano node catalog (`src/assets/nodes.json`) includes Rainstorm City, NanOslo, SomeNano, Twister32 RsNano and Nano.to. Random selection/failover and user-configured endpoints may send requests directly from the client to providers outside Twister32's infrastructure. Do not infer geographical processing location from domain names. Public provider notices: [Nano.to](https://rpc.nano.to/privacy) (identifies a US operator), [CoinGecko](https://www.coingecko.com/en/privacy), [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Representative directory, endpoint and provider privacy terms must be rechecked for the actual release. Unverified providers remain open review items.

The Web Push backend explicitly allows Google FCM, Mozilla, Apple and Microsoft WNS endpoints. It sends encrypted notification content to the browser-selected service over HTTPS; the service necessarily receives delivery metadata and endpoint identifiers. See [Firebase privacy](https://firebase.google.com/support/privacy), [Firefox Web Push](https://support.mozilla.org/kb/push-notifications-firefox), [Apple privacy](https://www.apple.com/legal/privacy/) and [Microsoft privacy](https://privacy.microsoft.com/privacystatement). These links do not establish controller/processor roles, location, a contract, or the applicable international-transfer safeguards for this deployment. The operator's sole log access and French hosting do not rule out third-party processing. Document those roles and any GDPR Chapter V mechanism before approval. Check email/contact and infrastructure dependencies too.

### Preliminary regulatory scope

- CRA: [Regulation (EU) 2024/2847](https://eur-lex.europa.eu/eli/reg/2024/2847/oj), particularly Article 2 and recitals 15–19. The confirmed non-monetized MIT software distribution supports a preliminary assessment that supply outside commercial activity falls outside the ordinary manufacturer scope. Reassess if monetization or commercial stewardship arises. Continue security practices regardless.
- MiCA: [Regulation (EU) 2023/1114](https://eur-lex.europa.eu/eli/reg/2023/1114/oj), particularly Articles 3 and 59. Local signing without custody, exchange, advice or commission supports a technical-software/infrastructure characterization, but the definition of transfers on behalf of clients merits review for publicly operated RPC publication services. No definitive exemption or authorization claim is made. Seek qualified advice where necessary.
- GDPR: [CNIL GDPR text](https://www.cnil.fr/fr/reglement-europeen-protection-donnees), especially Articles 5, 6, 7, 13 and Chapter V. Document the purpose, legal basis, necessity, recipient/transfer arrangements, retention and rights for each processing category. No legal certification is asserted.

The first scheduled cleanup/backup runs are verified. Final legal and retention approval remains open; draft translations were extended with the Web Push disclosure, pending human review. The release guard must not be bypassed.

The operator approved the proposed legitimate-interest and revocable-consent policy on 29 December 2026. A documented balancing assessment and consent/withdrawal verification remain necessary. ### Web Push SQLite retention — deployment acceptance, 29 December 2026

The operator expressly approved the following service policy and its deployment.
The 180-day period is a service-specific retention decision, not a statutory
duration or a general GDPR compliance guarantee (see the [CNIL retention
guide](https://www.cnil.fr/sites/cnil/files/atoms/files/guide_durees_de_conservation.pdf)
and GDPR Articles 5 and 13).

| Data | Retention / deletion mechanism |
| --- | --- |
| Notification history (`incoming_seen`, `transaction_outbox`, `release_outbox`) | 180-day cutoff; automatic purge at startup and every 60 seconds while running. Legacy incoming records of unknown age are compacted into necessary deduplication markers. |
| Release deployment metadata (`release_deployments`) | Aged metadata is removed after its last outbox reference is removed; global release fingerprints prevent replay. |
| Notification delivery | TTL 24 hours, unchanged. Pending notifications still within their delivery window are preserved. |
| Active subscriptions and preferences | Until unsubscription/revocation or invalid subscription removal; associated records cascade on deletion. |
| Minimal deduplication state | `incoming_current_seen` and `outgoing_current_seen` support duplicate suppression until technically unnecessary or the associated watch scope is removed. These markers may remain linkable to subscription state; do not treat them as anonymized. |
| Global release fingerprints | No scheduled expiry; not linked to subscriptions. |
| SQLite backup on the USB drive | Daily at 03:00 local time, consistent online copy with atomic replacement; the previous copy may retain data until the next successful backup (longer if a backup fails). |

Technical acceptance evidence, reported by the maintainer:

- Backend PR #9 merged, schema v5; GitHub CI passed for Python 3.12 and
  3.13, both profiles. Debian 13 KVM validation (snapshots
  `avant-retention-v5` and `retention-v5-validee`) included migration,
  purge, deduplication and synthetic SQLite/WAL backup and atomic-replacement
  tests on the physical USB SSD.
- Both manually managed Debian-salon backends migrated from v4 to v5
  after rehearsal on a copy of each real database. Local adaptations and
  credentials were preserved. Production 8 subscriptions / 16 watch scopes;
  test 10 subscriptions / 19 watch scopes. Integrity and foreign-key checks
  passed, all watch scopes were ready and both services remained active.
- Startup and periodic purge reported no errors. No records at or before the
  180-day cutoff remained in the three checked history tables; normal Web Push
  sending/receiving tests and absence of duplicate notifications were confirmed
  on the test and production PWAs. No PWA redeployment was needed.
- The operator authorized deletion of the two temporary SQLite v4 pre-deployment
  copies; code-only rollback copies were retained. No raw data was exported.
- The official system backup on the USB drive completed successfully at 12:21:46 CET
  on 29 December 2026 (Result=success, ExecMainStatus=0). Read-only checks of
  both actual SQLite backups confirmed schema v5, integrity, foreign keys and
  no expired rows in the three checked history tables. The daily timer remained
  configured. The previous database copies were logically replaced, not
  certified physically erased from SSD media.

The Web Push history and backup evidence is now verified within the tested
scope. Monitor future backup and purge failures, review the necessity and
lifetime of residual deduplication markers and any other copies, and periodically
reassess the retention policy. The wider residual-log review, assessment of
recipient roles and transfer safeguards, consent implementation, and final
legal/translation review remain open; the draft/release gate stays in force.
