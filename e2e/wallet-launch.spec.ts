import { test, expect } from '@playwright/test';
test('Nault boots into its actual wallet shell, not its loading placeholder', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('app-root .app-grid')).toBeVisible();
  await expect(page.locator('app-root')).not.toContainText('Loading Nault...');
  await expect(page).toHaveTitle('Nault');
});

test('New software wallet advances from password to 24 BIP39 recovery words under Vite', async ({ page }) => {
  // Playwright creates a fresh browser context: no saved wallet or secret is reused.
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  await setup.locator('button.wallet-option').first().click();
  const passwords = setup.locator('input[type=password]');
  await expect(passwords).toHaveCount(2);
  await passwords.nth(0).fill('fictional-test-password-2026');
  await passwords.nth(1).fill('fictional-test-password-2026');
  await setup.locator('.uk-card-footer button').click();
  await expect(setup.locator('#create-wallet')).toBeVisible();
  await expect(setup.locator('.mne-word')).toHaveCount(24);
  // Deliberately do not copy, log, export, or complete creation of the random seed.
});

test('Send and Receive are disabled and direct routes redirect without a wallet', async ({ page }) => {
  // A new Playwright context starts without a saved wallet on both PWA and desktop shells.
  await page.goto('/');
  const disabledActions = page.locator('.left-nav > li > a.wallet-action-disabled');
  await expect(disabledActions).toHaveCount(2);
  for (const action of await disabledActions.all()) {
    await expect(action).toHaveAttribute('aria-disabled', 'true');
    await expect(action).not.toHaveAttribute('href', /.+/);
    await expect(action).toHaveAttribute('tabindex', '-1');
  }

  await page.goto('/send');
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  await page.goto('/receive');
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
});

test('Wallet setup offers five direct cards and preserves advanced recovery paths', async ({ page }) => {
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  await expect(cards).toHaveCount(5);
  await cards.nth(3).click();
  const mask = setup.locator('.mnemonic-mask-toggle');
  const secret = setup.locator('.mnemonic-secret-input');
  await expect(mask).toBeChecked();
  await expect(secret).toHaveAttribute('type', 'password');
  await secret.fill('fictional test words');
  await mask.uncheck();
  await expect(setup.locator('textarea.mnemonic-secret-input')).toHaveValue('fictional test words');
  await mask.check();
  await expect(secret).toHaveAttribute('type', 'password');
  await expect(secret).toHaveValue('fictional test words');
  await setup.locator('a').filter({ hasText: 'BIP39' }).click();
  await expect(setup.locator('input[maxlength="10"]')).toBeVisible();
  await expect(setup.locator('.mnemonic-mask-toggle')).toBeChecked();
  await expect(setup.locator('.mnemonic-secret-input')).toHaveAttribute('type', 'password');
  await setup.locator('.import-panel-navigation').click();
  await expect(cards).toHaveCount(5);
  await cards.nth(4).click();
  await expect(setup.locator('input[type="file"]')).toHaveCount(1);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await expect(setup.locator('.advanced-private-key')).toBeVisible();
  await expect(setup.locator('.advanced-expanded-key')).toBeVisible();
  const keyMask = setup.locator('.recovery-secret-mask-toggle');
  const keyInput = setup.locator('.recovery-secret-input');
  await expect(keyMask).toBeChecked();
  await expect(keyInput).toHaveAttribute('type', 'password');
  await keyInput.fill('fictional test seed');
  await keyMask.uncheck();
  await expect(keyInput).toHaveAttribute('type', 'text');
  await expect(keyInput).toHaveValue('fictional test seed');
  await keyMask.check();
  await expect(keyInput).toHaveAttribute('type', 'password');
  await expect(keyInput).toHaveValue('fictional test seed');
  await keyMask.uncheck();
  await setup.locator('.advanced-expanded-key').click();
  await expect(keyMask).toBeChecked();
  await expect(keyInput).toHaveAttribute('type', 'password');
  await keyInput.fill('fictional expanded key');
  await keyMask.uncheck();
  await expect(keyInput).toHaveAttribute('type', 'text');
  await expect(keyInput).toHaveValue('fictional expanded key');
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await setup.locator('.advanced-private-key').click();
  await expect(keyMask).toBeChecked();
  await expect(keyInput).toHaveAttribute('type', 'password');
  await keyInput.fill('fictional private key');
  await keyMask.uncheck();
  await expect(keyInput).toHaveAttribute('type', 'text');
  await expect(keyInput).toHaveValue('fictional private key');
  await keyMask.check();
  await expect(keyInput).toHaveAttribute('type', 'password');
});

