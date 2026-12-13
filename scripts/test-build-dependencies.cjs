// Exercise the actual consumer-resolved tar 8 APIs used by Electron packaging
// and node-gyp 13. Keep file and streaming extraction checks fail-closed.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pipeline, finished } = require('node:stream/promises');
const { createRequire } = require('node:module');

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nault-tar-'));
  try {
    await fs.mkdir(path.join(root, 'source'));
    await fs.writeFile(path.join(root, 'source', 'test.h'), 'nault compatibility\n');
    await fs.writeFile(path.join(root, 'source', 'ignored.txt'), 'filtered');
    const archive = path.join(root, 'test.tgz');
    await require('tar').create({ gzip: true, file: archive, cwd: root }, ['source']);
    for (const consumer of ['node-gyp', '@electron/rebuild', 'app-builder-lib']) {
      const consumerRequire = createRequire(require.resolve(consumer));
      const tar = consumerRequire('tar');
      assert.equal(consumerRequire('tar/package.json').version, '8.1.8', consumer);
      for (const mode of ['file', 'stream']) {
        const destination = path.join(root, consumer.replace('/', '-') + '-' + mode);
        await fs.mkdir(destination);
        const options = { cwd: destination, strip: 1, strict: true, filter: name => name.endsWith('.h') };
        if (mode === 'file') {
          // app-builder-lib and node-gyp's local archive path.
          await tar.extract({ ...options, file: archive });
        } else {
          // node-gyp 13 uses an async pipeline destination, not a tar 7
          // writable stream. Drain the remaining bytes before completing.
          await pipeline(createReadStream(archive), async source => {
            await tar.extract({ ...options, input: source.iterator({ destroyOnReturn: false }) });
            await finished(source.resume());
          });
        }
        assert.equal(await fs.readFile(path.join(destination, 'test.h'), 'utf8'), 'nault compatibility\n');
        await assert.rejects(fs.stat(path.join(destination, 'ignored.txt')), { code: 'ENOENT' });
        console.log('PASS tar 8 ' + mode + '/strip/filter through ' + consumer);
      }
    }
    const rebuildRequire = createRequire(require.resolve('@electron/rebuild'));
    assert.equal(rebuildRequire('node-gyp/package.json').version, '13.2.0');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
