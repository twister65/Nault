import { expect, test, type Page } from '@playwright/test';

// These UI tests need a real encrypted wallet, but no live RPC, websocket
// or background work generation for its randomly created account.
export async function createOfflineWallet(page: Page) {
  // Three real 64 MiB Argon2id operations, plus browser navigation.
  if (test.info().timeout < 90_000) test.setTimeout(90_000);
  await page.addInitScript(() => {
    if (!localStorage.getItem('nanovault-appsettings')) {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({
        serverName: 'offline', powSource: 'server',
      }));
    }
  });
  const password = 'fictional-test-wallet-password-2026';
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  await setup.locator('button.wallet-option').first().click();
  const passwords = setup.locator('input[type=password]');
  await passwords.nth(0).fill(password);
  await passwords.nth(1).fill(password);
  await setup.locator('.uk-card-footer button').click();
  await expect(setup.locator('#create-wallet')).toBeVisible();
  const download = page.waitForEvent('download');
  await setup.locator('#download-encrypted-backup').click();
  await download;
  await setup.locator('input[type=checkbox]').check();
  await setup.locator('#create-wallet').click();
  const accounts = setup.locator('button[routerlink="/accounts"]');
  await expect(accounts).toBeVisible();
  return { password, accounts };
}

// A cold start with a configured wallet must never render the private shell
// until its real password has been verified. Do not set session flags or
// manipulate storage to bypass authentication in downstream E2E tests.
export async function unlockWalletAtStartup(page: Page, password: string) {
  const form = page.locator('.startup-wallet-overlay form');
  await expect(form).toBeVisible();
  await expect(page.locator('app-root .app-grid')).toHaveCount(0);
  await form.locator('#startup-wallet-password').fill(password);
  await form.locator('button[type="submit"]').click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('app-root .app-grid')).toBeVisible();
}
