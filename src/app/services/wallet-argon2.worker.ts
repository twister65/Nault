import { argon2id } from '@noble/hashes/argon2.js';
import { WALLET_ARGON2_OPTIONS } from './wallet-argon2-profile';

// A dedicated one-shot worker keeps the memory-hard operation off the UI
// thread. The caller transfers the password buffer and terminates the worker.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ password: Uint8Array<ArrayBuffer>; salt: Uint8Array<ArrayBuffer> }>) => void) | null;
  postMessage(message: Uint8Array<ArrayBuffer> | null, transfer?: Transferable[]): void;
};
scope.onmessage = ({ data }) => {
  const { password, salt } = data;
  let key: Uint8Array<ArrayBuffer> | undefined;
  try {
    if (!(password instanceof Uint8Array) || !(salt instanceof Uint8Array) || salt.length !== 16) throw new Error();
    key = argon2id(password, salt, WALLET_ARGON2_OPTIONS);
    scope.postMessage(key, [key.buffer]);
  } catch {
    scope.postMessage(null);
  } finally {
    password.fill(0);
    if (key?.byteLength) key.fill(0);
  }
};
