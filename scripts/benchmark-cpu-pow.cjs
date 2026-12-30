'use strict';
// Local performance measurement only. No wallet, RPC, network or signing.
// Usage: node scripts/benchmark-cpu-pow.cjs [workers=1] [attempts=1000000] [absolute path to isolated hash-wasm package]
// Optional fourth parameter: absolute path to the isolated nanocurrency 2.5.0 package (reference only).
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generate, generatedSource } = require('./generate-nano-pow-wasm.cjs');

const root = Buffer.from('0123456789abcdef'.repeat(4), 'hex');
const words = [0, 8, 16, 24].map(offset => root.readBigUInt64LE(offset));
const max = 0xffffffffffffffffn;

async function serveWorker() {
  const { mode, index, stride, attempts, baseline } = workerData;
  let run;
  if (mode === 'specialized') {
    const {search} = new WebAssembly.Instance(new WebAssembly.Module(generate())).exports;
    run = count => {
      const [next, found] = search(...words, BigInt(index), BigInt(stride), max, count);
      assert.equal(found, 0, 'benchmark unexpectedly found maximum difficulty');
      assert.equal(BigInt.asUintN(64, next), BigInt(index) + BigInt(stride) * BigInt(count));
    };
  } else {
    // The previous PR version's exact general-purpose hash/update/digest loop.
    const {createBLAKE2b} = require(baseline);
    const digest = await createBLAKE2b(64);
    run = count => {
      const input = new Uint8Array(40);
      input.set(root, 8);
      new DataView(input.buffer).setBigUint64(0, BigInt(index), true);
      for (let i = 0; i < count; i++) {
        const result = digest.init().update(input).digest('binary');
        let matches = true;
        for (let j = 7; j >= 0; j--) {
          if (result[j] !== 255) { matches = false; break; }
        }
        if (matches) throw new Error('benchmark unexpectedly found maximum difficulty');
        let carry = stride;
        for (let j = 0; j < 8 && carry; j++) {
          const sum = input[j] + carry;
          input[j] = sum & 255;
          carry = sum >>> 8;
        }
      }
      assert.equal(new DataView(input.buffer).getBigUint64(0, true), BigInt(index) + BigInt(stride) * BigInt(count));
    };
  }
  run(100000); // warm-up, excluded from measurement.
  parentPort.postMessage('ready');
  parentPort.once('message', () => {
    run(attempts);
    parentPort.postMessage('done');
  });
}

function onceMessage(worker, expected) {
  return new Promise((resolve, reject) => {
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error('Worker exited before ' + expected + ': ' + code)));
    worker.once('message', message => {
      if (message !== expected) reject(new Error('Unexpected worker reply'));
      else resolve();
    });
  });
}

async function measure(mode, count, attempts, baseline) {
  const stride = 2 ** Math.ceil(Math.log2(count));
  const workers = Array.from({length: count}, (_, index) => new Worker(__filename,
    { workerData: {mode, index, stride, attempts, baseline} }));
  try {
    await Promise.all(workers.map(worker => onceMessage(worker, 'ready')));
    const finish = Promise.all(workers.map(worker => onceMessage(worker, 'done')));
    const start = performance.now();
    workers.forEach(worker => worker.postMessage('go'));
    await finish;
    return count * attempts / ((performance.now() - start) / 1000);
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

async function main() {
  assert.equal(generatedSource(), fs.readFileSync(path.join(__dirname, '../src/app/services/nano-pow-wasm.generated.ts'), 'utf8'));
  const workers = Number(process.argv[2] || 1);
  const attempts = Number(process.argv[3] || 1000000);
  const baseline = process.argv[4] && path.resolve(process.argv[4]);
  const legacy = process.argv[5] && path.resolve(process.argv[5]);
  assert.ok(Number.isInteger(workers) && workers >= 1 && workers <= 64, 'use 1–64 workers');
  assert.ok(Number.isInteger(attempts) && attempts >= 100000 && attempts <= 10000000, 'use 100,000–10,000,000 attempts per worker');
  const results = {specialized: [], 'hash-wasm': []};
  console.log(workers + ' workers, ' + attempts.toLocaleString('en-US') + ' candidates/worker, three fixed-work trials');
  for (let i = 0; i < 3; i++) {
    // Alternate order to limit warm-up/thermal bias.
    const modes = baseline ? (i % 2 ? ['hash-wasm', 'specialized'] : ['specialized', 'hash-wasm']) : ['specialized'];
    for (const mode of modes) {
      const rate = await measure(mode, workers, attempts, baseline);
      results[mode].push(rate);
      console.log(mode + ': ' + (rate / 1e6).toFixed(3) + ' MH/s');
    }
  }
  const median = values => values.slice().sort((a, b) => a - b)[1];
  console.log('Specialized median: ' + (median(results.specialized) / 1e6).toFixed(3) + ' MH/s');
  if (baseline) {
    console.log('hash-wasm median:   ' + (median(results['hash-wasm']) / 1e6).toFixed(3) + ' MH/s');
    console.log('Speedup: ' + (median(results.specialized) / median(results['hash-wasm'])).toFixed(2) + 'x');
  }
  if (legacy) {
    // Same deterministic one-worker search fixture, no assumption about internals of old code.
    const {computeWork} = require(legacy);
    const {search} = new WebAssembly.Instance(new WebAssembly.Module(generate())).exports;
    const target = 0xfffff00000000000n;
    const timings = {specialized: [], legacy: []};
    for (let i = 0; i < 3; i++) {
      const startOld = performance.now();
      const old = await computeWork('0'.repeat(64), {workThreshold: target.toString(16), workerIndex: 0, workerCount: 1});
      timings.legacy.push(performance.now() - startOld);
      const startNew = performance.now();
      const [nonce, found] = search(0n, 0n, 0n, 0n, 0n, 1n, target, 2000000);
      timings.specialized.push(performance.now() - startNew);
      assert.equal(found, 1);
      assert.equal(nonce.toString(16).padStart(16, '0'), old.toLowerCase(), 'same first valid nonce required');
    }
    console.log('Single-worker identical nonce, median: old ' + median(timings.legacy).toFixed(1) + ' ms, specialized ' + median(timings.specialized).toFixed(1) + ' ms');
  }
}
(isMainThread ? main() : serveWorker()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
