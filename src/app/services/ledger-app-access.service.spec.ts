import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerAppAccessService } from './ledger-app-access.service';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('LedgerAppAccessService', () => {
  const password = 'a unique local Nault password';
  const access = new LedgerAppAccessService();
  beforeEach(() => LedgerAppAccessService.removeStored());
  afterEach(() => LedgerAppAccessService.removeStored());

  it('creates an independent encrypted credential and verifies only the correct password', async () => {
    const binding = await access.enroll(password);
    expect(binding).toMatch(/^nault:v3:/);
    expect(binding).not.toContain(password);
    expect(access.binding).toBe(binding);
    expect(await access.verify(password)).toBe(true);
    expect(await access.verify('incorrect password')).toBe(false);
    await expect(access.enroll('another strong password')).rejects.toThrow();
    expect(access.binding).toBe(binding);
  });

  it('rejects weak passwords and removes the credential only on explicit deletion', async () => {
    await expect(access.enroll('short')).rejects.toThrow();
    expect(access.binding).toBeNull();
    await access.enroll(password);
    LedgerAppAccessService.removeStored();
    expect(access.binding).toBeNull();
    expect(await access.verify(password)).toBe(false);
  });
});
