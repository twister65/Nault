import { Injectable } from '@angular/core';
import { decryptWalletSecret, encryptWalletSecret, isModernWalletCiphertext, isStrongWalletPassword } from './wallet-encryption';
import { DeviceUnlockService } from './device-unlock.service';

// Local application credential, not a Ledger PIN, seed, or transaction proof.
// Reuse the reviewed AEAD primitive with a separate authenticated context.
const STORAGE_KEY = 'nault-ledger-app-access-v1';
const CONTEXT = 'nault-ledger-app-access-v1';

@Injectable({ providedIn: 'root' })
export class LedgerAppAccessService {
  get binding(): string | null { return localStorage.getItem(STORAGE_KEY); }

  // An existing but malformed record never becomes an enrollment opportunity.
  async enroll(password: string): Promise<string> {
    if (this.binding !== null || !isStrongWalletPassword(password)) throw new Error('Ledger access already configured or weak password');
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const ciphertext = await encryptWalletSecret(token, password, 'seed', CONTEXT);
    if (this.binding !== null) throw new Error('Ledger access changed');
    localStorage.setItem(STORAGE_KEY, ciphertext);
    return ciphertext;
  }

  async verify(password: string): Promise<boolean> {
    const ciphertext = this.binding;
    if (!ciphertext || !isModernWalletCiphertext(ciphertext)) return false;
    try {
      await decryptWalletSecret(ciphertext, password, 'seed', CONTEXT);
      return this.binding === ciphertext;
    } catch { return false; }
  }

  static removeStored(): void {
    localStorage.removeItem(STORAGE_KEY);
    DeviceUnlockService.removeStored('ledger');
  }
}
