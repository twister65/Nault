'use strict';
// Inspect an Electron *packaged application directory*, not node_modules at build time.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const asar = require('@electron/asar');

const digest = buffer => crypto.createHash('sha256').update(buffer).digest('hex');
const normalize = filename => filename.replace(/\\/g, '/').replace(/^\/+/, '');
const packageManifest = /^(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+package\.json$/;
const nativeFile = /\.(?:node|dll|dylib|so(?:\.\d+)*)$/i;
const noticeFile = /^(?:licen[cs]e|copying|notice|copyright|unlicense)(?:[._ -].*|[0-9]+)?$/i;

function inspectPackagedLegal(resources, distributionRoot = path.dirname(resources)) {
  resources = path.resolve(resources);
  distributionRoot = path.resolve(distributionRoot);
  const archive = path.join(resources, 'app.asar');
  const sbom = JSON.parse(fs.readFileSync(path.join(resources, 'legal/SBOM.cdx.json'), 'utf8'));
  const review = JSON.parse(fs.readFileSync(path.join(resources, 'legal/license-review.json'), 'utf8'));
  const entries = new Map(sbom.components.map(c => [c['bom-ref'], c]));
  const byIdentity = new Map();
  for (const component of sbom.components) {
    const key = JSON.stringify([component.name, component.version]);
    if (!byIdentity.has(key)) byIdentity.set(key, []);
    byIdentity.get(key).push(component['bom-ref']);
  }
  const unresolved = new Map();
  for (const item of review.unresolved) {
    if (!unresolved.has(item.location)) unresolved.set(item.location, []);
    unresolved.get(item.location).push(item.reason);
  }
  const packages = [];
  const nativeModules = [];
  const unreadableManifests = [];
  const archivePaths = asar.listPackage(archive).map(normalize).sort();
  // The retired signer must not be copied to the packaged application or
  // retained as a runtime dependency (including nested/unpacked ASAR paths).
  const retired = archivePaths.filter(filename => /(^|\/)(?:musig-nano|hermes-channel)(?:\/|$)/i.test(filename));
  if (retired.length) throw new Error('Retired multisignature assets in ASAR: ' + retired.join(', '));
  const obsoleteHid = archivePaths.filter(filename =>
    /(?:^|\/)node_modules\/node-hid\/bin\/darwin-x64-82\/node-hid\.node$/i.test(filename));
  if (obsoleteHid.length) throw new Error('Obsolete node-hid prebuild in ASAR: ' + obsoleteHid.join(', '));

  for (const filename of archivePaths) {
    const nativePath = filename.split('/').join(path.sep);
    const stat = asar.statFile(archive, nativePath, false);
    if ('files' in stat || 'link' in stat) continue;
    if (packageManifest.test(filename)) {
      const location = filename.slice(0, -'/package.json'.length);
      let manifest;
      try {
        manifest = JSON.parse(asar.extractFile(archive, nativePath).toString('utf8'));
      } catch {
        unreadableManifests.push(location);
        continue;
      }
      const installed = entries.get(location);
      const matchesInstalled = Boolean(installed && installed.name === manifest.name && installed.version === manifest.version);
      // Electron-builder may hoist or relocate packages. Name/version matches
      // are candidates, not byte-level identification of the packaged code.
      const installedCandidates = byIdentity.get(JSON.stringify([manifest.name, manifest.version])) || [];
      const reviewCandidates = matchesInstalled ? [location] : installedCandidates;
      const reviewReasons = [...new Set(reviewCandidates.flatMap(candidate => unresolved.get(candidate) || []))];
      packages.push({
        location, name: manifest.name || null, version: manifest.version || null,
        matchesInstalled, installedCandidates, reviewReasons,
        rootNoticeFiles: archivePaths.filter(p => p.startsWith(location + '/') &&
          !p.slice(location.length + 1).includes('/') && noticeFile.test(path.posix.basename(p)))
      });
    }
    if (nativeFile.test(filename)) {
      const bytes = asar.extractFile(archive, nativePath);
      nativeModules.push({ path: filename, storage: stat.unpacked ? 'app.asar.unpacked' : 'app.asar',
        bytes: bytes.length, sha256: digest(bytes) });
    }
  }
  // Electron's own and Chromium's notices are separate from npm notices.
  const runtimeNotices = ['LICENSE.electron.txt', 'LICENSES.chromium.html'].map(filename => {
    const candidates = [path.join(distributionRoot, filename), path.join(resources, filename)];
    const file = candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!file) return { filename, present: false };
    const bytes = fs.readFileSync(file);
    return { filename, present: bytes.length > 0, path: normalize(path.relative(distributionRoot, file)),
      bytes: bytes.length, sha256: digest(bytes) };
  });
  return {
    scope: 'Packaged Electron ASAR manifest paths, ASAR native binaries and Electron/Chromium notice files; not a linked-library or renderer bundle SBOM',
    packages, unreadableManifests, nativeModules, runtimeNotices,
    unresolvedPackagedLocations: packages.filter(p => !p.matchesInstalled || p.reviewReasons.length)
      .map(p => p.location),
    // Keep exact-path discrepancies open separately from actual notice gaps.
    // In particular, never infer byte-level identity just from name/version.
    relocatedCandidateLocations: packages.filter(p => !p.matchesInstalled && p.installedCandidates.length)
      .map(p => p.location),
    locationsWithoutInstalledIdentity: packages.filter(p => !p.installedCandidates.length)
      .map(p => p.location),
    unresolvedNoticeLocations: packages.filter(p => p.reviewReasons.length)
      .map(p => p.location),
    installedLocationsWithoutPackagedManifest: [...entries.keys()].filter(p => !packages.some(x => x.location === p))
  };
}

if (require.main === module) {
  const [resources, report, distributionRoot] = process.argv.slice(2);
  if (!resources || !report) throw new Error('Usage: node scripts/inspect-packaged-legal.cjs RESOURCES REPORT [DISTRIBUTION_ROOT]');
  const inventory = inspectPackagedLegal(resources, distributionRoot);
  fs.mkdirSync(path.dirname(report), { recursive: true });
  fs.writeFileSync(report, JSON.stringify(inventory, null, 2) + '\n');
  console.log('Packaged inventory: ' + inventory.packages.length + ' manifests, ' +
    inventory.nativeModules.length + ' native files, ' + inventory.unresolvedPackagedLocations.length + ' locations to review');
}
module.exports = { inspectPackagedLegal };
