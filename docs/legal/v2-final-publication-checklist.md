# Nault by Twister v2.0.0 — final publication review

Opened 2027-01-02. Depends on technical integration of [#202](https://github.com/twister65/Nault/pull/202). The maintainer has authorized the technical merge separately from release approval. Source of truth for detailed evidence: [#202 technical checkpoint](https://github.com/twister65/Nault/pull/202#issuecomment-8313333401) and `docs/legal/release-review.md` after integration.

The five pending keys in `src/assets/legal/notices.json` remain unresolved. Never change the notice to approved, remove a pending key, change release configuration, create a version tag, publish an image or deploy on the strength of this checklist alone. The following items require evidence and explicit approval.

## Third-party and cross-border data review
- [ ] Establish actual data fields, purposes, recipient roles, logging and retention, processing/access locations and applicable safeguards for the enabled service routes, especially Nano.to, independent Bitrequest proxy and browser-selected Web Push providers. Distinguish direct client requests from Twister32-operated services.
- [ ] Document applicable terms for optional external data sources and any remaining cross-border flows. Preserve the maintainer-approved fallback behavior unless separately changed.
- [ ] Confirm applicable operator identification/contact requirements without reinstating a standalone civil-name software check.

## License and binary notices
- [ ] Complete separate official nginx.org package source and notice verification for the exact distributed build; document required corresponding-source distribution and durable availability.
- [ ] Review remaining notice gaps for @jsverse/utils, encode-utf8 and lazy-val without representing declared MIT licenses as recovered original notices; verify obligations against the final artifacts.
- [ ] Verify distinct Web Push backend license/SBOM/provenance where distributed.

## Trademark review
- [ ] Confirm asset/license provenance and permitted use of Nano, Ledger, Bluetooth and other marks; retain attributions and avoid implying endorsement. Record scope and any unresolved rights questions.

## MiCA and CRA qualification
- [ ] Assess free MIT software distribution separately from publicly operated RPC, WebSocket, PoW and Web Push services; establish actual activities, lack of monetization, local wallet signing and any applicable obligations. Do not assert a categorical exemption.
- [ ] Record sources: [MiCA](https://eur-lex.europa.eu/eli/reg/2023/1114/oj), [CRA](https://eur-lex.europa.eu/eli/reg/2024/2847/oj).

## Final legal review and publication
- [ ] Review all 14 localized notice versions for accuracy and equivalence; confirm the public project alias/contact and factual service disclosures.
- [ ] Preserve the confirmed #214 manual wallet acceptance; actual iPadOS Web Push delivery is separate and must not be inferred from simulated notification injection.
- [ ] Record approval and evidence for each pending key. Update the notice and verify legal guard/tests only after those approvals.
- [ ] Confirm final release version, build inputs, image digests, SBOM, security scan, signatures/notarization and attestations for the applicable distribution stage. Keep publication separate from merging code.
- [ ] Obtain explicit maintainer approval for enabling publication and releasing v2.0.0 on GitHub and Docker Hub; inspect final published artifacts and provenance. No publication is authorized by opening this PR.
