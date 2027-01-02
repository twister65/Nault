# Desktop release compliance review — v2.0.0 (draft)

Scope: Nault by Twister, the independently maintained MIT-licensed fork of the
original [Nault project](https://github.com/Nault/Nault). This review covers the fork's
PWA, Electron distributions, Docker images and services operated by its publisher.
It neither applies to the original project nor makes a statement about its compliance. The maintainer confirms:
free of charge, no commission, subscription or paid affiliation; individual publisher in
France; official distribution channels are limited to GitHub and a Docker image repository. No Mac App Store
or Microsoft Store submission is planned. Do not publish this draft as a final policy.
Nault by Twister uses Nano; the independent Banano node hosted on the same server is outside
Nault by Twister's processing and retention scope. Shared infrastructure audit results are
contextual evidence, not a policy for that separate service.

## Publication blockers

- [x] Personal publisher name and email removed from the software notices at the maintainer's request. No separate software-field requirement. The actual service-operator disclosure obligations remain part of the final privacy/legal review; keep private GitHub vulnerability reporting as an alternative where available.
- [x] Twister32 logging, retention, access, rotation/deletion, backups and legal-basis technical review accepted by the operator on 31 December 2026, within the documented scope. Effective deletion and residual diagnostics are recurring controls; third-party recipient/transfer assessment remains a separate blocker.
- [ ] Confirm actual egress, recipient roles and international transfers; review the privacy
  terms of all active nodes/providers. No blanket assertion of anonymous requests.
- [ ] Verify applicable MiCA status, including operation of public RPC/PoW infrastructure,
  CRA/product liability scope, consumer and cryptography/export obligations with qualified
  advice where appropriate. Free, non-custodial operation helps but is not a certification.
- [ ] Review exact redistributed fonts, assets, native libraries and npm components; resolve
  missing/ambiguous notices and include copyright and required license/NOTICE texts.
- [ ] Check the Nano/Nault/Ledger/Bluetooth marks and the new visual identity; an attribution
  does not itself confer a trademark license. Do not imply endorsement.
- [ ] Validate and merge wallet secret non-disclosure and migration PR #214 before #202. Confirm the final wallet behavior supports the updated responsibility and security wording; user responsibility does not exclude mandatory publisher liability. Validate actual Web Push delivery in an installed iPadOS PWA before broadening the platform test statement (simulated notification injection alone is not delivery evidence).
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
(4 files, 23,010 lines) contained 9 account markers and 2 HTTP parameter markers
across the shared node infrastructure; the sample did not attribute those counts to
Nault or distinguish historical from post-change entries.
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
Effective retention and processing policies remain subject to review. These results are maintainer-reported technical evidence, not
a legal compliance certification.


### Production minimization and hybrid CRS validation — 28 December 2026

- Apache access format: `%v %t %m %>s %O %D`; dedicated Web Push access
  format: `push %t %>s %D`. New sample records omit URLs, queries, referrers
  and user agents. Conditional HTTP security events still retain source IP,
  transaction ID, vhost, status and WAF marker in journald.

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
| Application regression (B2/F/restored B2) | Identical PWA HTTP, simulated Nano RPC (plus independent co-hosted node checks), secure WebSockets and PoW, Web Push maintenance health and internal-route protection |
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
- The scheduled USB system backup on 29 December at 03:00 local time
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
are checked. The scheduled USB system backup succeeded on 29 December. The publisher explicitly confirmed on 29 December 2026 the previously designated identity, receiving and replying via the designated contact, exclusive hosting of Twister32 RPC/WebSocket/PoW/Web Push on Debian-salon in France, and sole access to Twister32 logs. Third-party recipient classification and transfer review remain open; the operator separately approved the documented legal-basis assessment.

The publisher's name was previously displayed with the localized publisher label. The historical identity/contact verification is superseded by the 1 January 2027 disclosure decision below; personal fields are optional in the software notices; service-specific disclosures remain under final review. Approval requires confirmation of remaining processing facts, review of the final wording in all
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
| DOMPurify | Bundled header identifies 3.4.17; existing src/assets/lib/base/DOMPURIFY-LICENSE byte-for-text matches upstream 3.4.17 LICENSE. Review separate bundled helper attributions. |
| Nano community representative directory | Existing src/assets/nano-community-representatives-LICENSE.txt. |
| UIkit 3.9.4 vendored JS/CSS | Header identifies YOOtheme and MIT; exact upstream v3.9.4 LICENSE.md added. |
| TweetNaCl vendored JS | Source header identifies public-domain port; check all modifications. |
| BLAKE.js, nanoidenticons | Identify exact upstream/version and required notices. |
| Montserrat v15, Open Sans v20, Roboto Mono v13 | All 21 TTF/WOFF/WOFF2 files inspected: Montserrat embedded 7.200 (OFL 1.1), Open Sans 1.10 (Apache-2.0), Roboto Mono 3.000 (Apache-2.0). Exact Montserrat tag license and Apache 2.0 text included with embedded copyright notices. EOT/SVG derivatives and any additional historical NOTICE remain to review. |
| PoW scripts/WASM and MuSig | Verify provenance and notices per build profile. Remote-only releases omit specified local PoW assets. |
| Ledger/HID/USB and native Electron modules | Review bundled native library licenses and any redistribution/source obligations. |
| Logos, icons, badges and other artwork | Review origin, license, attribution and trademark usage. |

### License evidence — 29 December 2026

At commit `c3a4838`, package-lock has 1,179 non-root entries:
831 dev-marked, 347 neither dev-marked nor optional, and one optional-only.
277 have no license field (83 dev, 193 non-dev/non-optional, one optional).
This is a metadata gap, not evidence that these packages are unlicensed or all shipped.
The installed manifests and license texts must be reviewed as well as native binaries.
The root MIT license and original copyright remain unchanged.

The UIkit tag license, Montserrat tag OFL text, Apache 2.0 text and matching
historical font copyright notices are now included in `assets/legal/third-party`
for both renderers, including the Docker PWA build; Angular also copies the root
MIT license to `assets/legal/LICENSE`. The desktop generator aggregates these texts.
The Windows/Linux package CI now retains the generated legal inventory as a separate
review artifact, including Angular's extracted licenses and unresolved report.
The records are build-time evidence, not proof of final packaged contents. Review
actual installed dependency reports and final package contents before release.
Linux packaging checks now compare actual DEB legal resources against generated files and check RPM/Pacman legal-resource manifest entries. The actual AppImage content still requires review. Docker smoke validation now checks that the image serves the exact root and vendored license texts and a non-fallback Angular extracted license file. Docker CI remains validation-only; its build record is not an image SBOM or a license audit. Docker publication remains a separate validation.

### Generated desktop license inventory — CI verification, 29 December 2026

Inspected both downloadable inventory archives from [Electron App Release run 52557680165](https://github.com/twister65/Nault/actions/runs/52557680165) on commit `fa15ea7`.

| Evidence | Windows 2022 | Ubuntu 24.04 |
| --- | ---: | ---: |
| Installed entries | 1,029 | 1,035 |
| Dev-marked entries | 681 | 687 |
| Absent lock entries | 150 | 144 |
| Installed entries missing declared license | 0 | 0 |
| No package-root notice found | 68 | 72 |
| Of those, non-dev-marked entries | 27 | 27 |

Both archives include the original MIT LICENSE (same content after CRLF normalization),
CycloneDX inventory, review report, aggregated notices and identical Angular
extracted license files. The added UIkit and font notice texts are present.
The 277 earlier lockfile metadata gaps did not translate into undeclared licenses
for installed entries in these builds. Missing package-root notices remain open;
Angular's extracted list often contains a license identifier but no full notice
for the affected packages. Non-dev entries include repeated Ledger errors and
HID modules, as well as Transloco helpers, scanner and clipboard dependencies.
These counts are lockfile paths rather than distinct shipped libraries.

All applicable workflows on `fa15ea7` succeeded, including Linux and Windows
package generation, native package installation/removal smokes on five Linux
distributions, Merge gate, Linting, Angular 22 validation and validation-only
Docker CI. Angular 21 and macOS release/notarization jobs were skipped. This
does not establish licensing of the final installers, AppImage or Docker base image.

**Material copyleft review — publication blocker.** The installed manifest and
Angular extracted license list identify `nanocurrency@2.5.0` as GPL-3.0
([npm registry](https://www.npmjs.com/package/nanocurrency/v/2.5.0)).
By contrast, `nanocurrency-web@2.0.0` is reported MIT. The former is a direct
dependency and is imported by `src/app/services/util.service.ts` for Nano data
validation, including work validation. It is also referenced by `src/assets/lib/cpupow.js`.
Disabling selected local PoW features does not establish that the dependency is
absent from distributed renderer code. The GNU GPL text is included in the desktop
aggregated notices, but that alone does not establish compliance with distribution
conditions. Assess the actual combined work and corresponding source obligations
under GPLv3 sections 1, 5 and 6 ([license text](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/appendix_gpl.html)).
Keep the inherited MIT copyright and license; do not claim that all combined
distributions are MIT-only. Before any new release, establish a documented
distribution approach consistent with applicable GPL terms and corresponding
source, or evaluate replacement of the dependency with a compatible alternative
through a separately tested cryptographic migration. Review earlier affected
releases as well; do not silently relabel or delete them. No change of project
license or cryptographic functionality is authorized by this audit.
Other items include CC-BY-4.0 caniuse-lite and dev-marked MPL-2.0 lightningcss;
check actual redistribution rather than inferring obligations solely from installation.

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

The operator confirmed the PWA and Twister32 services are entirely free and not monetized, with no advertising, sale of data, remuneration or transaction commission. Nano network transactions have no protocol transaction fee; optional independent third-party services may have their own charges. No claim is made that the entire ecosystem is free.

### Processing inventory and proposed legal bases (not final approval)

| Processing | Technical data and purpose | Proposed basis, subject to documented validation |
| --- | --- | --- |
| Twister32 RPC/WebSocket/PoW | Source connection metadata, requested public account addresses, block/hash/work inputs, published signed blocks; provide requested network functionality. | Legitimate interest in operating the requested free service, subject to necessity and balancing. |
| Security and operations | Minimized HTTP metadata, source IP and security events; node and work diagnostics; prevent abuse, detect incidents, maintain availability. | Legitimate interest in network security, subject to proportionality and balancing; distinguish routine logs from incident evidence. |
| Optional PWA Web Push | Browser subscription endpoint and encryption keys, selected public accounts, preferences, management-token hash, notification and deduplication history; deliver chosen notifications. | Freely given, specific, informed and revocable consent; the maintainer confirmed the prior activation/withdrawal and SQLite deletion validation. Review the final consent wording. |
| Privacy/security enquiries | Contact address and message content voluntarily submitted to the operator; respond to requests and investigate reports. | Legal obligation for statutory data-subject rights requests (Article 6(1)(c)); legitimate interest for voluntary security reports (Article 6(1)(f)), limited to incident handling. Mailbox provider confirmed: Orange, no forwarding. Operator-approved retention: up to 180 days after the request is closed, except where a legal obligation or an unresolved security incident requires longer retention. The operator confirmed manual deletion by the deadline; actual deletion and applicable recipient/transfer arrangements remain open. |

Source review (separate [Web Push backend repository](https://github.com/twister65/nault-web-push-backend), `backend/subscriptions.py`, `backend/delivery.py`, `docs/schema.md`): subscription ciphertext is protected with AES-GCM; tokens are hashed; account associations and operational records are stored in SQLite. Revocation deletes subscriptions with foreign-key cascades. Expired push endpoints can be removed after provider responses. Delivery TTL is 86,400 seconds (24 hours), **not** a database retention limit. Schema v5 ([backend PR #9](https://github.com/twister65/nault-web-push-backend/pull/9)) was deployed and verified on 29 December 2026; the historical records now have a finite cutoff distinct from active consent and necessary deduplication state. See the acceptance evidence below. Do not equate revocation with removal from the preceding backup before replacement. No raw subscription data was inspected.

### Legitimate-interest assessment — 29 December 2026 (operator-approved, subject to ongoing review)

Method: [CNIL legitimate interest guidance](https://www.cnil.fr/fr/les-bases-legales/interet-legitime)
and GDPR Article 6(1)(f), recital 47. Assess purpose, necessity and the balance
with individuals' rights for each processing activity; a legitimate purpose alone
does not establish the legal basis. The operator approved the proposed legal-basis
policy and the documented purpose-specific balancing assessment on 29 December 2026. This is the operator's approval, not independent legal certification; residual retention and transfer checks remain open.

| Activity | Purpose and necessity | Effects on individuals, safeguards and proposed conclusion |
| --- | --- | --- |
| Twister32 RPC, WebSocket and PoW | Enable user-requested balance and blockchain queries, public block notifications, signed-block submission and work generation. Connection details and protocol inputs are needed to route or answer requests; persistent storage of routine request contents is not needed for this purpose. | Public account identifiers may become personal data when linked to a client IP or other identifiers. Users reasonably expect the requested network operation, not profiling or commercial reuse. Signing stays client-side; RPC request logging is disabled, ordinary HTTP log fields minimized, and diagnostic retention is limited by the configured policy. On these conditions the service interest is provisionally proportionate; avoid additional tracking, limit data collection to what each operation needs and respect objections under Article 21. |
| Security and availability | Detect abuse, enforce HTTP and WAF protections, diagnose failures and investigate incidents; retaining limited IP, transaction and event metadata for security can be necessary even when routine request-body logging is not. | Risks include linking clients to transactions, residual sensitive diagnostic content and retention beyond necessity. Use restricted access (operator only), relevant-only audit parts, field minimization and masking, configured rotation and USB log exclusions; distinguish routine retention from specifically justified incident evidence. The proposed balance favours limited defensive processing, not blanket storage of requests or indefinite logs. Verify residual fields and actual deletion over time. |
| Optional Web Push | Deliver only the notification types selected by the user. This is separate from operation of the wallet and is not necessary to use it. | Do not rely on the general service interest for optional notifications. Use revocable consent (Article 6(1)(a)), browser permission and application settings; the maintainer confirmed the prior SQLite unsubscribe/deletion validation on 29 December. Retention and deduplication are described below. Keep the ability to withdraw without affecting core wallet use. |
| Privacy/security enquiries | Respond to voluntarily submitted reports and requests, using only the necessary contact and message details. | For statutory data-subject rights requests, rely on the applicable legal obligation; for voluntary security reports, rely on legitimate interest in incident handling subject to necessity and balancing. Restrict access, retain only as needed for response or justified evidence; the operator confirmed the Orange mailbox without forwarding; the operator approved a maximum of 180 days after closure, subject to necessary legal or unresolved security-incident exceptions. Actual deletion and applicable processing/transfer terms still need review. |

These are purpose-limited assessments, not a blanket legal approval. There is no
advertising or commercial reuse according to the operator. Public blockchain data
is not automatically anonymous; public blockchain publication is not controlled
exclusively by Nault by Twister. Reassess the balance when processing changes, when diagnostic
data exceeds the documented purpose, or when objections or incidents reveal risks.
Document any exceptional retention decision and review whether less intrusive
alternatives can provide equivalent protection.

### Web Push browser compatibility

Web Push enrollment is restricted to an installed PWA with the required browser APIs and
notification permission. Electron is outside this feature's scope. The
[recorded device tests](../pwa-receivable-web-push-backend.md) cover Chrome, Firefox and Edge
on specific configurations, including Chrome on Windows 11 (prior tests confirmed
by the maintainer on 29 December 2026); an incoming notification was tested on iPhone. The maintainer
confirmed notification delivery on macOS on 29 December 2026 (browser and notification
categories not specified). The
[WebKit platform requirements](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
allow Home Screen web apps on iOS/iPadOS 16.4 or later, added using Safari or another browser
that offers installation. This is eligibility, not proof of delivery: iPadOS
remains unverified in the recorded tests. Browser and OS settings can affect delivery.

### External recipients and transfers — inventory and verification

The shipped Nano node catalog (`src/assets/nodes.json`, reviewed at the current PR head)
includes Rainstorm City, NanOslo, SomeNano, Twister32 RsNano and Nano.to. Random
selection and failover can send requests to different nodes. A configured custom
endpoint may introduce further recipients. Distinguish requests from the user's
client from server-side disclosures; do not infer geographical processing location
from domain names or assume that a selectable node is the publisher's processor.

| Flow / recipient category | Data and control | Status and remaining verification |
| --- | --- | --- |
| Twister32 services (Debian-salon, France) | Requested Nano RPC, WebSocket, PoW and Web Push registration; minimized security/diagnostic data, SQLite subscription state. The publisher confirms operation and sole log access. | Local hosting and USB backup confirmed. No external logging or backup provider reported. This does not establish that all outbound traffic stays in France. |
| Public or custom Nano nodes and the Nano network | Client requests may contain source IP, public account/block identifiers and signed transactions. Broadcast blocks become public network data. | Independent operation is plausible but roles and terms must be verified, including automatic failover. The reviewed Nano.to privacy URL currently returns an RPC service overview, not a usable privacy policy; other external node operators' terms and processing locations are not established. |
| Browser-selected push delivery service | Twister32 sends encrypted payloads over HTTPS using an opaque subscription endpoint. The recipient can handle delivery metadata, timestamps and endpoint identifiers even without plaintext notification content. | The backend allowlist in `backend/subscriptions.py` confirms four endpoint families. The 31 December 2026 aggregate database check below confirms which families were recorded in production and test; this is not proof of a contractual relationship. The browser/platform chooses the actual service. On 29 December 2026 the operator confirmed standard Web Push/VAPID only, with no separate provider contract. Verify the applicable terms, controller/processor role and whether international transfers occur for each supported route. |
| Other optional services / external distribution | Market-data lookups, representative directory, release delivery and independent hosting can involve client network metadata. | Check actual shipped endpoints, provider privacy terms and distribution arrangements. Developer, CI and Vercel testing must not be confused with the Debian-salon production service. |
| Public contact mailbox (Orange) | Contact details and message content supplied by the correspondent. | Operator confirms on 29 December 2026 that the public `@orange.fr` mailbox is exclusively provided by Orange through the consumer internet subscription, with no redirection to another provider. Retention policy approved (see below); verify implementation and applicable service/privacy terms; do not infer processing locations from the French address. |

Provider source review (29 December 2026): the public
[cloud messaging privacy documentation](https://firebase.google.com/support/privacy)
describes potentially global processing where no location option applies; the
[browser Web Push help](https://support.mozilla.org/fr/kb/notifications-web-push-firefox)
describes identifiers used for delivery, and on some platforms another messaging
service is involved. General [platform privacy information](https://www.apple.com/legal/privacy/)
and [desktop platform privacy information](https://privacy.microsoft.com/privacystatement)
are starting points, not proof of the conditions of this particular Web Push
deployment. The first platform policy required JavaScript to display its full text
during review. [Market-data privacy](https://www.coingecko.com/en/privacy) and
[release hosting privacy](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
are also relevant where these services are actually used. Do not list brands in the
user-facing Web Push paragraph; it describes the browser's push service generically.
The provider-specific inventory must still be maintained for accountability.

Additional source checks (29 December 2026): [Apple Web Push developer documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) explicitly confirms standards-based VAPID and encrypted notifications without Apple Developer Program membership, consistent with the operator's reported configuration. Mozilla's Web Push documentation describes randomized delivery identifiers, up to 90 days of source IP retention within its own service, and an additional messaging provider for Android Firefox. Firebase's general privacy documentation permits global processing where location selection is unavailable; it does not establish that Twister32 is a Firebase customer or that any particular terms apply to standard browser push delivery. These are provider disclosures, not measured Twister32 retention or verified service-specific processing locations.

**Transfer assessment.** Under the [EDPB Guidelines 05/2021](https://www.edpb.europa.eu/system/files/documents/2023-02/edpb_guidelines_05-2021_interplay_between_the_application_of_art3-chapter_v_of_the_gdpr_v2_en_0.pdf),
a Chapter V transfer requires, among other conditions, an exporter subject to the
GDPR making data available to another entity in a third country. Direct requests
by a user and server-side disclosure must be assessed separately; browser selection
does not itself establish that the latter is exempt. For each actual route record:

- recipient and role (independent controller or processor; Article 28 arrangements
  where applicable), data and purpose;
- processing/support locations and onward disclosures;
- where Chapter V applies, the relevant adequacy decision (Article 45), or
  applicable Article 46 safeguards and any required transfer assessment and
  supplementary measures; verify their actual applicability rather than assuming
  that a public privacy policy or transport encryption establishes compliance.

See [CNIL guidance on identifying transfers](https://www.cnil.fr/fr/responsables-de-traitement-comment-identifier-et-traiter-des-transferts-de-donnees-hors-ue).
For a potential transfer to a US entity, the [EDPB business FAQ on the EU–US Data Privacy Framework](https://www.edpb.europa.eu/system/files/documents/2024-07/edpb_dpf_faq-for-businesses_en.pdf) requires verification of the actual importing legal entity, current certification in the [official participant register](https://www.dataprivacyframework.gov/list), and coverage of the specific data. A brand name or browser family does not identify the importing entity; neither a provider's privacy notice nor VAPID authentication alone establishes a Chapter V mechanism. No active certification or its applicability to a specific Twister32 route is asserted. If these conditions cannot be established, consider other applicable safeguards or suspend the affected route pending assessment. The optional consent to receive notifications is not treated as blanket consent to international transfers.
No claim is made that data never leaves the EEA or that a transfer mechanism
has already been established. The exact recipient roles, locations and contractual
or other applicable safeguards remain a publication blocker. The backend uses standard
browser-selected Web Push subscriptions and VAPID, with no separate provider account
or API credential identified in the reviewed implementation. The operator confirmed
on 29 December 2026 that no separate push-provider agreement is in place. This does
not determine the terms that apply to browser-selected delivery. The same day the
operator confirmed Orange as the exclusive contact mailbox provider, without
forwarding. [Orange's Mail application privacy notice](https://applications-et-logiciels.orange.fr/applications/mail-orange-notice-dinformation-sur-protection-des-donnees-personnelles)
allows for possible processing outside the EU and describes safeguards in general;
it is not evidence of the actual processing location or contractual safeguards for
this mailbox. Review applicable mailbox terms, effective deletion, other external infrastructure
and the actual routes.

**Contact correspondence retention — operator-approved 29 December 2026.** Nault-related
email requests and associated correspondence are retained for no more than 180 days
from closure of the request, unless longer retention is necessary to meet a legal
obligation or handle an unresolved security incident. Retain only necessary material
for any exception and reassess it when the reason ceases. The operator must arrange
deletion by the deadline, including related sent mail, trash and any controlled local
copies. On 29 December 2026 the operator confirmed responsibility for manual deletion
by the deadline. This is a separate mailbox policy, not the automated SQLite purge;
no mailbox automation or effective deletion has been verified. Do not export subscription endpoints
or raw personal data to perform this review.

### Preliminary regulatory scope

- CRA: [Regulation (EU) 2024/2847](https://eur-lex.europa.eu/eli/reg/2024/2847/oj), particularly Article 2 and recitals 15–19. The confirmed non-monetized MIT software distribution supports a preliminary assessment that supply outside commercial activity falls outside the ordinary manufacturer scope. Reassess if monetization or commercial stewardship arises. Continue security practices regardless.
- MiCA: [Regulation (EU) 2023/1114](https://eur-lex.europa.eu/eli/reg/2023/1114/oj), particularly Articles 3 and 59. Local signing without custody, exchange, advice or commission supports a technical-software/infrastructure characterization, but the definition of transfers on behalf of clients merits review for publicly operated RPC publication services. No definitive exemption or authorization claim is made. Seek qualified advice where necessary.
- GDPR: [CNIL GDPR text](https://www.cnil.fr/fr/reglement-europeen-protection-donnees), especially Articles 5, 6, 7, 13 and Chapter V. Document the purpose, legal basis, necessity, recipient/transfer arrangements, retention and rights for each processing category. No legal certification is asserted.

The first scheduled cleanup/backup runs are verified. Final legal and retention approval remains open; draft translations were extended with the Web Push disclosure, pending human review. The release guard must not be bypassed.

The operator approved the proposed legitimate-interest and revocable-consent policy on 29 December 2026. The operator explicitly approved the documented balancing assessment above on 29 December 2026. Prior consent/withdrawal and SQLite deletion validation was confirmed by the operator. Recipient roles and transfer safeguards remain open.

### Web Push SQLite retention — deployment acceptance, 29 December 2026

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


## Technical retention review — accepted 31 December 2026

The operator explicitly accepted the bounded review and recurring monitoring policy on 31 December 2026. Close `twister32-log-inventory-and-retention` as a one-off pre-publication review item, not as a guarantee of effective deletion or absence of personal data. Earlier entries in this document reflect historical review status and are superseded for this item only.

- Production recheck: journald `MaxRetentionSec=180day`, `MaxFileSec=1day`, 2.9G active/archived usage, oldest listed boot entry 14 November (about 47 days). Apache daily rotation, 14 archives, compression, `delaycompress` and `notifempty`; 59M across shared vhosts. Fourteen archives are not a strict 14-day age limit. Backup service reported success / exit 0. No conventional top-level syslog files or active rsyslog/syslog-ng service or syslog socket/receiver observed. No configuration change.
- Post-minimization bounded sample: 11,335 current Apache/ModSecurity lines, zero tested Nano-address, 64-hex, authentication, secret-keyword and URL-parameter matches. Service journals since 29 December: 6,017 lines; one Nano-address-pattern line in RsNano, 2,000/2,000 NanoWork lines matched the 64-hex pattern consistent with retained work diagnostics; no other tested matches. This does not prove absence of sensitive/personal data or establish the meaning of every hex value. No raw records exported.
- The previously accepted Web Push schema v5 retention, consent withdrawal and USB backup results remain applicable within the tested scope. The 180-day age threshold for journald has not yet been observed in production. Recurring checks: actual journal age/deletion when history permits, Apache rotation and exclusions, SQLite purge/backup failures, necessity of remaining diagnostics and deduplication markers, and effective manual correspondence deletion. Investigate other copies or exceptional retention if discovered. No physical erasure claim.
- The remaining five items in `notices.json` are under review. All 14 draft notices, draft warning, and release gate remain in place; final multilingual wording must still be reviewed. No legal certification or authorization to publish is asserted.


## External recipient review — code and public-source recheck, 31 December 2026

This is a technical inventory at the synchronized #202 head, not final legal approval.

- The shipped node registry lists Rainstorm City, NanOslo, SomeNano, Twister32 RsNano and Nano.to. `app-settings.service.ts` defaults to Twister32 RsNano with `serverPinned: false`; `api.service.ts` may rotate to eligible unauthenticated RPC/WSS nodes after failure, excluding direct replay of `process` or `work_generate`. Subsequent work and requests can use the actively selected provider. Background ranking (`rpc-node-ranking.service.ts`) contacts eligible nodes with a block-count request and a synthetic fixed work root, no wallet root, account data, signed block or auth header in that scan. Nano.to anonymous synthetic PoW is skipped. It still receives ordinary connection metadata from ranking RPC. Explicitly document background probes as well as failover and actual wallet operations. Operator identities, actual processing locations and privacy terms for Rainstorm, NanOslo and the SomeNano node are not established by this search; SomeNano's [public site](https://somenano.com/) documents public node projects, not a verified data-processing arrangement.
- [Nano.to](https://rpc.nano.to/) identifies FWD Labs LLC as independent infrastructure provider. Search-indexed [privacy](https://rpc.nano.to/privacy) and [terms](https://rpc.nano.to/terms) results report February 2026 policies, including US corporate identity and claimed EU routing, but direct retrieval of both paths returned only the service overview. Do not treat cached/indexed claims as verified live terms or a transfer safeguard. Request current applicable terms if needed.
- The [CoinGecko privacy policy](https://www.coingecko.com/en/privacy) identifies Singapore and describes possible international transfers. The code queries the general Nano market-data endpoint, not wallet account addresses or credentials. Verify the API-specific terms and distinguish direct recipient collection from a disclosure by this publisher.
- The code has additional client-side flows: `representative-monitor.service.ts` calls `https://nanonode.de/api/v1/representatives`; `receive.component.ts` remotely loads an official language-specific merchant badge from `assets.nano.org` (see [Nano privacy policy](https://nano.org/privacy)); `send.component.ts` can query a user-selected domain's `/.well-known/nano-currency.json?names=...` when decentralized aliases are enabled (default disabled). The alias request exposes the requested alias and connection metadata to that domain. No verified Nanonode.de privacy/transfer arrangement has been established.
- Before the maintainer-approved correction in #202 (`975f379`), `address-book.component.ts` generated an upstream `https://nault.cc/import-address-book#...` link containing a Base64-encoded unencrypted address book. The current branch now uses its own non-loopback HTTPS origin, or file-only export otherwise; physical validation remains pending. Local QR generation does not send its contents; opening the link connects to upstream and its page scripts can read the fragment. Similarly `wallet.service.ts` retains upstream QR origin for legacy/ Ledger exports; modern encrypted wallet QR uses its own HTTPS deployment. No evidence that this data has been transmitted in the audit. The correction preserves old imports; separately evaluate legacy/ Ledger QR compatibility. Do not treat generation as a transfer or assume upstream is an approved distribution channel.
- Web Push: backend standards-based endpoint allowlist includes Google FCM, Mozilla Autopush, Apple Push and Windows notification endpoint families. Verify which families occur in the actual active subscriptions using aggregate counts only, without exporting endpoint URLs, subscription IDs, keys or tokens. [Apple Web Push documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) confirms VAPID/encrypted delivery, and [Firebase privacy documentation](https://firebase.google.com/support/privacy) describes potential global processing; native WNS documentation is not proof of the terms applicable to browser-selected Web Push. The operator has not established a separate provider agreement. Review actual legal entity, roles, applicable terms, location and Chapter V safeguards for server-side delivery, rather than relying solely on consent or encryption.
- Distinguish GitHub/Docker Hub distribution and developer CI/Vercel testing from a production wallet or push request. Review actual hosting, mail and external infrastructure terms, including Orange and any operator-controlled service-specific accounts. Under [EDPB Guidelines 05/2021](https://www.edpb.europa.eu/system/files/documents/2023-02/edpb_guidelines_05-2021_interplay_between_the_application_of_art3-chapter_v_of_the_gdpr_v2_en_0.pdf), direct collection by a third-country controller from a data subject is distinct from a controller/processor making personal data available to another entity; the facts of each route (including automatic client requests and server-side push) determine the assessment. Do not infer exclusion of Chapter V from client-side implementation alone.

### Actual Web Push endpoint families — 31 December 2026

The operator ran a local read-only SQLite check on Debian-salon using the deployed storage keys and the backend's HKDF/AES-GCM subscription format. Only aggregate family counts were returned; no endpoint URLs, subscription IDs, account addresses, encryption keys or tokens were exported.

| Recorded subscription endpoint family | Production | Test |
| --- | ---: | ---: |
| Google | 7 | 7 |
| Apple | 1 | 1 |
| Mozilla | 0 | 1 |
| Microsoft | 0 | 1 |
| Other | 0 | 0 |
| Unverifiable | 0 | 0 |
| Total | 8 | 10 |

All 18 recorded subscriptions were classified. Google and Apple are therefore confirmed as recorded production destinations, while Mozilla and Microsoft are also recorded in the separate test backend. These are counts of subscription records, not unique people, successful deliveries, actual processing locations or verified importer identities. All four supported routes remain in the assessment; zero production records for a family at this instant does not exclude future use. The operator's check did not modify subscriptions or send notifications.

The aggregate check does not establish a provider role, importer or transfer safeguard. Keep the third-party and cross-border blocker open; no network, wallet, backend, consent or automatic failover behavior changed.


### Web Push provider terms and transfer mechanisms — 31 December 2026

Scope: standard browser-selected Web Push using VAPID, not a separately contracted Firebase, Azure Notification Hubs, native APNs or Windows Store developer service. The operator confirmed no separate push-provider agreement. Source review of backend `backend/delivery.py` shows `aes128gcm` payload encryption before HTTP POST to the validated endpoint, with VAPID audience, expiration and operator contact claims, TTL and urgency headers. Redirects are disabled. The provider can still see the destination identifier, sender metadata, delivery timing, message size and transport metadata. Amounts, if enabled, are in the encrypted notification; the provider is not sent the wallet seed, private key or account list in the delivery request. See [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291.html) and [RFC 8292](https://www.rfc-editor.org/rfc/rfc8292.html). This does not establish anonymity or legal transfer safeguards.

| Provider | Relevant public evidence | Remaining route-specific gap |
| --- | --- | --- |
| Google | [Chrome standards-based Web Push](https://developer.chrome.com/blog/web-push-interop-wins) identifies FCM as the push service. [Google transfer policy](https://policies.google.com/privacy/frameworks) describes global processing and DPF participation. The official [Google LLC DPF entry](https://www.dataprivacyframework.gov/participant/5780-1), as indexed by public search, reports active EU-US certification including non-HR data and a next certification due date of 13 September 2027. | Exact recipient entity for the browser-selected endpoint and scope of terms for the independent VAPID sender still to be confirmed. Firebase customer/processor terms must not be presumed applicable. |
| Apple | [Apple Web Push developer documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) confirms standards-based delivery without program membership. [Apple privacy policy](https://www.apple.com/fr/legal/privacy/fr-ww/) identifies Apple Distribution International Limited (Ireland) for data of EEA residents and describes SCCs for its international transfers, including potential US processing. | Verify that this entity/arrangement covers third-party Web Push server delivery, not merely Apple user data; no DPF certification established by this review. |
| Mozilla | [Firefox Web Push help](https://support.mozilla.org/fr/kb/notifications-web-push-firefox) describes random routing identifiers, encryption, IP retention of up to 90 days as stated by the provider, and Google messaging involvement on Android. [Firefox privacy notice](https://www.mozilla.org/fr/privacy/firefox/) identifies US-based Mozilla and servers, describes safeguards including SCCs where applicable, and provides dpo@mozilla.com for details. | Confirm sender-side applicability, recipient entity, onward processing and appropriate transfer mechanism. No DPF certification established by this review. |
| Microsoft | [Edge PWA push documentation](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/push) specifically supports standard VAPID Web Push, unlike native WNS registration instructions. The official [Microsoft Corporation DPF entry](https://www.dataprivacyframework.gov/participant/6474.html), as indexed by public search, reports active EU-US certification including non-HR data and a next certification due date of 31 August 2027. | Exact browser push recipient and scope of the certification/terms remain unverified. Do not equate browser-selected delivery with a separately contracted Azure service or native Windows app. |

DPF register limitation: direct text retrieval of the two participant pages yielded no substantive text (dynamic page rendering). The status and dates above are from indexed official register records, not an independently rendered live register verification. Recheck the live participant entry before relying on it; lack of a search result for Apple or Mozilla is not proof of non-participation. The [European Commission adequacy information](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en) describes eligible transfers to DPF participants, not an unconditional US adequacy finding.

Next step: seek route-specific written confirmation of (1) the legal recipient and role in independent VAPID sender delivery, (2) applicable terms and any necessary Article 28 arrangements, (3) processing/access countries and onward recipients, and (4) applicable Chapter V safeguards if required. If the necessary arrangements cannot be established, assess restricting or suspending the affected delivery route before approval. Do not characterize a provider as a processor or independent controller solely from browser selection, general privacy statements, or technical encryption. No provider contacted and no service changed by this review.

The user-facing notices remain draft and the five pending release blockers are unchanged. This is evidence for review, not a finding of compliance.


### Non-push external infrastructure and minimization options — 31 December 2026

This supplement records current branch source review and public provider evidence. No changes to the node registry, networking preferences, application behavior, mailbox or provider accounts were made.

- **Twister32 and community nodes:** current `src/assets/nodes.json` marks all five built-in nodes (Twister32, Rainstorm City, NanOslo, SomeNano and Nano.to) as eligible for failover, with the current default not pinned. The [SomeNano node operator's official page](https://node.somenano.com/) documents the actual RPC/WebSocket URLs and explicitly disclaims a service agreement and availability guarantee. The [Nano integration guide](https://docs.nano.org/integration-guides/) recommends a dedicated non-voting node for production integrations and distinguishes community public access from contracted availability. No applicable privacy terms or verified hosting/recipient identities were established for Rainstorm City, NanOslo or SomeNano. Domain suffix, latency and inferred nationality do not establish processing location. Proposed design for operator decision: pin Twister32 by default and require an informed explicit selection to permit third-party failover or multi-node ranking. Preserve custom node configuration and decentralization; test startup, persisted choices, local node discovery, WebSocket, PoW and failure behavior before adoption. Consider the availability consequence of having no automatic fallback when the selected node is down.
- **Nano.to:** the actual rendered pages [privacy](https://rpc.nano.to/privacy) and [terms](https://rpc.nano.to/terms) were read in a browser on 31 December, resolving the earlier text-retrieval limitation. The policy displayed an update date of **8 November 2026** (not the older indexed February policy); the terms displayed 9 February 2026. FWD Labs LLC identifies itself as a Wyoming company. Its policy claims EU-only processing for EU API connections, no stored RPC bodies, 90-day API usage log retention, and rate-limiting metadata; separate public-site analytics can collect connection metadata and retain journey events for 30 days. The provider describes both controller and processor roles without specifying the precise role for each Nault flow. Its terms describe a limited free tier without guaranteed uptime and restrictions on resale, abuse and redistribution of access. These are provider statements, not measured assurances about WebSocket, remote PoW, support/administrative access or the actual importer; EU server location alone does not establish that no disclosure to a US entity occurs. Seek route-specific role, location/access and transfer confirmation if used as an automatic fallback. User-selected use and any unlocked API credential need separate clear disclosure; do not treat encryption or a user-selected node as automatically resolving Chapter V.
- **CoinGecko:** `price.service.ts` performs a fixed anonymous GET at `api.coingecko.com/api/v3/coins/nano` with market-data query parameters, no wallet account IDs, fiat selection or API key in the URL (currency selection is local). No auth or user-specific wallet payload in this call. The [privacy policy](https://www.coingecko.com/en/privacy) describes possible international processing; the [API terms](https://www.coingecko.com/en/api_terms), [pricing](https://www.coingecko.com/en/api/pricing), and [license guidance](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses) distinguish keyless prototyping/free access from paid commercial use and require review of usage scope and public-display attribution. The operator's no-monetization policy is relevant but does not establish that a distributed free production app qualifies for the anonymous plan. Confirm permission/attribution rather than assuming a subscription is required or inserting a shared secret in distributed clients.
- **New CoinGecko opt-out defect:** the display-settings list provides a “None” currency with value `''`, while `PriceService.getPrice` deliberately skips a falsy currency. However `app.component.ts:updateFiatPrices` uses `getAppSetting('displayCurrency') || 'USD'`, converting the disabled value back to USD on startup and periodic refresh (five-minute timer). The display setting is therefore not a reliable network opt-out. Proposed correction: distinguish absent/uninitialized currency from an explicit empty setting, preserve enabled-currency refresh and error recovery, and cover startup, timer, re-enable and offline behavior with regression tests. No source fix in this documentation commit.
- **Nanonode.de:** `representative-monitor.service.ts` retrieves a single public representative list (`/api/v1/representatives`) without submitting individual wallet accounts. The service caches requests for 90 seconds and validates results locally; failure or stale data is unknown, not confirmation of node health. [Nano Hub](https://hub.nano.org/developer-tools/representative-monitoring/159) lists the service but is not the operator's policy. No verified provider-specific terms, identity or transfer arrangement found. Consider explicit opt-out for optional enrichment, preserving local comparison and unknown states.
- **Nano merchant assets:** the [official brand kit](https://assets.nano.org/) states that its listed badges/graphics may be copied under CC0 1.0, excluding trademark rights and separately licensed fonts, with no implied endorsement. It requests that badges link to nano.org, which the current merchant template already does. `receive.component.ts` nevertheless constructs externally hosted language-specific SVG URLs during merchant rendering; this can disclose IP, request timing and asset language. Proposed improvement: bundle the official verified badge variants locally, confirm each exact asset's provenance and license, retain accessible fallback and explicit outbound link with no referrer, and verify offline PWA/Electron rendering across 14 locales. Do not copy unverified historical or missing assets solely on the basis of the general license.
- **Orange mailbox:** the [consumer privacy policy](https://www.orange.fr/donnees-personnelles), section 6, permits possible non-EU processing and describes SCCs/binding corporate rules and supplemental protections. This supplements the operator-confirmed no-forwarding configuration, not proof of France-only storage or applicability to third-party correspondents' message data. Verify the actual consumer subscription terms and mailbox-related arrangements (including deletion, processor/controller roles where relevant, and any relevant hosting/transfer guarantees). Preserve approved manual 180-day-after-closure retention policy; do not request messages or credentials for this review.

Priority recommendation: correct the currency opt-out and remove avoidable network requests for merchant images, then agree policy for automatically selected external nodes separately from deliberate user selection. Assess unresolved Web Push, external infrastructure, distribution and contact-mail arrangements before approval. An explicit setting or privacy notice may improve transparency and choice but does not itself supply a required transfer mechanism. No provider contacted, no external service paid or contracted, no behavior changed; the five pending legal review items remain open.

### Maintainer-approved minimization changes — 31 December 2026

- The periodic CoinGecko refresh now reads the stored currency directly: an explicit empty currency means no market-data request on startup or periodic refresh; only an absent value defaults to USD. Re-enabling a currency retains the existing refresh and retry behavior. Suppress stale initial-price warnings when disabled. This fixes the discovered opt-out defect without altering the default currency, chosen provider, or other network flows. An already dispatched request is not retroactively cancelled.
- Merchant presentation now uses 13 unchanged, verified official Nano blue SVGs under relative local asset paths. The current [official brand kit](https://assets.nano.org/) lists Chinese (HK) but no Simplified Chinese badge; both existing Simplified Chinese candidates returned HTTP 404. Simplified Chinese and image-load errors use the existing localized local-symbol fallback, with no external retry. The explicit nano.org link remains with noreferrer/noopener. All SVGs were parsed and checked for external references/active content before bundling (French SVG contains a self-contained PNG texture); exact SHA-256 hashes, CC0 text and trademark caveat are distributed in assets/legal/third-party and desktop inventory. The Apache example no longer permits the unused asset host. The PWA service worker prefetches all merchant SVGs and the fallback symbol for first-use offline after successful installation; the French original is about 2.18 MB, retained unchanged. The PWA build verified the emitted 14-file prefetch group and all SHA-1 manifest hashes. No actual offline browser run claimed.
- Local source and spec TypeScript checks, Angular template compilation, production PWA build, all 14 translation dictionaries/asset hash checks, and 9/9 desktop legal tests passed using the exact branch source with locally available dependencies. Browser tests (including the new currency and badge scenarios) await CI or physical validation because local Chromium is missing and Playwright's browser download failed. No production service or legal status changed; all five pending items remain open. No new terms or commitments were accepted and CoinGecko attribution/usage-scope review is still outstanding.

### Maintainer decision — exclusive Twister32 RPC fallback (31 December 2026)

The maintainer selected Nano.to as the sole automatic alternative to an explicitly selected Twister32 RPC. The RPC retry candidate filter and settings activation guard now enforce the same closed pair: if the active explicit Nano.to selection subsequently fails, only Twister32 can be tried, preventing a cascade to a third operator. No proactive switch back is introduced. Existing failure validation, offline recovery, WebSocket endpoint updates and signed-block non-replay safeguards remain in place. The explicit `The best` mode, separately selected community/custom nodes and the independent authenticated PoW policy are unchanged. Public metadata/health ranking probes are distinct from wallet RPC failover and are not restricted by this change; no claim that other operators never receive a connection is made. Existing legal notice language on authorized fallback servers still applies. Nano.to recipient/transfer arrangements remain under review, and all five legal blockers and the publication gate remain intact.

### Data-source credit — maintainer-approved (31 December 2026)

The user approved explicit, localized credits for CoinGecko and Nanonode.de. The balance card (including the compact mobile account card) credits CoinGecko when fiat display is enabled; the full account balance also credits the source. Representative overview, sidebar health widget and settings directory credit Nanonode.de; the About page lists both sources. These are plain text HTTPS links opened only by user action, with noreferrer/noopener; no external logos, widgets or new network endpoint are added. The existing disabled-fiat request guard and the representative monitor's global-list-only request remain unchanged. The [CoinGecko API terms](https://www.coingecko.com/en/api_terms), [pricing](https://www.coingecko.com/en/api/pricing), and [23 November 2026 reuse guidance](https://support.coingecko.com/articles/4315804955-can-i-use-Coingecko-data-and-screenshots-for-my-website-book-etc) are relevant; the latter permits credited publications and describes the keyless public API, but the permitted scope of continuously updated noncommercial production builds still needs confirmation. No license agreement, paid plan or provider approval has been obtained. Nanonode.de is credited as the monitor source, not a local trust endorsement or verified uptime guarantee; provider terms/locations remain open. Attribution does not establish a Chapter V transfer mechanism. No changes to the draft notice status, pending legal items or release gate.


### Bitrequest — second RPC/WebSocket fallback (1 January 2027)

Supersedes the 31 December closed-pair decision above: the explicit Twister32/Nano.to/Bitrequest recovery group is closed and ordered (Twister32, Nano.to, Bitrequest, excluding the current or known unhealthy/incompatible node). No proactive switch back is introduced. The opt-in The best mode retains ranking; existing other explicit community selections do not acquire Bitrequest as an additional automatic recipient. No signed-block or work-generation request is automatically replayed. Bitrequest is not added to automatic PoW discovery or synthetic work probes.

- Official public RPC: https://www.bitrequest.app:57918/; WSS: wss://bitrequest.app:57928/. The operator's [node monitor](https://www.bitrequest.app/) invites use by Nano apps. Both tested without API credentials; the older 8020/8010 pair also responded, with a reported 5,000-request limit on 8020. No unlimited-use claim is made for 57918.
- Maintainer tests: RPC CORS preflight and actual responses, WSS subscription acknowledgement and ping/pong, equal block and cemented counts to Twister32 at the comparison instant, compatible wallet read responses. The attached local HAR of the manually selected node contains 108 HTTP 200 POST entries, 54 successful OPTIONS entries and a WSS 101 handshake. Two captured process response bodies contain successful hashes (one send and one receive); no RPC error was observed in the available response bodies. No addresses, signatures, hashes, tokens or HAR contents are retained here. The automatic failover itself remains to be tested.
- [Bitrequest privacy wiki](https://github.com/bitrequest/bitrequest.github.io/wiki/Privacy), maintainer-supplied snapshot dated 15 November 2026: the app declares local storage and no personal data stored on external servers; blockchain queries include public addresses. It describes the app.bitrequest.io API proxy, not specifically the bitrequest.app Nano RPC/WSS proxy. [Google Play](https://play.google.com/store/apps/details?id=io.bitrequest.app) identifies the developer in the Netherlands and declares no collection or sharing; [Apple App Store](https://apps.apple.com/us/app/bitrequest/id1484815377) lists the app. These declarations are not a certification of the Nano proxy, its retention, role, access or processing location. No route-specific contract, transfer assurance or availability commitment has been verified.
- The draft network-communications disclosures identify this additional recipient and the ordered fallback policy in all supported languages. The third-party recipient/transfer assessment and all remaining publication blockers remain open; no publication is approved.

### Chromium failover acceptance and PoW disclosure — 1 January 2027

Maintainer-reported Ubuntu-11400 Chromium tests: targeted Vitest 4 files / 144 tests passed before subsequent corrections; full Vitest 82 files / 778 tests and Playwright 51/51 passed after corrections. The final screenshots confirm the CoinGecko credit on the accounts page when fiat is enabled, its absence when disabled, and the Bitrequest preset. The submitted terminal output did not include a commit SHA; the PR head independently observed for this validation was `2b80855`.

A local HAR captured 113 entries. At 04:46:20 CET, Twister32 RPC requests failed from localhost (CORS) and Nano.to succeeded. At 04:53:30, after blocking Nano.to, wallet balance reads succeeded on Bitrequest; at 04:55:07 all three RPC paths failed; at 04:55:41, after unblocking Nano.to and blocking Bitrequest, wallet balance reads succeeded on Nano.to. In this capture Nano.to returned 19 successful RPC POSTs and two HTTP 101 WebSocket handshakes; Bitrequest returned 18 successful RPC POSTs and three HTTP 101 handshakes. This supports automatic RPC recovery and WebSocket reconnection in the observed directions, not actual delivery of WebSocket events, a real Twister32 outage or recovery to Twister32 on its authorized origin. No proactive failback, signed-block replay, production changes, or raw wallet/HAR data are claimed or retained in this review. Recipient roles, privacy/transfer assurance and actual production recovery remain separate checks.

The 14 draft network-disclosure sections now include the local-versus-remote PoW wording from `docs/windows-remote-pow.md` (#207/#208), including absence of mining remuneration, no external PoW-provider transmission of work parameters during local computation, and continuing necessary Nano network exchanges. Existing remote-provider and API-key disclosures are retained. The other sections, draft status and five pending legal identifiers are unchanged. Nine legal Node tests passed in an isolated fixture using the existing checkout's assets and 14 locale files; the release guard rejected the draft as expected. Translation/legal review, fresh CI and notarization of the final macOS candidate remain open.

### Targeted npm/native notice completion — 1 January 2027

Baseline: both CI license-inventory archives from Electron run
[53112958600](https://github.com/twister65/Nault/actions/runs/53112958600),
commit `7ea90ad7`, contained 27 non-dev-marked package-root notice gaps (20
distinct names). Linux had 1,031 installed entries and 72 total gaps; Windows
had 1,025 entries and 68 total gaps. All installed components declared a license.
The matching extracted Angular license file SHA-256 was
`7fc66539c53e705a808bf572e23b4cb932e0e3659c8ee710339829e75aec56cd`.
Neither nanocurrency nor hash-wasm appeared in these inventories.

The new distributed `assets/legal/third-party/NPM-SUPPLEMENTAL-NOTICES.txt`
preserves complete notices for eight exact package versions. Sources:

- imurmurhash 0.1.4 and isarray 1.0.0: installed README license sections.
- byte-base64 1.1.0: original complete MIT header in lib.js.
- hw-app-nano 1.3.0: installed copyright/Apache header in lib/api.js.flow;
  the companion Apache-2.0.txt is already distributed.
- node-hid 2.1.1: original permissive notice in src/HID.cc (both installed
  nested copies have identical source file SHA-256).
- @zxing/ngx-scanner 22.0.1, ngx-clipboard 16.0.0 and ngx-window-token 7.0.0:
  exact upstream tag license files; immutable Git blob digests and tag URLs are
  recorded alongside the texts.

The generator matches supplemental notices on exact package name, version and
declared license; it records them separately from package-root notices and never
substitutes a generic license based just on SPDX metadata. It additionally copies
the four original HIDAPI notice/license-choice files for each node-hid installation
and libusb/COPYING for each usb installation. The license choices are preserved,
not interpreted as proof of the license selected for any prebuilt binary; libusb
linkage and applicable source/relinking obligations still require review.

Local generation with the exact branch lockfile and available installed Linux
dependencies (using the previous CI Angular license file, not a fresh renderer
build) observed 1,031 installed entries, 63 unresolved items (18 non-dev-marked),
144 absent entries, nine supplemented lockfile paths and 14 nested native notice
files. The 18 remaining non-dev paths represent 12 distinct names: the two
@jsverse helpers, eight @ledgerhq package names (including repeated errors),
encode-utf8 and lazy-val. Exact upstream revision notices were not established
for those remaining entries; do not mark them cleared. Forty-five dev-marked
gaps remain; check actual bundled output rather than assuming non-distribution.

An independent packaged-ASAR report is now generated in Linux and Windows CI
after packaging. It identifies packaged npm manifests, correlates them with the
installed SBOM/review, hashes native modules inside the ASAR or its unpacked
tree, and records the presence and hashes of Electron and Chromium notices.
Its absence-of-manifest list does not prove a component is absent from bundled
renderer JS. It is not a binary-derived SBOM for linked shared libraries or the
whole OS/container, and the report covers the staging application directory,
not independently extracted final installers. A fixture verifies the
distinction between installed-only and packaged dependencies. For local macOS
use the same script with the packaged .app/Contents/Resources directory and an
output path, optionally supplying .app/Contents as the third argument.

Next: inspect these reports and final archives; verify native binary provenance,
remaining versioned notices and licenses of other assets; audit the Docker base
image and final macOS package. Publication remains blocked; no legal-review
pending item is cleared by this partial evidence.

### Versioned LedgerJS and Transloco notices — 1 January 2027

Reviewed the four downloadable inventories of the successful
[Electron run 53116668035](https://github.com/twister65/Nault/actions/runs/53116668035)
(commit `29e2d6a`). Linux/Windows staging ASARs each contained 325 npm manifests,
none unreadable. Sixty-four locations on each platform differed from the
installed SBOM paths, but every manifest had at least one exact name/version
candidate in the installed SBOM. This is consistent with dependency relocation,
not proof of identical files. After name/version correlation, twelve distinct
packaged libraries still had missing notice evidence. The report now records
identity candidates and propagates unresolved notice reasons from them, keeping
exact-path mismatches separate from notice gaps; it does not assert byte-level
identity. Electron and Chromium notices were present and nonempty. The native
module lists contained 30/27 installed ASAR or unpacked files (Linux/Windows),
including cross-platform libusb prebuilds and older Darwin node-hid files.

Nine of the twelve packaged libraries now have versioned supplemental license
evidence in the distributed NPM-SUPPLEMENTAL-NOTICES.txt:

- LedgerJS: devices 7.0.2, errors 6.11.0, and all six transports at 6.27.5.
  Each individual upstream `@ledgerhq/<package>@<version>` tag was queried
  for its package manifest and the common `libs/ledgerjs/LICENSE`. The
  manifest name, version and Apache-2.0 declaration matched; all eight
  license files share Git blob `8f71f43fee3f78649d238238cbde51e6d7055c82`.
  Preserve that exact upstream text once, linked from each versioned entry.
  No separate NOTICE or package-specific LICENSE was retrieved at the checked
  package, ledgerjs or (for NOTICE) repository root paths; this is a search
  result, not a guarantee of upstream absence. The Git blob is verified by
  a regression test. The installed gitHead could not be resolved in the
  ledger-live repository; the individual tags establish the license/version
  evidence instead. The unrelated old ledgerjs repository at that ref reports
  6.0.0-alpha.5 manifests, so was not used as the release source.
- Transloco utils 8.4.0: verified published-version manifest and root MIT
  license at [release commit 029ea692](https://github.com/jsverse/transloco/commit/029ea69286bde20de624a8c55949c87352bc2fb6).
  The license blob is `8408e3fcf5801e2c96338cef9ee2f8c679760690`.
  A second release commit b2b52b3 has the identical license and manifest blobs.
  The original copyright is retained.

Three packaged libraries remain unresolved:

| Package | Evidence | Missing |
| --- | --- | --- |
| @jsverse/utils 1.0.0-beta.5 | Installed manifest declares MIT and names Shahar Kazaz as author; the declared jsverse/utils source repository did not return a readable manifest/license. | Exact upstream copyright/license notice. |
| encode-utf8 1.0.3 | [Release commit b8e591da](https://github.com/LinusU/encode-utf8/commit/b8e591da66e5942caa59cf7b1922d91b95ed49ea), package manifest declares MIT; installed and upstream README do not contain a full license notice. | Original copyright and full license notice; LICENSE, license and LICENSE.md were not retrieved at the release ref. |
| lazy-val 1.0.5 | Installed and available upstream package manifest declares MIT and names Vladimir Krivosheev as author; readme contains no license notice. | Original copyright and full license notice; versioned source license not established. |

Do not invent copyright dates/owners or treat the generic MIT text and authors
listed in package manifests as proof of the original notice. Obtain maintainer
confirmation or evaluate a separately tested replacement if no published
notice can be established. No maintainer contact was initiated and no dependency
was changed in this review.

Local generation with the exact branch lockfile, available Linux installation
and prior Angular CI notice file reports 1,031 installed, 48 unresolved (three
non-dev paths), 144 absent, 24 supplemented paths, and 14 native notices.
Eleven desktop legal tests and translation validation passed. The new CI
artifacts will confirm that the three remaining notice gaps appear in the
packaged report on both platforms. This does not resolve native linked-library
provenance, remaining assets, final installers, Docker image or other legal
review items. Draft and publication gate remain unchanged.

### Vendored JavaScript and MuSig provenance — 1 January 2027

Reviewed four vendored libraries separately from npm SBOM results:

| Asset | Evidence | Review status |
| --- | --- | --- |
| `pow/nano-webgl-pow.js` | [Upstream 1.1.0 revision abb88b7](https://github.com/numtel/nano-webgl-pow/tree/abb88b7180b2f13d64d0609b09c4b56240a5fae5); manifest MIT, original LICENSE blob d4c99d95f5a3eae69bd58a1b1880ddd1567faabf. A source diff shows threshold scope, GPU dimensions (256 × 2 to 256 × 4) and whitespace changes. | Exact original MIT notice added to VENDORED-NOTICES; no runtime change. |
| `blake2b/blake2b.js` | Local header identifies BLAKE.js 1.0.1 and upstream [release commit 3f1e9b9](https://github.com/dcposch/blakejs/tree/3f1e9b9fb74e60b7ee9a4eed6f777773630660fb); package.json (blob f958c83b7d9f9188bcffa9d74761fd423dcb2b3c) and README (blob df1f4239b72586918c1b5fc43bd3c014b13bd521) both declare CC0. Current upstream MIT license from 2022 is not evidence for the 1.0.1 source. | Version-specific upstream attribution added, referring to the existing CC0 text. Adapted local file is not an exact release copy. |
| `tweetnacl/nacl.js` | Local source credits Dmitry Chestnykh and Devi Mandiri (2014), public domain, TweetNaCl 20140427. | Attribution added; exact upstream revision and modifications still need review. |
| `nanoidenticons.min.js` | Exact Git blob ebf24dcfe39f18d4a01cc89f5f6c3f498e40bdbc matches [upstream revision 79a6bc5](https://github.com/keerifox/nanoidenticons/tree/79a6bc5cf3f1a462229611179e3f82b4f14507c1), manifest version 2.0.0. The manifest declares MIT, while its README links to WTFPL. The original [Blockies package](https://github.com/download13/blockies) also declares MIT in its manifest, though its README differs. Neither checked repository provides a standalone root LICENSE file. | Maintainer direction: for Nault redistribution apply MIT attribution and full notice, credit Nanoidenticons and Blockies authors, and document the upstream metadata discrepancy without seeking clarification or reproducing the README's alternative license. This is a conservative compliance treatment, not a legal ruling or an assertion of exclusive licensing. |

**New unresolved release evidence: MuSig.** The distributed
`assets/lib/musig-nano/musig_nano.wasm.b64` file (SHA-256
`998d1667482772a00ce91d51ab8399d24463dbee3e20495a5f22189e4ce6f82f`
of the Base64 file, not decoded WASM) has a historical build script specifying
[PlasmaPower/musig-nano revision 7ab8c8d](https://github.com/PlasmaPower/musig-nano/tree/7ab8c8d0dcc604cab72f0d28e6ec5ca19851b156),
Rust 1.49.0, wasm32-wasi and the wasm feature. The pinned Cargo.toml
(blob 62b17a036ea21c67973b16befed1744cc3a17c4c) identifies Lee Bousfield,
version 0.1.0, publish=false and does not declare a license. README and
src/lib.rs were retrieved but do not supply a license notice; LICENSE,
LICENSE-MIT and LICENSE-APACHE were not retrieved at the pinned revision.
Cargo.lock is available (blob 7d0b0e665a0b3a31c9e5903a3ca5011b01ddc447),
but dependencies' licenses cannot establish permission for MuSig itself.
The build script identifies intended source, not a reproducible binary match.

This is an absence of verified redistribution evidence, not a finding of
infringement. Obtain explicit upstream licensing evidence for the pinned
source (including linked Rust dependencies and runtime), or evaluate a
separate, tested removal/replacement with publisher approval. Do not alter
multisignature behavior in this notice-only change.

Remaining assets include historical EOT/SVG fonts, legacy Emscripten PoW
assets and linked native components. No new legal item has been marked
cleared. The draft and publication block remain in effect.

### Retired multisignature implementation — 1 January 2027

The publisher explicitly approved removing MuSig Nano from v2.0.0 rather
than redistributing it with unresolved license evidence. Existing multisig
users must use an independently obtained compatible multisignature wallet
(such as upstream Nault, subject to availability) with their original
participating keys. This change does not migrate wallets, export keys,
redirect requests to external sites or change on-chain accounts.

Remove the historical Rust/WASM binary and build script, the dedicated
route/component/service, participant-based signing flow and cross-tab
hermes-channel dependency. Old participant parameters in both deep links
and direct sign URLs are rejected, not silently converted to ordinary
signing requests. Ordinary remote signing, software-wallet key derivation,
TweetNaCl/BLAKE2b and Ledger signing remain supported. Source provenance
records above remain as historical review evidence, not clearance of the
removed binary. The build verifies the absence of the retired assets and
the presence of both ordinary signing scripts. Reconfirm final packaged
inventories before closing the aggregate license review.

### Historical assets and exact package declarations — 1 January 2027

- Removed 14 EOT/SVG font conversions and their CSS sources (IE and legacy
  iOS only). All 21 inspected WOFF2, WOFF and TTF files are unchanged.
- Removed the unused legacy Emscripten PoW scripts and two copies of its
  WASM binary, the unused synchronous CPU method and commented worker code.
  Active optimized local CPU Wasm, WebGL and remote PoW remain unchanged.
  Local/remote renderer checks now reject the retired assets.
- The adapted TweetNaCl nacl.js is byte-identical to the original Nault
  source (Git blob 5bc03777904dcf368e1361274099931dda4e7188). Upstream
  Nault's root MIT notice (blob 45d220b3c79cf2538bbdc35b386a71b58ef29d7e)
  is retained. The TweetNaCl.js v0.13.3 README and nacl.js (blobs
  11bd3472c258d185918be63abcdb89f187230889 and
  b8edbbee692cdfaca53818a28f38ea33f5320a8b) identify the public-domain
  port; the precise ancestor revision is still unverified. No crypto change.
- Preserve exact installed MIT declarations and authors/repository credits
  for @jsverse/utils, encode-utf8 and lazy-val in VENDORED-NOTICES.txt;
  include standard MIT terms with explicit qualification. No separate
  original notice was found; do not mark as resolved in the generator or
  invent authors, copyright dates or text from an unrelated project.
- Local production PWA build passed; emitted 21 font files and only
  nano-webgl-pow.js in assets/lib/pow; local renderer check succeeded.
  Build and crypto checks passed (21 tests); TypeScript spec compilation
  passed. Browser/desktop CI and final artifact review remain required.

Review of the actual native bindings continues separately; the aggregate
license blocker and release gate remain in place.

### Retired native USB event dependency — 1 January 2027

The native Ledger worker imports node-hid and
@ledgerhq/hw-transport-node-hid-noevents, not the event-based
@ledgerhq/hw-transport-node-hid package or the direct usb package.
The latter two were only referenced by dependency declarations and
historical packaging/security smoke checks. WebHID, WebUSB, BLE, active
Ledger native transport and its node-hid copies are unchanged.

Before removal, both usb 1.9.2 and 2.0.3 shipped libusb 1.0.23 (nano
11397) sources and prebuilt bindings. The installed usb 2.0.3 Linux x64
glibc prebuild defined libusb_init and did not list libusb as a shared
NEEDED library, showing that merely copying the LGPL notice was not a
complete native distribution review. Removing the two unused dependency
roots removes both usb packages and their prebuilds from the lockfile;
npm offline lockfile resolution removed nine entries, adding none and
changing no retained package version. Security checks and native module
smoke tests now target the remaining consumers instead of loading the
removed modules. This is not a removal of Ledger USB functionality.

The remaining node-hid 2.1.1 and 2.2.0 contain HIDAPI with multiple
license choices; all upstream choices/notices remain preserved. The
source binding.gyp declares a static HIDAPI target and Linux system
-lusb-1.0 linkage, macOS IOKit/CoreFoundation/AppKit and Windows setupapi.
The actual packaged native binaries must still be checked for their
linkage and license obligations, and real Ledger USB on Windows/Linux
and Apple Silicon must be revalidated. Do not equate source build
configuration with proof of the prebuilt binary's linkage.

Twenty-three legal/security Node tests pass with the new lock. Desktop
TypeScript compilation passed. Final clean CI packaging and physical
acceptance remain pending; no license-review pending flag is cleared.

### Packaged HID acceptance and obsolete prebuild — 1 January 2027

Maintainer-tested candidate c342f8f974a674378a6c9534b623aa0abeb73bee
on Ubuntu with Electron 45.8.3: Chromium Vitest 82 files / 793 tests,
Playwright 54/54, crypto compatibility 11/11, build checks 10/10,
legal checks 15/15, 14 locales, and packaged native module load passed.
Both Ledger Nano S Plus and Nano X USB were tested; detection, account
read, hardware address verification, reconnection, application restart
with local authentication and absence of native crash were confirmed
by the maintainer. The diagnostic export confirms a successful
reconnection. No production transaction is claimed.

The maintainer inspected the four Linux x86-64 ELF modules in the
unpacked application with file and readelf -d. Both node-hid 2.1.1
(nested in LedgerJS) and 2.2.0 have a HID.node with dynamic NEEDED
libusb-1.0.so.0 and a HID_hidraw.node with dynamic NEEDED libudev.so.1.
All four also list libstdc++.so.6, libgcc_s.so.1 and libc.so.6; the
nested hidraw module additionally lists the ELF dynamic loader.
This confirms dynamic dependencies in these local binaries, not a
complete linked-code inventory or a legal conclusion for every target.

The same-commit GitHub Electron run 53145381001 and all applicable
PR CI checks succeeded. Its packaged inventory artifacts 18403174602
(Ubuntu) and 18403448522 (Windows) each list 317 package manifests, zero
unreadable manifests, Electron and Chromium notices present, 64
relocated identity candidates and three unresolved notice locations
(@jsverse/utils, encode-utf8, lazy-val). These are separate issues:
name/version relocation evidence is not an exact content match.
No packaged manifest lacks an installed identity candidate.

The local Linux package and both CI inventories also contain an
obsolete 144352-byte Mach-O Intel module at the nested node-hid
bin/darwin-x64-82/node-hid.node path; the CI copies have SHA-256
1969f4bdc7a878811f3ca6a9147175c6dcae11f4c3795ac2db9c53789b862b70.
The active node-hid implementation requests HID.node or HID_hidraw.node,
not node-hid.node. Exclude only the obsolete prebuild from packaging
(all normal and explicit test configs) and reject its presence in
the actual ASAR inventory. Retain all active bindings and notices.
The new matcher and ASAR rejection tests pass (16/16 legal tests).
No runtime source or dependency versions change. Fresh packaging CI
must verify the exclusion; physical Windows/macOS acceptance and
final linked native and other artifact evidence are still outstanding.
The draft publication block is unchanged.

### Post-exclusion packaged inventories and Docker evidence — 1 January 2027

All applicable CI checks on PR head 280b8e09c71f7aa2efbe51a7748f9294cc9599bf
passed. Angular 21 was skipped as expected. The Electron run 53148366561
produced packaged inventory artifacts 18405292428 (Ubuntu) and
18405905383 (Windows). Both were retrieved and inspected:
317 manifests each, zero unreadable manifests, Electron and Chromium
notices present, four Linux/two Windows active HID modules, and no
obsolete Intel node-hid prebuild. Independent confirmation of the
exclusion is complete for these CI packages. Windows imported library
and hardware checks and actual notarized macOS artifact review remain
open. There are 64 relocated package identity candidates per package
inventory, not 64 additional missing notices. Only three packaged
locations report missing root notices: @jsverse/utils 1.0.0-beta.5,
encode-utf8 1.0.3 and lazy-val 1.0.5. All are exact installed identity
matches. The committed MIT declarations/credits and text remain
qualified as original separate notices were not recovered. Do not
substitute unrelated licenses or remove these gaps merely to make
the report green. Their respective runtime parents are Transloco
8.4.0, qrcode 1.5.0 and electron-updater 6.8.12 (lazy-val also used
by packaging tools); avoid unreviewed transitive replacements.

Docker validation run 53148366487 passed for amd64 and arm64. Retrieved
BuildKit history records 18404779996 (amd64) and 18404074354 (arm64)
include SLSA build provenance with GITHUB_SHA
d517274654239060c4f80e8dc0a4534008e8d09f (PR merge build revision,
different from PR head). Both record the same base reference digests:

- node:24.22.1-bookworm: sha256:d862bb5d082c5ae0210ac07e8c0344cb8cf7bef6d78e9b8c50c179da923108ea
- nginx:1.30.5-alpine: sha256:0985e772fb9f729e6fa0980da05fca5d9c468e870eed43071545afa9d2e27d94

The Dockerfile now pins those observed digests while preserving both
version tags. Fresh CI must demonstrate resolution on both target
architectures. The ordinary validation run now retains an artifact
per architecture containing the actual image ID, revision, layer
identities, Dockerfile, installed APK database and package-declaration
report, Alpine version, served renderer/license files and checksums.
Collection uses a stopped container with no network. The APK fixture
tests and toolchain static checks passed locally. The report lists
missing declared licenses without inventing substitutes, rejects
malformed records, verifies nginx/musl presence and rejects Node/npm
runtime packages. This is initial runtime inventory evidence, not a
full image SBOM, source-offer analysis, signed provenance attestation,
or vulnerability scan. The base references are pinned to observed CI
evidence, not independently certified or current-security-approved.
The self-hosted backend has its own distribution review; this change
does not publish either image or change the release gate.

### Maintainer decision and pinned Docker runtime review — 1 January 2027

The maintainer explicitly accepted retaining @jsverse/utils 1.0.0-beta.5,
encode-utf8 1.0.3 and lazy-val 1.0.5, with the recorded MIT declarations,
available attribution and standard terms. This resolves whether to
replace the dependencies, not the underlying evidence gaps: original
separate notices remain unverified. Retain the unresolved notice
locations in the generated inventory and do not claim independent
legal clearance. No dependency or runtime change is made.

Docker validation run 53149655892 succeeded on both amd64 and arm64
with the pinned base references. Runtime inventory artifacts
18405103812 (amd64) and 18405992016 (arm64) were retrieved and all 14
recorded checksums verified in each. Both images report Alpine 3.24.2,
nginx 1.30.5-r1, 71 installed APK packages and zero missing declared
license fields. The name/version/origin/license sets agree across
architectures. The extracted renderer license inventory is identical;
the root license, vendored legal files and Dockerfile match the
repository copies. Neither runtime contains Node.js or npm. The
recorded build revision is 0c36a0cc7061cb43cda404167cf2cb89d7f9540e
(the PR merge build revision, not the branch head).

- amd64 image ID: sha256:88d006b80a5fc8e4cf2c76f321ba4a9674a8f5e5246a4ec84eef917ea12e17bb
- arm64 image ID: sha256:7e8423f51de9c15fcfc901d3f058f38fb22061953b8179051e40cd0888f40f6a

These locally built image IDs are not published registry manifest
digests. APK declarations include GPL/LGPL and custom terms; their
presence in the inventory does not establish fulfillment of notice
and corresponding-source obligations. Final image license/source
review, SBOM, provenance and security reviews remain separate
publication checks. No publication is authorized by this decision;
the draft release gate remains unchanged.

### Docker redistribution — exact source-input review, 1 January 2027

Examined both installed APK databases from run 53149655892, not a generic
Alpine package list. All 71 package identities (ignoring architecture),
origin versions and recorded aports commits agree across architectures.
65 packages (53 origins) have an aports commit; six nginx.org packages
lack that field, and have a package-owned COPYRIGHT path under
/usr/share/licenses. Those file paths are evidence of ownership, not
yet verified notice contents. No equivalent license-file path was found
in the APK ownership records for the other 65 packages by this check;
this does not rule out texts elsewhere.

22 packages, grouping into 15 source origins, have declarations containing
GPL, LGPL, MPL or custom terms (including alternative licensing choices).
The exact aports APKBUILD for each was retrieved from the Alpine Linux
repository at its recorded commit, matched to the installed origin/version,
and parsed without executing it. All 167 SHA-512 entries parsed successfully:

| Origin | Version | Recorded aports commit | SHA-512 entries |
| --- | --- | --- | ---: |
| alpine-baselayout | 3.7.2-r1 | [60a7585bbab2](https://github.com/alpinelinux/aports/blob/60a7585bbab2fa0f762504eb617dbca90216e31f/main/alpine-baselayout/APKBUILD) | 14 |
| aom | 3.14.1-r0 | [ca6a710df98a](https://github.com/alpinelinux/aports/blob/ca6a710df98ad5e2b596cf06b44cd82a5ceefc4e/main/aom/APKBUILD) | 3 |
| apk-tools | 3.0.8-r0 | [4588b452722b](https://github.com/alpinelinux/aports/blob/4588b452722bd4800efdc6cce4f6e980e02a997f/main/apk-tools/APKBUILD) | 2 |
| busybox | 1.37.0-r31 | [c3ef5d10e6ef](https://github.com/alpinelinux/aports/blob/c3ef5d10e6ef6528852c51f0564963e2f8c1be19/main/busybox/APKBUILD) | 75 |
| ca-certificates | 20260909-r0 | [eb7078df3a16](https://github.com/alpinelinux/aports/blob/eb7078df3a16d666e8f7723f94bb92e00d4b9236/main/ca-certificates/APKBUILD) | 1 |
| freetype | 2.14.3-r0 | [ad16b0afc1a3](https://github.com/alpinelinux/aports/blob/ad16b0afc1a315c4095a75ff72ebbe3cfa29b671/main/freetype/APKBUILD) | 5 |
| geoip | 1.6.12-r6 | [6db81e6559d6](https://github.com/alpinelinux/aports/blob/6db81e6559d66572861f28962c24459c4a583da1/main/geoip/APKBUILD) | 1 |
| gettext | 1.0-r0 | [a0b12dbf67fb](https://github.com/alpinelinux/aports/blob/a0b12dbf67fb047e79a1b76c6dfe6f2904d0d391/main/gettext/APKBUILD) | 5 |
| gcc | 15.2.0-r5 | [423a8ad043d0](https://github.com/alpinelinux/aports/blob/423a8ad043d07f2c7546c8ec3e2b0384cda360ae/main/gcc/APKBUILD) | 45 |
| libidn2 | 2.3.8-r0 | [8240e09aa2fd](https://github.com/alpinelinux/aports/blob/8240e09aa2fdd8f9979b2016be082273965aff0c/main/libidn2/APKBUILD) | 1 |
| libunistring | 1.4.2-r0 | [30d9f1934038](https://github.com/alpinelinux/aports/blob/30d9f19340385b2cd16eaf1cc6a9a8b30c4afe1c/main/libunistring/APKBUILD) | 1 |
| musl | 1.2.6-r2 | [f5640d3a10f6](https://github.com/alpinelinux/aports/blob/f5640d3a10f664c9119720c60515265d3d6f6d01/main/musl/APKBUILD) | 11 |
| pax-utils | 1.3.9-r1 | [c61801eeacb3](https://github.com/alpinelinux/aports/blob/c61801eeacb3ffcd9c2025b09e402153bb93fb39/main/pax-utils/APKBUILD) | 1 |
| xz | 5.8.4-r0 | [0c088d609f9f](https://github.com/alpinelinux/aports/blob/0c088d609f9fe69eedd6b4c7f4b99cdad847c20a/main/xz/APKBUILD) | 1 |
| zstd | 1.5.7-r2 | [3c6e2ee2b16f](https://github.com/alpinelinux/aports/blob/3c6e2ee2b16f403d53eab39c4426eb61f003c322/main/zstd/APKBUILD) | 1 |

These are verified recipe identities, **not downloaded or independently
verified corresponding-source archives**. For the next validation run the
APK report retains upstream URL and build commit; both architecture reports
extract the actual base-image license files from a stopped container.
A separate amd64-only validation step collects the 15 source candidates
dynamically from the APK data. It attempts files at exact aports commits,
then the matching Alpine release distfiles directory, and only retains
SHA-512-matching inputs. Missing or invalid inputs are explicitly recorded,
not substituted by newer versions. The collector does not execute recipes,
extract archives or change the runtime. CI source artifacts expire after
14 days and are not a public source distribution mechanism.

Legal review basis: [GPLv2 §3](https://opensource.org/license/gpl-2.0),
[GPLv3 §6](https://opensource.org/license/gpl-3.0),
[LGPLv2.1 §§4–6](https://opensource.org/license/lgpl-2.1),
[MPLv2 §3](https://www.mozilla.org/en-US/MPL/2.0/).
Do not infer that a free distribution, unmodified base image, package
metadata or source links alone satisfy these conditions. Preserve the MIT
license of the independent Nault renderer; distinguish the separate runtime
components and evaluate applicable linking/exception rules per component.
For all redistributed components, review and preserve exact notice texts,
including the custom AOM terms and multi-license components, and the six
nginx.org package notices. The optional/alternative licenses are not
silently selected or narrowed by the collection script.

Before publishing: reconcile source identities on both architectures;
review actual downloaded source material, package patches/configuration,
build/install scripts, any additional required inputs, library replacement
and applicable exceptions; resolve all gaps, and recover the original
notices for permissive and other packages as well. Make the required
corresponding source and notices durably available for the exact published
binary image, at no extra charge with clear directions alongside the image
(e.g. a matching source companion in the same Docker repository and a
versioned GitHub release archive). Do not rely on expiring CI artifacts,
unpinned URLs or a generic promise to provide sources. Verify actual public
access and hashes as part of the future release procedure. No publication,
licensing clearance or change to the draft release gate is made here.
The separate Web Push backend image still requires its own inventory/review.

### Verified full-image archives and migration to official Alpine Slim — 1 January 2027

Docker run [53151021744](https://github.com/twister65/Nault/actions/runs/53151021744)
succeeded. Retrieved artifacts 18406301600 (amd64 runtime), 18406012183
(arm64 runtime) and 18406481205 (amd64 source). Their published ZIP SHA-256
digests matched; all 20 + 20 runtime and 183 source checksum entries passed.
The 167 source inputs independently matched the SHA-512 entries of the 15
exact recipes and the actual installed package identities on both platforms.
The source archive was 135826892 bytes; the corresponding-source review
remains open, including package installation and trigger scripts outside the
checksum lists. The six actual nginx COPYRIGHT files matched byte-for-byte
across architectures. nginx-module-acme 1.30.5.0.4.1-r1 declared BSD-like
in APK metadata, but its packaged COPYRIGHT and the exact upstream
[v0.4.1 Cargo.toml](https://github.com/nginx/nginx-acme/blob/v0.4.1/Cargo.toml)
identify Apache-2.0. Do not equate APK declarations with exhaustive
license or statically linked dependency evidence.

The maintainer approved switching to the official nginx:1.30.5-alpine-slim
variant because the existing Nault nginx.conf does not load or use the
optional ACME, GeoIP, image-filter, njs or XSLT modules. No nginx
configuration or application source changes are necessary for the candidate.
The Node build-stage reference and installed npm toolchain remain unchanged.

On 1 January 2027 independently retrieved the Docker Hub tag metadata and
canonical OCI registry manifest bytes and SHA-256 verified the index,
both platform manifests, configuration and all seven compressed layer
blobs per platform (not merely the tag string).

- Index: sha256:32463212baf0e7d91aded2e9b843a4f2b9e017804b8c9d5bae7b51dcef64389c
- linux/amd64: sha256:1dcab0ce2a09f2f162804e5d06198736fd064d757e024d64f11d6bd57ee753f0
- linux/arm64: sha256:dc9c92072e79cb8afd2659380b6bdf16ad718c0710b3c9a6b1b57e0ab25836dd

The verified base layers each contain Alpine 3.24.2, nginx 1.30.5-r1
and 21 APK packages (14 origins; 13 aports plus nginx.org), all with
declared license fields. The two metadata sets agree ignoring architecture.
The Nginx COPYRIGHT file matches the previous full variant exactly
(SHA-256 4f72e2bccf0bcd839dd447ab6f359336f428caa1987a9afec2bc9ade5711658a).
The five optional nginx modules are absent, reducing the base APK inventory
by 50 packages (70.4%). All 21 retained package records match the full
variant, with no added or changed package identities. Compressed base layer sizes are 5736488 and 6093227
bytes for amd64/arm64 respectively, not complete Nault image sizes.
The new digest supersedes the earlier full Alpine reference; those earlier
results remain historical evidence only. No current security certification
is implied.

The new workflow checks actual slim runtime contents, fails if optional
nginx-module packages or Node/npm are present, extracts the retained nginx
notice, and collects all 13 aports origins including permissive packages.
The source collector now retrieves the exact tracked recipe directory from
the contents API, verifies Git blob identities and records SHA-256,
including install/trigger files not listed among source checksums. No
recipes or downloaded scripts are executed. The Alpine base metapackage
generates its package from APKBUILD without a separate source list; no
generic checksum bypass was added. The exact 13 recipes and directory
listings were retrieved and parsed locally: 136 SHA-512 source entries and
147 tracked packaging files (overlapping, not additive); the fresh CI is
needed to retrieve/verify every file for the new candidate. The official
nginx.org package is listed separately for review.

All local fixture and toolchain tests passed (5 source, 3 APK, 3 CI
toolchain tests). Final Nault image and integration smoke tests on both
architectures, the source/notice and durable distribution review,
security/SBOM/provenance, backend review and approval gates are still
outstanding. Do not publish from this draft.

### Slim Docker candidate — verified CI archives, 1 January 2027

Run [53152447782](https://github.com/twister65/Nault/actions/runs/53152447782) succeeded on both architectures at PR head `695efbd46ac12a9dc50f58190bd1df9a5cb1e940`; actual image revision is PR merge commit `812e6af70acd5d53714335ceb70695472f32b10d`. All applicable workflows succeeded (Angular 21 skipped). Publication and image export were skipped. Retrieved runtime artifacts 18407157035 (amd64), 18406069158 (arm64) and source artifact 18406848271; all three ZIP SHA-256 digests match GitHub metadata. Independently verified 15 + 15 + 297 SHA-256 manifest entries, 136 source SHA-512 entries and 147 packaging-file SHA-256 and Git blob SHA-1 identities against the included report. All 13 aports candidates report inputs verified with no gaps. Both runtime inventories contain 21 APK packages, no missing declared licenses, and identical package records ignoring architecture. All other runtime evidence files, including nginx COPYRIGHT and renderer notices, match byte-for-byte except the architecture-specific APK database, package report, image metadata and checksum manifest.

This closes the fresh slim CI and archive integrity checks only. The nginx.org package is outside the aports collection; exact nginx source/packaging, upstream notice completeness, corresponding-source sufficiency, durable public distribution, final security/SBOM/provenance and separate backend review remain open. No source recipe was executed. CI artifacts expire 15 January 2027. Keep draft and release gate unchanged; no publication or deployment.

### Publisher disclosure — maintainer request, 1 January 2027

Remove the personal name and email from the draft application notice metadata and the independent-developer-in-France attribution from all 14 localized introductions. The existing conditional display omits the corresponding rows when the fields are empty. Do not retain the former personal identity/contact in this distributed review. Historical mailbox verification does not establish a replacement public contact.

The maintainer subsequently requested removal of the separate software identity/contact gate. Restore the five existing pending items; the general final legal review and third-party/transfer assessment remain open. No finding of blanket GDPR exemption is made. GDPR Articles 13 and 14 require identification and contact details of the controller where applicable; see [CNIL, Chapter III](https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre3). Before approving or publishing, establish an appropriate identity and contact mechanism and verify the applicable legal requirements. No change to operational hosting disclosures, security reporting policy, or release approval. Earlier statements of completed identity/contact disclosure are historical only.

### Docker SBOM and security validation — implementation pending CI, 1 January 2027

The existing native amd64/arm64 Docker workflow now requests BuildKit metadata, retains SPDX JSON from the exact locally loaded image using pinned Trivy action v0.36.0 (ed142fd0673e97e23eac54620cfb913e5ce36c25), Trivy v0.70.0, and a full OS/library vulnerability report. It compares APK name/version pairs with the actual installed database and checks the image config ID against the build metadata and scan. Evidence is retained by architecture with checksums. The scan does not suppress unfixed vulnerabilities; HIGH/CRITICAL findings are visible on validation runs and block release publishing. Existing npm dependency checks remain separate (bundled JavaScript may not be discoverable from the image alone). Build metadata is not a signed registry attestation; base-material digests, scanner database freshness, final image provenance and completeness still require review. No scan result or approval is claimed until CI completes. No publication authorized.

### Public contact clarification — 2 January 2027

The maintainer authorizes the public project alias Twister32 and a previously verified email contact in the software notice. Put both at the end of the localized notice, with a mailto link. The MIT license and purely local use/distribution of source code do not in themselves require publishing the maintainer's civil identity in the app, but operation of public RPC/WebSocket/PoW/Web Push services entails a separate assessment under GDPR Articles 2, 4, 12–14. The public alias and usable email facilitate identification and contact; they are not a determination that the alias alone satisfies controller identification. See [CNIL information guidance](https://www.cnil.fr/fr/informer-les-personnes), [transparency guidelines WP260 rev.01, Annex](https://www.edpb.europa.eu/system/files/2023-09/wp260rev01_en.pdf) and [LCEN Article 1-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049568614). Non-professional online publishers may preserve anonymity under specified conditions; applicability to self-hosting and controller disclosure is not established by that exception. Final legal review remains pending. No civil name or home address added; no change to the release guard, approval or other pending items.

### Maintainer decision and master synchronization — 2 January 2027

The maintainer requests that disclosure of his civil identity not be a standalone software release blocker. The public alias Twister32 and clickable privacy/compliance/security contact remain present in all locales. The release guard requires approved status, cleared existing review items, complete locales and documented service policies, but does not require the maintainer's civil name or residential address. This is a software release-policy decision, not a finding of exemption from GDPR or LCEN or a legal approval of self-hosted services. Any applicable service-specific identification obligation remains to be examined. The five existing legal review items remain unchanged.

Merged master 49dd79b93f7f7068c5047cc4c12cf8d897a3bfa5 into the draft without rewriting history. The development-only diagnostics UI and removed GitHub-prefill action are preserved; all fourteen notice diagnostic sections adopt master wording with the fork name. Preserve the existing signing asset verification and tests, along with the new development diagnostic flag and tests. No publication or deployment.

### Public wording — 2 January 2027

Updated all 14 localized notices: Twister32 services are hosted in France on a personal Debian Linux server; omit the internal host name from the distributed notice metadata as well as visible text. The technical audit history above is retained. Bitrequest's public Nano node monitor invites third-party RPC/WebSocket use; its developer is listed in the Netherlands by [Google Play](https://play.google.com/store/apps/details?id=io.bitrequest.app). The [public privacy policy](https://www.bitrequest.io/privacy/) describes its application and app.bitrequest.io proxy, but does not specify the logging, retention or location of its separate public Nano RPC/WebSocket service. Do not equate developer location with server location. No independent assurance of route-specific terms or transfer safeguards; no change to fallback behavior or existing legal-review pending items.

### Public notice simplification — 2 January 2027

The maintainer approved six public sections instead of seven. The development-only diagnostic report section is removed from the shipped notice; backup export control is retained, and private vulnerability reporting remains in the final section immediately before the publisher/contact rows. This does not change diagnostic behavior, backup features or security policy. The USB SQLite backup statement now describes replacement at each successful daily backup, consistent with verified backend #9 retention and backup behavior. Former repeated transfer-review language is consolidated into the network/provider section, explicitly retaining uncertainty about recipient roles, processing locations and applicable safeguards including browser Web Push. All legal-review pending items and internal evidence remain unchanged. No general compliance or transfer assurance is inferred.
