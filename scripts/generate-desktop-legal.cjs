'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const noticeFile = /^(?:licen[cs]e|copying|notice|copyright|unlicense)(?:[._ -].*|[0-9]+)?$/i;
const isInside = (parent, child) => child.startsWith(parent + path.sep);
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function generateDesktopLegal(projectRoot = root, dist = path.join(projectRoot, 'dist')) {
  const pkg = readJson(path.join(projectRoot, 'package.json'));
  const lock = readJson(path.join(projectRoot, 'package-lock.json'));
  const output = path.join(dist, 'legal');
  const components = [];
  const unresolved = [];
  const supplemental = [];
  const nestedNativeNotices = [];
  const supplementalPath = 'src/assets/legal/third-party/NPM-SUPPLEMENTAL-NOTICES.txt';
  const supplementalText = fs.readFileSync(path.join(projectRoot, supplementalPath), 'utf8');
  // Only an exact name, version and declared license match can resolve the
  // package-root gap. The checked-in text includes its versioned provenance.
  const supplementalKeys = new Set([...supplementalText.matchAll(
    /^=== ([^\r\n]+) ===\r?\nDeclared license: ([^\r\n]+)\r?\nSource: [^\r\n]+\r?\n\r?\n(?=\S)/gm
  )].map(match => JSON.stringify([match[1], match[2]])));
  const absent = [];
  const notices = [
    'Nault third-party notices — installed dependency inventory',
    'This is not a binary-derived SBOM or a complete license clearance.',
    'Package-root, reviewed supplemental and selected nested native notices are preserved below.',
    'See docs/legal/release-review.md for review scope and remaining manual checks.',
  ];
  for (const [location, entry] of Object.entries(lock.packages || {}).sort(([a],[b]) => a.localeCompare(b, 'en'))) {
    if (!location) continue;
    // Package-lock entries must be local dependency paths, not arbitrary files.
    assert.match(location, /^node_modules\//);
    const dir = path.resolve(projectRoot, location);
    assert.ok(isInside(path.resolve(projectRoot, 'node_modules'), dir));
    if (!fs.existsSync(path.join(dir, 'package.json'))) {
      absent.push(location);
      continue;
    }
    const realDir = fs.realpathSync(dir);
    assert.ok(isInside(fs.realpathSync(path.join(projectRoot, 'node_modules')), realDir),
      'Dependency resolves outside node_modules: ' + location);
    const manifest = readJson(path.join(realDir, 'package.json'));
    const name = manifest.name || entry.name || location.split('node_modules/').pop();
    const version = manifest.version;
    assert.ok(typeof version === 'string' && version, 'Missing installed version: ' + location);
    assert.equal(version, entry.version, 'Installed version differs from lock: ' + location);
    const license = typeof manifest.license === 'string' ? manifest.license
      : typeof manifest.license?.type === 'string' ? manifest.license.type
        : typeof entry.license === 'string' ? entry.license : null;
    components.push({
      type: 'library', 'bom-ref': location, name, version,
      ...(license ? { licenses: [{ license: { name: license } }] } : {}),
      properties: [
        { name: 'nault:lockfile-path', value: location },
        { name: 'nault:development-only', value: String(entry.dev === true) }
      ]
    });
    const files = fs.readdirSync(realDir, { withFileTypes: true })
      .filter(f => f.isFile() && noticeFile.test(f.name))
      .map(f => f.name).sort();
    const texts = [];
    // Native npm packages contain independent vendored libraries. Preserve
    // their explicit license paths, not arbitrary nested node_modules files.
    const nativeFiles = name === 'node-hid' ? [
      'hidapi/LICENSE.txt', 'hidapi/LICENSE-bsd.txt', 'hidapi/LICENSE-orig.txt', 'hidapi/LICENSE-gpl3.txt'
    ] : name === 'usb' ? ['libusb/COPYING'] : [];
    for (const file of nativeFiles) {
      const candidate = path.join(realDir, file);
      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile() ||
          !isInside(realDir, fs.realpathSync(candidate))) {
        unresolved.push({ location, reason: 'Nested native notice missing: ' + file });
        continue;
      }
      const buffer = fs.readFileSync(candidate);
      const content = buffer.toString('utf8');
      if (!buffer.length || buffer.length > 4 * 1024 * 1024 || buffer.includes(0) || content.includes('\uFFFD')) {
        unresolved.push({ location, reason: 'Unreadable nested native notice: ' + file });
        continue;
      }
      nestedNativeNotices.push({ location, file });
      notices.push('\n=== Native library notice: ' + name + '@' + version + ' (' + location + '/' + file + ') ===', content);
    }
    for (const file of files) {
      const buffer = fs.readFileSync(path.join(realDir, file));
      // Never silently substitute a binary or enormous file for a text notice.
      if (buffer.length > 4 * 1024 * 1024 || buffer.includes(0)) {
        unresolved.push({ location, reason: 'Unreadable/non-text notice: ' + file });
        continue;
      }
      const content = buffer.toString('utf8');
      if (content.includes('\uFFFD')) {
        unresolved.push({ location, reason: 'Non-UTF-8 notice: ' + file });
        continue;
      }
      texts.push('--- ' + file + ' ---\n' + content);
    }
    // Preserve all installed notices, including build tools that may contribute
    // renderer code. Missing notices are evidence to review, not inferred licenses.
    if (!license || !texts.length) {
      if (license && supplementalKeys.has(JSON.stringify([name + '@' + version, license]))) {
        supplemental.push({ location, name, version, license, source: supplementalPath });
      } else {
        unresolved.push({ location, reason: !license ? 'No declared license' : 'No package-root notice found' });
      }
    }
    if (texts.length) notices.push('\n=== ' + name + '@' + version + ' (' + location + ') ===',
      ...texts);
  }
  assert.ok(components.length > 0, 'No installed packages found; install locked dependencies first');

  fs.mkdirSync(output, { recursive: true });
  fs.copyFileSync(path.join(projectRoot, 'LICENSE'), path.join(output, 'LICENSE'));
  fs.copyFileSync(path.join(projectRoot, 'src/assets/legal/notices.json'), path.join(output, 'notices.json'));
  fs.copyFileSync(path.join(projectRoot, 'docs/legal/release-review.md'), path.join(output, 'REVIEW.md'));
  for (const asset of [
    'src/assets/lib/base/DOMPURIFY-LICENSE',
    'src/assets/nano-community-representatives-LICENSE.txt',
    'src/assets/legal/third-party/VENDORED-NOTICES.txt',
    'src/assets/legal/third-party/UIkit-3.9.4-LICENSE.txt',
    'src/assets/legal/third-party/Montserrat-7.200-OFL.txt',
    'src/assets/legal/third-party/Apache-2.0.txt',
    'src/assets/legal/third-party/CC0-1.0.txt',
    'src/assets/legal/third-party/NANO-MERCHANT-BADGES.sha256',
    supplementalPath,
  ]) {
    notices.push('\n=== Vendored asset notice: ' + asset + ' ===', fs.readFileSync(path.join(projectRoot, asset), 'utf8'));
  }
  const angularLicenses = path.join(dist, '3rdpartylicenses.txt');
  if (fs.existsSync(angularLicenses)) {
    notices.push('\n=== Angular extracted licenses ===', fs.readFileSync(angularLicenses, 'utf8'));
  } else {
    unresolved.push({ location: 'dist/3rdpartylicenses.txt', reason: 'Angular extracted license file not found' });
  }
  fs.writeFileSync(path.join(output, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n') + '\n');
  fs.writeFileSync(path.join(output, 'SBOM.cdx.json'), JSON.stringify({
    bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
    metadata: { component: { type: 'application', name: pkg.name, version: pkg.version } },
    components
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(output, 'license-review.json'), JSON.stringify({
    scope: 'Installed lockfile entries, including development dependencies; not binary-derived',
    unresolved, absent, supplemental, nestedNativeNotices
  }, null, 2) + '\n');
  console.log('Desktop legal inventory: ' + components.length + ' installed entries, ' +
    unresolved.length + ' review items, ' + absent.length + ' absent dependencies');
  return { components, unresolved, absent, supplemental, nestedNativeNotices };
}
if (require.main === module) generateDesktopLegal();
module.exports = { generateDesktopLegal };
