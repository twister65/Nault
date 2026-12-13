'use strict';
// Deliberately limited adapter for pinned development consumers of glob 7.
// All matching is delegated to the patched glob 14 implementation.
const modern = require('glob');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

function optionsFor(options = {}) {
  const { sync, nosort, silent, strict, ...rest } = options;
  if (rest.nonull || rest.withFileTypes) {
    throw new Error('Unsupported legacy glob option in Nault build tooling');
  }
  return {
    ...rest,
    windowsPathsNoEscape: rest.windowsPathsNoEscape ?? (process.platform === 'win32')
  };
}

function resultFor(results, options) {
  const files = process.platform === 'win32'
    ? results.map(file => file.replace(/\\/g, '/'))
    : results;
  return options.nosort ? files : files.sort((a, b) => a.localeCompare(b, 'en'));
}

function glob(pattern, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  options = options || {};
  if (typeof callback !== 'function') throw new TypeError('Legacy glob callback required');
  Promise.resolve().then(() => modern.glob(pattern, optionsFor(options)))
    .then(files => resultFor(files, options))
    .then(files => callback(null, files), error => callback(error));
}

glob.glob = glob;
glob.sync = (pattern, options = {}) => resultFor(modern.globSync(pattern, optionsFor(options)), options);
glob.hasMagic = (pattern, options = {}) => modern.hasMagic(pattern, { ...optionsFor(options), magicalBraces: true });
glob.Glob = class LegacySyncGlob {
  constructor(pattern, options = {}) {
    if (options.sync !== true) throw new Error('Only synchronous legacy Glob is supported');
    this.found = glob.sync(pattern, options);
    // Karma 6 reads mg.statCache[filename].mtime for every matched file.
    // Keep the exact returned keys and obtain real filesystem metadata;
    // a disappearing file must fail the refresh rather than fake a timestamp.
    this.statCache = Object.create(null);
    const cwd = options.cwd instanceof URL ? fileURLToPath(options.cwd) : (options.cwd || process.cwd());
    for (const filename of this.found) {
      this.statCache[filename] = fs.statSync(path.resolve(cwd, filename));
    }
  }
};

module.exports = glob;
