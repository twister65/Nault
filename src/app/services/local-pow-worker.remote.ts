// The remote-only build must not bundle the CPU worker entry point.
export function createPowWorker(): Worker {
  throw new Error('Local proof of work is disabled in this build');
}
