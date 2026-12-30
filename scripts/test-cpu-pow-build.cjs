'use strict';
// Run against the actual production build, not a mock worker or a development server.
const { chromium } = require('playwright');
const { blake2b } = require('blakejs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

(async () => {
  const dist = path.resolve(process.argv[2] || 'dist');
  const licenses = fs.readFileSync(path.join(dist, '3rdpartylicenses.txt'), 'utf8');
  assert.doesNotMatch(licenses, /^Package: nanocurrency\s*$/m);
  assert.doesNotMatch(licenses, /^Package: hash-wasm\s*$/m);
  const workers = fs.readdirSync(dist).filter(name => /^worker-[A-Z0-9]+\.js$/.test(name));
  const worker = workers.find(name => fs.readFileSync(path.join(dist, name), 'utf8').includes('workerIndex'));
  assert.ok(worker, 'Missing bundled CPU PoW worker');
  assert.match(fs.readFileSync(path.join(dist, worker), 'utf8'), /WebAssembly\.instantiate/);
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(csp, 'Missing production CSP');
  const server = http.createServer((request, response) => {
    if (request.url === '/') {
      response.writeHead(200, {'Content-Type': 'text/html', 'Content-Security-Policy': csp[1]});
      response.end('<!doctype html><title>Local CPU PoW test</title>');
    } else if (request.url === '/' + worker) {
      response.writeHead(200, {'Content-Type': 'text/javascript', 'Content-Security-Policy': csp[1]});
      response.end(fs.readFileSync(path.join(dist, worker)));
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {});
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    // Reduced difficulty for deterministic CI latency; independent 64-bit validation below.
    const threshold = 'fff0000000000000';
    const root = '00'.repeat(32);
    const results = await page.evaluate(async ({worker, threshold, root}) => {
      const run = workerIndex => new Promise((resolve, reject) => {
        const instance = new Worker('/' + worker);
        const timer = setTimeout(() => {
          instance.terminate();
          reject(new Error('CPU worker timed out'));
        }, 30000);
        const finish = callback => value => {
          clearTimeout(timer);
          instance.terminate();
          callback(value);
        };
        instance.onmessage = event => finish(resolve)(event.data);
        instance.onerror = event => finish(reject)(new Error(event.message));
        instance.postMessage({blockHash: root, workerCount: 3, workerIndex, workThreshold: threshold});
      });
      return Promise.all([0, 1, 2].map(run));
    }, {worker, threshold, root});
    for (const [index, work] of results.entries()) {
      assert.match(work, /^[a-f0-9]{16}$/);
      const input = Buffer.concat([Buffer.from(work, 'hex').reverse(), Buffer.from(root, 'hex')]);
      const difficulty = Buffer.from(blake2b(input, undefined, 8)).reverse().toString('hex');
      assert.ok(difficulty >= threshold, 'CPU worker returned invalid work');
      assert.equal(BigInt('0x' + work) % 4n, BigInt(index));
    }
    assert.equal(new Set(results).size, results.length);
    console.log('Production CPU workers: valid work, distinct partitions and production CSP OK');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
