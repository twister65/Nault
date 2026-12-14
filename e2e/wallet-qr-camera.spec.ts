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
