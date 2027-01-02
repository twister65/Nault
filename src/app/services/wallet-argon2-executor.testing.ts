import { argon2idAsync } from '@noble/hashes/argon2.js';
import { WALLET_ARGON2_OPTIONS } from './wallet-argon2-profile';

// Angular's Vitest in-memory server cannot load the separately emitted worker.
// Run the very same library and full-cost profile for cryptographic unit tests.
// Playwright exercises the actual production worker separately.
export function deriveWalletArgon2(password: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return argon2idAsync(password, salt, WALLET_ARGON2_OPTIONS);
}
