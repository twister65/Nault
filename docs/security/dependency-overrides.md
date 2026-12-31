# Dependency security overrides

PR #10 includes Dependabot #8 and targets the protected `master` branch.
The dependency updates do not change wallet RPC, IPC or Ledger transport code.

The Angular 13 toolchain pins an obsolete Piscina release. Its override is scoped
under `@angular-devkit/build-angular` to Piscina 4.9.4, the patched 4.x release.
Angular uses the supported `run()` worker API; production renderer builds and the
full Angular test suite must pass before accepting the override.

The transitive `tar` override is 8.1.8, published on npm and above the 8.0.2
minimum reported by Dependabot for 19 alerts. tar 8 drops the Node stream API
and runtime dependencies of tar 7. Scope a node-gyp 13.2.0 override to
@electron/rebuild, because node-gyp 12 uses the removed stream interface.
node-gyp 13.2.0 supports tar 8 natively and requires Node ^22.22.2 ||
^24.15.0 || >=26.0.0. Electron Builder and Electron versions are unchanged.
The lockfile is updated from exact registry metadata, in both v2 sections;
verify with npm ci, a targeted audit, the new extraction tests, native-module
rebuilds (including cold header download), and Linux/Windows packaging before
merging. The override of node-gyp across its declared major is not claimed to
be compatible until these checks pass. Do not remove these overrides without
a fresh audit and compatibility checks.

References: https://github.com/isaacs/node-tar/blob/v8.1.8/CHANGELOG.md
and https://github.com/nodejs/node-gyp/blob/v13.2.0/lib/install.js.

Other scoped security fixes retain the existing major versions of cipher-base,
pbkdf2, sha.js and form-data. `@types/ws` stays at 8.5.3 for TypeScript 4.5.

On 19 October 2026, the regenerated lockfile audited at **zero critical** findings,
with 12 low, 52 moderate and 75 high findings still outstanding. This is not a
claim that all dependencies are vulnerability-free. The complete npm audit report
is uploaded by CI. Audit failures or incomplete reports block the required
`Merge gate`; high and lower findings need separate dependency modernization.

## undici follow-up (2026-12-13)

Following PR #136, node-gyp 13.2.0 introduced undici 8.4.1. Pin undici
8.14.1 for node-gyp and 7.30.4 for @electron/get, preserving their major
lines. The latter also addresses newer advisories affecting 7.30.1.
Both releases are published on npm; both lockfile v2 sections use registry
integrity metadata. tar 8.1.8 and node-gyp 13.2.0 stay unchanged.
Verify npm ci, consumer resolution and local HTTP smoke tests, native build
and packaging, and the complete advisory report before merging.
References: https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c
and https://github.com/nodejs/undici/security/advisories/GHSA-pj2v-wx4q-45vc.

## minimatch follow-up (2026-12-13)

Dependabot #262 and #263 require minimatch >=11.0.8. Use the published
11.0.13 release for the five existing modern resolutions, keeping the scoped
9.x/10.x consumer overrides and the legacy 3.1.5 and 5.1.9 copies unchanged.
The updated release requires @isaacs/nonrecursive-glob-match ^1.1.0;
resolve 1.1.0, with no additional dependencies. Existing brace-expansion
versions are unchanged. Validate npm ci, targeted npm audit, existing glob
and Electron universal compatibility tests, literal escape matching, and
Angular/Electron builds before merge. The v2 lockfile is updated using exact
published npm metadata, not regenerated locally.

## css-what follow-up (2026-12-13)

Dependabot #292 requires css-what >=8.1.0. Pin 8.1.0 for the existing
beasties and css-select consumers of Angular build. The release has no runtime
dependencies and retains Node >=20.19.0. Preserve Angular and all other
package versions. Verify consumer resolution, selector parse/stringify
round trips, escaped structural delimiters, npm ci, targeted npm audit and
Angular/Electron builds. The lockfile uses exact published npm metadata in
both v2 sections; it was not regenerated locally.

## glob follow-up (2026-12-13)

