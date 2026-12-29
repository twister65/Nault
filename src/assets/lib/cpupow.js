import { loadNanoPowWasm } from '../../app/services/nano-pow-wasm';
import { generateNanoWork } from '../../app/services/nano-work';

self.addEventListener('message', async (message) => {
  const { blockHash, workerIndex, workerCount, workThreshold } = message.data;
  try {
    const {search} = await loadNanoPowWasm();
    self.postMessage(generateNanoWork(blockHash, workThreshold, workerIndex, workerCount, search));
  } catch {
    // The parent rejects invalid results and terminates the worker group.
    self.postMessage(null);
  }
});