test('Web QR shortcut is visible but disabled without a configured wallet, even with a camera', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'test-camera' }],
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
  await page.goto('/configure-wallet');
  await expect(page.locator('.left-nav a[href="/qr-scan"]')).toHaveCount(0);
  const camera = page.locator('.nano-card.is-wallet .balance-qr-button');
  await expect(camera).toBeVisible();
  await expect(camera).toHaveAttribute('aria-label', /.+/);
  await expect(camera).toBeDisabled();
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  await cards.nth(3).click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('a').filter({ hasText: 'BIP39' }).click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.advanced-private-key').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await setup.locator('.advanced-expanded-key').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(4).click();
  await expect(setup.locator('.wallet-transfer-qr-button')).toBeEnabled();
});

test('Import camera stays disabled when there is no video input', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'test-microphone' }],
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
  await page.goto('/configure-wallet');
  await page.locator('app-configure-wallet button.wallet-option').nth(4).click();
  await expect(page.locator('app-configure-wallet .wallet-transfer-qr-button')).toBeDisabled();
});

test('Recovery import requires valid seed format and a valid 24-word Nano checksum', async ({ page }) => {
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  const submit = setup.locator('.uk-card-footer button');
  await cards.nth(2).click();
  const seed = setup.locator('.recovery-secret-input');
  await expect(submit).toBeDisabled();
  await seed.fill('a'.repeat(63));
  await expect(setup.locator('#seed-format-status')).toContainText('63 / 64');
  await expect(submit).toBeDisabled();
  await seed.fill('g'.repeat(64));
  await expect(seed).toHaveAttribute('aria-invalid', 'true');
  await expect(submit).toBeDisabled();
  await seed.fill('a'.repeat(65));
  await expect(submit).toBeDisabled();
  await seed.fill('aB09'.repeat(16));
  await expect(submit).toBeEnabled();
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(3).click();
  const mnemonic = setup.locator('.mnemonic-secret-input');
  await expect(submit).toBeDisabled();
  await mnemonic.fill(Array(23).fill('abandon').join(' '));
  await expect(setup.locator('#nano-format-status')).toContainText('23 / 24');
  await expect(submit).toBeDisabled();
  await mnemonic.fill(Array(24).fill('abandon').join(' '));
  await expect(mnemonic).toHaveAttribute('aria-invalid', 'true');
  await expect(submit).toBeDisabled();
  // Public BIP39 test vector: never used to store funds.
  await mnemonic.fill([...Array(23).fill('abandon'), 'art'].join(' '));
  await expect(submit).toBeEnabled();
  await mnemonic.fill('invalid');
  await expect(submit).toBeDisabled();
});

test('Password change requires an unlocked wallet and clears its fields on relock', async ({ page }) => {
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
  // Reloading restores the encrypted test wallet in its locked state.
  await page.goto('/manage-wallet');
  const manage = page.locator('app-manage-wallet');
  const form = manage.locator('input[autocomplete="new-password"]');
  await expect(manage.locator('.password-change-locked')).toBeVisible();
  await expect(form).toHaveCount(0);
  const widget = page.locator('app-wallet-widget');
  await widget.locator('.nav-status-row').filter({ has: page.locator('[uk-icon="icon: lock; ratio: 1.2;"]') }).click();
  const modal = page.locator('#unlock-wallet-modal');
  await expect(modal).toBeVisible();
  await modal.locator('input[type=password]').fill(password);
  await modal.locator('.uk-modal-footer button.uk-button-primary').click();
  await expect(form).toHaveCount(2);
  await form.nth(0).fill('another-fictional-password-2026');
  await form.nth(1).fill('another-fictional-password-2026');
  await widget.locator('.nav-status-row').filter({ has: page.locator('[uk-icon="icon: unlock; ratio: 1.2;"]') }).click();
  await expect(manage.locator('.password-change-locked')).toBeVisible();
  await expect(form).toHaveCount(0);
  await widget.locator('.nav-status-row').filter({ has: page.locator('[uk-icon="icon: lock; ratio: 1.2;"]') }).click();
  await modal.locator('input[type=password]').fill(password);
  await modal.locator('.uk-modal-footer button.uk-button-primary').click();
  await expect(form).toHaveCount(2);
  await expect(form.nth(0)).toHaveValue('');
  await expect(form.nth(1)).toHaveValue('');
});


test.describe('Wallet QR camera lifecycle', () => {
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
});