Dependabot #286 requires glob >=14.0.6. Use the published 14.0.9 release
(14.x maintenance line); upstream src/ignore.ts escapes root braces with
magicalBraces and applies the 10,000 default brace expansion limit. Keep
minimatch 11.0.13 for glob, with path-scurry 3.0.1 and minipass 7.1.3.
Remove orphan glob 7 dependencies fs.realpath, inflight and path-is-absolute.

Karma 6.4.4, ASAR 3.4.1 and rimraf 2/3 still use callbacks or synchronous
Glob.found. The version-checked postinstall script rewrites only five known
consumer imports to a local compatibility adapter, which delegates matching
to the patched glob. It does not patch glob, use a loader hook, or alter
wallet runtime. It is idempotent and rejects unexpected imports/versions.
After npm ci --ignore-scripts, explicitly run npm run prepare:glob-compat
before invoking legacy consumers directly. Standard npm test, desktop:local,
release and test:dev-tool-security scripts also run the preparation step.
Docker copies the two scripts before installation. The v2 lockfile uses
published registry metadata, not a local npm regeneration.

Validate clean npm ci, targeted audit, literal braced-root absolute ignores,
callback/sync compatibility, ASAR and rimraf smoke tests, full Karma suite,
Linux/Windows packaging, and Docker before merging. Treat this as a temporary
bridge until the legacy consumers can migrate to native modern glob APIs.
Reference: https://github.com/isaacs/node-glob/blob/v14.0.9/src/ignore.ts

Karma FileList also requires legacy Glob.statCache entries for each matched
filename. The adapter now reads actual filesystem metadata with statSync;
no synthetic timestamps are used. A direct Karma FileList integration test
checks preprocessing, exclusions and modification times.

## tar and minimatch follow-up (2026-12-30)

Dependabot #336 reports unsafe symlink extraction in tar 8.0.0–8.1.8
on Linux and macOS. The automatic update is blocked by the previous tar
pin and electron-builder's dependency graph. Pin tar 8.2.3 (above both
8.1.9 and Dependabot's recommended 8.2.2 update path). Preserve the
Electron 45.8.2, electron-builder 26.18.0 and node-gyp 13.2.0 resolutions.

GHSA-p9q2-3w37-w9wr reports denial of service in minimatch 11.0.0–11.0.24.
Pin 11.0.31 for all six existing modern consumers; the new dependency
ranges require brace-expansion 5.1.6 and @isaacs/nonrecursive-glob-match
1.1.14. Keep legacy minimatch 3.1.5 and 5.1.9 unchanged. The v2 lockfile
is regenerated with npm 12.2.3, retaining all unrelated resolutions.

Validate npm ci, actual consumer tar file/stream extraction and glob APIs,
legacy ASAR compatibility, targeted audit (including tar and brace-expansion),
Angular regression, and Windows/Linux packaging before merge. Physical
macOS ARM64 packaging remains part of the v2.0.0 release validation.
No vulnerability is dismissed or suppressed; this is a build-tool update,
not a release, deployment or Docker Hub publication.

References: https://github.com/twister65/Nault/security/dependabot/336
and https://github.com/advisories/GHSA-p9q2-3w37-w9wr.

## Electron 45.8.3 follow-up (2026-12-31)

The Angular 22 audit flagged glob 14.0.9 (GHSA-ph72-6qx5-m2gq and
GHSA-w4g8-mp59-hhc3). Use glob 15.0.20 with its required path-scurry
4.1.8 and existing minimatch 11.0.31; glob and path-scurry no longer
require minipass or the nested lru-cache. Retain the pinned legacy
ASAR adapter and verify its callback, sync and packaging behavior.

The same audit also identified js-yaml and ws denial-of-service advisories.
Pin js-yaml 4.3.3 (GHSA-2xrw-5p2q-h55j) within major 4 for the updater
and build tools, and ws 8.23.4 (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr,
GHSA-8862-65x6-997w and GHSA-25qv-j4h4-x525) within major 8 for Vitest.
The targeted audit includes both packages; no advisory is suppressed.
