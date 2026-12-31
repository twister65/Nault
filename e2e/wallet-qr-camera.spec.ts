import { createOfflineWallet, unlockWalletAtStartup } from './test-wallet';
import { test, expect } from '@playwright/test';

// Browser launch options are worker-scoped: keep virtual camera tests isolated.
test.use({
  launchOptions: {
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  }
});

test('Balance scanner opens as a modal and Cancel preserves setup, releasing video', async ({ page }) => {
  const duplicateCameraWarnings: string[] = [];
  page.on('console', msg => {
    if (msg.text().includes('Setting the same device is not allowed.')) duplicateCameraWarnings.push(msg.text());
  });
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  const open = page.locator('.nano-card.is-wallet .balance-qr-button');
  await open.click();
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  const scanner = page.locator('ngb-modal-window.scanner-modal app-qr-modal');
  await expect(scanner).toBeVisible();
  const video = scanner.locator('video');
  await expect.poll(async () => video.evaluate((v: HTMLVideoElement) =>
    (v.srcObject as MediaStream | null)?.getVideoTracks().some(track => track.readyState === 'live') ?? false
  )).toBe(true);
  const camera = scanner.locator('select');
  await expect(camera).toBeEnabled();
  await expect(camera).not.toHaveValue('');
  // A repeated selection must neither restart the stream nor emit a warning.
  const activeTrack = await video.evaluateHandle((v: HTMLVideoElement) =>
    (v.srcObject as MediaStream).getVideoTracks()[0]);
  await camera.dispatchEvent('change');
  expect(await video.evaluate((v: HTMLVideoElement, track) =>
    (v.srcObject as MediaStream).getVideoTracks()[0] === track, activeTrack)).toBe(true);
  await activeTrack.dispose();
  await video.evaluate((v: HTMLVideoElement) => {
    (window as any).__testQrTracks = (v.srcObject as MediaStream).getTracks();
  });
  await scanner.locator('.qr-scanner-cancel').click();
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  await expect(scanner).toHaveCount(0);
  await expect(setup).toBeVisible();
  await expect(open).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__testQrTracks.every((track: MediaStreamTrack) => track.readyState === 'ended'))).toBe(true);
  await open.click();
  await expect(scanner).toBeVisible();
  await expect(scanner.locator('select')).toBeEnabled();
  await scanner.locator('.qr-scanner-cancel').click();
  await expect(scanner).toHaveCount(0);
  await expect(open).toBeVisible();
  expect(duplicateCameraWarnings).toEqual([]);
});

test('mobile account cards keep refresh and camera actions after account selection', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 800 });
  const { accounts } = await createOfflineWallet(page);

  await accounts.click();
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
  await card.locator('.balance-qr-button').click();
  await expect(page).toHaveURL(/\/account\//);
  const scanner = page.locator('ngb-modal-window.scanner-modal app-qr-modal');
  await expect(scanner).toBeVisible();
  await scanner.locator('.qr-scanner-cancel').click();
  await expect(scanner).toHaveCount(0);
  await expect(card).toBeVisible();
});

for (const width of [360, 1280]) {
  test(`Cancel preserves the send destination and releases video at ${width}px`, async ({ page }) => {
    test.setTimeout(90000);
    const duplicateCameraWarnings: string[] = [];
    page.on('console', msg => {
      if (msg.text().includes('Setting the same device is not allowed.')) duplicateCameraWarnings.push(msg.text());
    });
    await page.setViewportSize({ width, height: 800 });
    const { password } = await createOfflineWallet(page);
    await page.goto('/send');
    await unlockWalletAtStartup(page, password);
    const destination = page.locator('.form-input-destination input');
    await destination.fill('nano_');
    await page.locator('.form-input-destination .uk-form-icon').click();
    const scanner = page.locator('app-qr-modal');
    const cancel = scanner.locator('.qr-scanner-cancel');
    await expect(cancel).toBeInViewport();
    const video = scanner.locator('video');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) =>
      (v.srcObject as MediaStream | null)?.getVideoTracks()[0]?.readyState
    )).toBe('live');
    const camera = scanner.locator('select');
    await expect(camera).toBeEnabled();
    await expect(camera).not.toHaveValue('');
    await camera.dispatchEvent('change');
    const track = await video.evaluateHandle((v: HTMLVideoElement) =>
      (v.srcObject as MediaStream).getVideoTracks()[0]);
    await cancel.click();
    await expect(scanner).toHaveCount(0);
    await expect(destination).toHaveValue('nano_');
    await expect.poll(() => track.evaluate(t => t.readyState)).toBe('ended');
    expect(duplicateCameraWarnings).toEqual([]);
  });
}

test('Address fields stay editable without a video input', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', {
      value: async () => [{ kind: 'audioinput' }],
    });
  });
  const { password } = await createOfflineWallet(page);
  await page.goto('/send');
  await unlockWalletAtStartup(page, password);
  const send = page.locator('.form-input-destination');
  await expect(send.locator('button.uk-form-icon')).toBeDisabled();
  await send.locator('input').fill('nano_');
  await expect(send.locator('input')).toHaveValue('nano_');

  await page.goto('/address-book');
  await unlockWalletAtStartup(page, password);
  await page.locator('#address-book-sortable button.uk-button-secondary.uk-align-right').first().click();
  const address = page.locator('#new-address-account');
  await expect(address.locator('..').locator('button.uk-form-icon')).toBeDisabled();
  await address.fill('nano_');
  await expect(address).toHaveValue('nano_');
  await expect(page.locator('app-qr-modal')).toHaveCount(0);
});
