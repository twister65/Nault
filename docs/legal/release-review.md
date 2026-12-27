# Desktop release compliance review — v2.0.0 (draft)

Scope: Nault by Twister, Electron macOS and Windows; Linux packaging and a prospective
Ubuntu Snap Store channel are included where notices are shared. The maintainer confirms:
free of charge, no commission, subscription or paid affiliation; individual publisher in
France; distribution via GitHub, with Snap Store separately planned. No Mac App Store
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
- [ ] Confirm whether the proposed Snap Store channel is suitable, its publisher terms,
  metadata, permissions, data use, review and packaging requirements. No Snap publication
  is part of this PR.
- [ ] Approve the French and English source notices and review all 12 additional draft
  translations for semantic and legal equivalence before publication. Update every locale together.
  `src/assets/legal/notices.json`, clear the pending review list and only then approve it.

## Twister32 technical audit — 2026-12-27 (preliminary)

The server-side inventory confirms daily Apache log rotation with 14 archives, compression
and empty logs not rotated. This is a rotation count, not a guaranteed maximum age.
The combined log format includes remote host/IP, time, request line, status, response size,
referrer and user agent. ModSecurity is configured for relevant-only audit logging, with
request/response body inspection enabled and audit parts that may include headers and
bodies. Verify effective per-route exceptions and redaction, particularly for RPC/PoW
and authentication data; do not assume that payloads are never logged.

Persistent systemd journals contain entries dating back to November 2026, and a daily
system backup is scheduled. Confirm journal limits, actual fields recorded by each service,
backup inclusion/exclusion and deletion policy before stating a definitive retention
period. No raw access log contents are included in this review. No service changes were
made by the inventory. The retention and processing blockers remain open.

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
- [Snap Store documentation](https://snapcraft.io/docs/)
- [Nano.to terms](https://rpc.nano.to/terms) and [privacy policy](https://rpc.nano.to/privacy)

This is a technical/documentary review, not a legal opinion or a statement that all
requirements are satisfied. Reassess the scope if monetization, custody, service
operation or distribution channels change.
