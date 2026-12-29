// Nano work: BLAKE2b-64 over the little-endian nonce and the 32-byte root.
// Uses the existing MIT-licensed blakejs, not a new cryptographic primitive.
// https://docs.nano.org/integration-guides/work-generation/
import { blake2b } from 'blakejs';

const NON_HEX = /[^0-9a-fA-F]/;
export function isFixedHex(value: unknown, length: number): value is string {
  return typeof value === 'string' && value.length === length && !NON_HEX.test(value);
}

function bytes(value: string): Uint8Array {
  return Uint8Array.from(value.match(/../g) ?? [], byte => parseInt(byte, 16));
}

function makeInput(root: string, work: string): Uint8Array {
  const input = new Uint8Array(40);
  input.set(bytes(work).reverse());
  input.set(bytes(root), 8);
  return input;
}

function meetsThreshold(digest: Uint8Array, threshold: Uint8Array): boolean {
  // Both the nonce and the digest are interpreted as little-endian uint64.
  for (let i = 7; i >= 0; i--) {
    if (digest[i] !== threshold[i]) return digest[i] > threshold[i];
  }
  return true;
}

export function validateNanoWork(root: string, threshold: string, work: string): boolean {
  if (!isFixedHex(root, 64)) throw new Error('Hash is not valid');
  if (!isFixedHex(threshold, 16)) throw new Error('Threshold is not valid');
  if (!isFixedHex(work, 16)) throw new Error('Work is not valid');
  return meetsThreshold(blake2b(makeInput(root, work), undefined, 8), bytes(threshold).reverse());
}

/** CPU workers search separate nonce partitions; terminating the worker cancels the search. */
export function generateNanoWork(root: string, threshold: string, workerIndex: number, workerCount: number, digest: (input: Uint8Array) => Uint8Array): string {
  if (!isFixedHex(root, 64) || !isFixedHex(threshold, 16)) throw new Error('Invalid PoW parameters');
  if (!Number.isSafeInteger(workerCount) || workerCount < 1 || workerCount > 65536 ||
      !Number.isSafeInteger(workerIndex) || workerIndex < 0 || workerIndex >= workerCount) {
    throw new Error('Invalid PoW worker partition');
  }
  // A power-of-two stride divides the 64-bit search space exactly, including wraparound.
  const stride = 2 ** Math.ceil(Math.log2(workerCount));
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  // Reserve exactly log2(stride) low bits for the worker id. The remaining
  // random bits are unchanged, so the start is uniform within each partition.
  const partitionMask = stride - 1;
  const low = ((nonce[0] | (nonce[1] << 8)) & ~partitionMask) | workerIndex;
  nonce[0] = low & 255;
  nonce[1] = low >>> 8;
  const input = new Uint8Array(40);
  input.set(nonce);
  input.set(bytes(root), 8);
  const target = bytes(threshold).reverse();
  while (!meetsThreshold(digest(input), target)) {
    let carry = stride;
    for (let i = 0; i < 8 && carry; i++) {
      const sum = input[i] + carry;
      input[i] = sum & 255;
      carry = sum >>> 8;
    }
  }
  return Array.from(input.subarray(0, 8).reverse(), byte => byte.toString(16).padStart(2, '0')).join('');
}
