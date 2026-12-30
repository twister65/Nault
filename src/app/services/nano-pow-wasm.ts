// SPDX-License-Identifier: MIT
// Specialized public-work-only BLAKE2b-64 module; generated from RFC 7693.
import { NANO_POW_WASM_BASE64 } from './nano-pow-wasm.generated';

export type NanoWorkSearch = (
  root1: bigint, root2: bigint, root3: bigint, root4: bigint,
  nonce: bigint, stride: bigint, threshold: bigint, attempts: number
) => [nonce: bigint, found: number];

type NanoPowExports = {
  difficulty(nonce: bigint, root1: bigint, root2: bigint, root3: bigint, root4: bigint): bigint;
  search: NanoWorkSearch;
};

export async function loadNanoPowWasm(): Promise<NanoPowExports> {
  const binary = Uint8Array.from(atob(NANO_POW_WASM_BASE64), char => char.charCodeAt(0));
  const {instance} = await WebAssembly.instantiate(binary);
  return instance.exports as unknown as NanoPowExports;
}
