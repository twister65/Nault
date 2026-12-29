import { createBLAKE2b } from 'hash-wasm';
import { generateNanoWork } from '../../app/services/nano-work';

self.addEventListener('message', async (message) => {
  const { blockHash, workerIndex, workerCount, workThreshold } = message.data;
  try {
    const hash = await createBLAKE2b(64);
    self.postMessage(generateNanoWork(blockHash, workThreshold, workerIndex, workerCount,
      input => hash.init().update(input).digest('binary')));
  } catch {
    // The parent rejects invalid results and terminates the worker group.
    self.postMessage(null);
  }
});
