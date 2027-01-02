# Docker Hub release publishing

Image repository: [`twister32/nault`](https://hub.docker.com/r/twister32/nault).

Normal pushes (including tags) and pull requests only build and test both Linux architectures. They do not authenticate to Docker Hub for this fork.

## Enable publication only after acceptance

Before enabling, complete the real PWA/backend integration with a private RsNano node in an isolated lab, review licenses, base-image digests, vulnerability reports, SBOM, provenance and backup/restore requirements. CI also builds a pinned Web Push backend candidate including the merged 180-day retention policy and tests it with the actual PWA image on each architecture. This synthetic stack uses disposable credentials, blocked backend egress, no live RsNano node, and disabled enrollment and delivery. The checks exercise same-origin config, SPA routing, worker manifest, private-route isolation and SQLite persistence across recreation; they do not prove live notification delivery or replace the release reviews. The legal release gate and exact package/lockfile version match are mandatory; merge and complete the legal review before releasing.

In GitHub repository settings:

- Repository secrets: `DOCKERHUB_USERNAME` (twister32) and `DOCKERHUB_TOKEN` (dedicated read/write PAT). Never expose these in logs, builds or public PRs.
- Under **Environments**, configure `dockerhub-release` with release-tag restrictions and required reviewers where supported. The publication job uses this environment; it does not itself configure approval rules.
- Keep Actions repository variable `DOCKERHUB_PUBLISH` unset or `false` until the maintainer authorizes production publishing. Set it to the literal value `true` only after acceptance.
- In Docker Hub, configure specific version tags as immutable if available (for example regex `^[0-9]+\.[0-9]+\.[0-9]+$`). The workflow additionally refuses to replace an existing exact version tag or proceed on ambiguous registry responses.

## Trigger

Publish the stable GitHub Release for a tag matching `vMAJOR.MINOR.PATCH`, on a commit contained in `master`. Drafts, prereleases, non-version tags, and versions below 2.0.0 cannot publish. A released event triggers publishing only when enabled. GitHub may suppress release events generated using its own workflow token; in that case manually dispatch the workflow on the **release tag**, using a maintainer account:

```sh
gh workflow run docker-hub.yml --repo twister65/Nault --ref v2.0.0 -f publish=true
```

The version above is illustrative. A manual dispatch does not bypass the enable flag, stable published GitHub Release check, tag/commit ancestry check or platform tests. A regular manual validation uses `publish=false` and never logs in.

The release job downloads only the exact archives tested in this run, verifies SHA-256, architecture and revision labels, pushes the architecture-specific tags and assembles the canonical multi-architecture version tag from their registry digests. It verifies both digest/platform entries. Example: `twister32/nault:2.0.0` (plus `-amd64` and `-arm64` staging/platform tags). No floating `latest` or major/minor aliases are created yet; use the exact version or verified digest. Failed publication can leave architecture tags behind; investigate before retrying. Do not remove or overwrite a published version to retry.

See [isolated KVM validation](docker-kvm-validation.md) before merging. The pinned backend candidate must be reviewed and kept compatible with the final backend release.

After publication, verify the manifest and pull on both architectures:
```sh
docker buildx imagetools inspect twister32/nault:2.0.0
docker pull twister32/nault:2.0.0
```

The tested image archives do not include BuildKit SBOM or provenance attestations; these and vulnerability scans remain explicit release-review tasks. No Docker Hub publication is needed to validate CI, and no Web Push notification or deployment hook is triggered by building/pushing these images.

## Runtime third-party redistribution (review pending)

The Nault renderer remains MIT-licensed; that does not remove obligations
for the nginx/Alpine components in the distributed container. The validation
workflow retains exact APK identities and original image license files for
both platforms, plus an amd64 source-input review artifact for all Alpine origins,
including permissive packages and tracked packaging files. The separate
nginx.org package is reviewed using its original package notice. Inspect and compare both architecture
inventories before relying on one source bundle. A successful CI job does
not certify that all license notices or corresponding sources are complete.

Before enabling publication, resolve the source/notice review in
[release-review.md](legal/release-review.md). Prepare a durable,
versioned source companion for the exact image (including required sources,
patches, build/install scripts and copyright/license notices) in the same
distribution channel, with clear source access directions alongside the
binary, and verify public retrieval and checksums. The CI artifacts expire
and must not be used as the public distribution mechanism. Document the
published image/architecture digests and associated source archive digest.
Do not enable publishing until the source and notice obligations and the
separate security, provenance and SBOM checks have been reviewed.
