import { expect, type Page } from '@playwright/test';

// These UI tests need a real encrypted wallet, but no live RPC, websocket
// or background work generation for its randomly created account.
export async function createOfflineWallet(page: Page) {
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
  await setup.locator('input[type=checkbox]').check();
  await setup.locator('#create-wallet').click();
  const accounts = setup.locator('button[routerlink="/accounts"]');
  await expect(accounts).toBeVisible();
  return { password, accounts };
}
