/** Run the fixed Argon2id profile in a dedicated one-shot production worker. */
export function deriveWalletArgon2(password: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    // Standalone classic worker, as with the existing Electron CPU PoW worker.
    const worker = new Worker(new URL('./wallet-argon2.worker', import.meta.url));
    const timeout = setTimeout(() => finish(null), 90_000);
    const finish = (result: Uint8Array<ArrayBuffer> | null) => {
      clearTimeout(timeout);
      worker.terminate();
      if (result instanceof Uint8Array && result.length === 32) resolve(result);
      else reject(new Error('Argon2id derivation failed'));
    };
    worker.onmessage = event => finish(event.data);
    worker.onerror = event => { event.preventDefault(); finish(null); };
    worker.onmessageerror = () => finish(null);
    try { worker.postMessage({ password, salt }, [password.buffer]); }
    catch { finish(null); }
  });
}
