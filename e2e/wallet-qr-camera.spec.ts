import { test, expect } from '@playwright/test';

// Browser launch options are worker-scoped: keep virtual camera tests isolated.
test.use({
  launchOptions: {
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  }
});

test('Wallet scanner opens as a page and Cancel returns to file import, releasing video', async ({ page }) => {
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  await setup.locator('button.wallet-option').nth(4).click();
  const open = setup.locator('.wallet-transfer-qr-button');
  await expect(open).toBeEnabled();
  await open.click();
  await expect(page).toHaveURL(/\/qr-scan\/wallet(?:[?#]|$)/);
  const scanner = page.locator('app-qr-scan');
  await expect(scanner).toBeVisible();
  await expect(page.locator('ngb-modal-window.scanner-modal')).toHaveCount(0);
  const video = scanner.locator('video');
  await expect.poll(async () => video.evaluate((v: HTMLVideoElement) =>
    (v.srcObject as MediaStream | null)?.getVideoTracks().some(track => track.readyState === 'live') ?? false
  )).toBe(true);
  await video.evaluate((v: HTMLVideoElement) => {
    (window as any).__testQrTracks = (v.srcObject as MediaStream).getTracks();
  });
  await scanner.locator('.qr-scanner-cancel').click();
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  await expect(open).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__testQrTracks.every((track: MediaStreamTrack) => track.readyState === 'ended'))).toBe(true);
  await open.click();
  await expect(scanner).toBeVisible();
  await scanner.locator('.qr-scanner-cancel').click();
  await expect(open).toBeVisible();
});

test('mobile account cards keep refresh and camera actions after account selection', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 800 });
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
  await expect(setup.locator('button[routerlink="/accounts"]')).toBeVisible();

  await setup.locator('button[routerlink="/accounts"]').click();
  await page.locator('a.account-container').first().click();
  const card = page.locator('app-account-details .nano-card.is-card');
  await expect(card.locator('.balance-refresh-button')).toBeVisible();
  await expect(card.locator('.balance-qr-button')).toBeEnabled();
  await expect(card.locator('.balance-qr-button')).toBeInViewport();
  await page.locator('.mobile-top-bar .nav-button').click();
  const menu = page.locator('.nav-open .nano-card.is-card');
  await expect(menu.locator('.balance-refresh-button')).toBeVisible();
  await expect(menu.locator('.balance-qr-button')).toBeEnabled();
  await expect(menu.locator('.balance-qr-button')).toBeInViewport();
  await page.locator('.mobile-top-bar .nav-button').click();
  // An offline node warning can cover the top of a small viewport.
  const notice = page.locator('.notification-container .uk-alert').first();
  await page.addLocatorHandler(notice, () => notice.click(), { noWaitAfter: true });
  await card.locator('.balance-qr-button').click();
  await expect(page).toHaveURL(/\/qr-scan/);
});
