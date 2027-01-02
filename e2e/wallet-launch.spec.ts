import { createOfflineWallet, unlockWalletAtStartup } from './test-wallet';
import { test, expect } from '@playwright/test';
test('Nault by Twister boots into its actual wallet shell, not its loading placeholder', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('app-root .app-grid')).toBeVisible();
  await expect(page.locator('app-root')).not.toContainText('Loading Nault by Twister...');
  await expect(page).toHaveTitle('Nault by Twister');
});

test('A fresh unconfigured wallet defaults to no identicons in display settings', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('nanovault-appsettings')) {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({
        language: 'en', serverName: 'offline', displayCurrency: '',
      }));
    }
  });
  await page.goto('/configure-app');
  const identicons = page.locator('#configure-identicons');
  await expect(identicons).toBeVisible();
  await expect(identicons).toHaveValue('none');
  await identicons.selectOption('nanoidenticons');
  await page.getByRole('button', { name: /Update Display Settings/i }).click();
  await page.reload();
  await expect(identicons).toHaveValue('nanoidenticons');
});

test('Home security features describe encrypted recovery and optional local unlock', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.welcome-features-container .feature').filter({ hasText: 'Argon2id' });
  await expect(card).toBeVisible();
  await expect(card.locator('li')).toHaveCount(8);
  await expect(card).toContainText('AES-256-GCM');
  await expect(card).toContainText('PBKDF2');
  await expect(card).toContainText('.nault');
  await expect(card).toContainText('Secure Enclave');
  await expect(card).toContainText('WebAuthn PRF');
});

test('New software wallet requires a downloaded encrypted backup and restores it through the file picker', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    // Record a visible progress status even if a fast worker completes before an assertion.
    new MutationObserver(() => {
      const progress = document.querySelector('.wallet-crypto-progress');
      if (progress?.getClientRects().length && progress.getAttribute('role') === 'status') {
        document.documentElement.dataset.walletCryptoProgressSeen = 'true';
      }
    }).observe(document, { childList: true, subtree: true });
    if (!localStorage.getItem('nanovault-appsettings')) {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({ serverName: 'offline', powSource: 'server' }));
    }
  });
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
  await expect(page.locator('html')).toHaveAttribute('data-wallet-crypto-progress-seen', 'true');
  await expect(setup.locator('.wallet-crypto-progress')).toHaveCount(0);
  await expect(setup.locator('.mne-word, .new-wallet-seed, [ngxClipboard]')).toHaveCount(0);
  await expect(setup.locator('#create-wallet')).toBeDisabled();
  const download = page.waitForEvent('download');
  await setup.locator('#download-encrypted-backup').click();
  const backup = await download;
  expect(backup.suggestedFilename()).toBe('nault-wallet-v1.nault');
  await setup.locator('input[type=checkbox]').check();
  await expect(setup.locator('#create-wallet')).toBeEnabled();

  // Restore the actual generated Argon2id file without installing the staged wallet first.
  await page.goto('/configure-wallet');
  await setup.locator('.restore-wallet-option').click();
  await expect(setup.locator('.recovery-backup-mode')).toHaveCount(0);
  await expect(setup.locator('input[type=file]')).toHaveCount(1);
  await setup.locator('input[type=file]').setInputFiles(await backup.path());
  const importer = page.locator('app-import-wallet');
  await expect(importer.locator('input[type=password]')).toBeVisible();
  const beforeImport = await page.evaluate(() => localStorage.getItem('nanovault-wallet'));
  await importer.locator('input[type=password]').fill('incorrect-fixture-password');
  await importer.locator('.uk-card-footer button.uk-button-primary').click();
  await expect(page.getByText('Unable to import the file. Check the password and data; the existing wallet was not replaced.', { exact: true })).toBeVisible();
  await expect(page.getByText('Unable to import the QR code.', { exact: false })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-wallet-crypto-progress-seen', 'true');
  await expect(importer.locator('.wallet-crypto-progress')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('nanovault-wallet'))).toBe(beforeImport);
  await importer.locator('input[type=password]').fill('fictional-test-password-2026');
  await importer.locator('.uk-card-footer button.uk-button-primary').click();
  await expect(page).toHaveURL(/\/accounts(?:[?#]|$)/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-wallet')!).ciphertext)).toMatch(/^nault:v3:/);
});

for (const format of ['portable PBKDF2', 'JSON PBKDF2'] as const) {
  test('Same file picker restores ' + format + ' without choosing encryption', async ({ page }) => {
    test.setTimeout(120_000);
    const { fixtureV2, fixtureV2Transfer, fixturePassword } = await import('../src/app/services/wallet-encryption-fixtures');
    await page.addInitScript(() => {
      if (!localStorage.getItem('nanovault-appsettings')) {
        localStorage.setItem('nanovault-appsettings', JSON.stringify({ serverName: 'offline', powSource: 'server' }));
      }
    });
    await page.goto('/configure-wallet');
    const setup = page.locator('app-configure-wallet');
    await setup.locator('.restore-wallet-option').click();
    const portable = format === 'portable PBKDF2';
    const backup = portable
      ? 'nault-wallet-qr:v1:' + JSON.stringify({ kind: 'seed', indexes: [0, 7], ciphertext: fixtureV2Transfer })
      : JSON.stringify({ seed: fixtureV2, indexes: [0, 7] });
    await setup.locator('input[type=file]').setInputFiles({
      name: portable ? 'legacy-transfer.nault' : 'legacy-backup.json',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(backup),
    });
    const importer = page.locator('app-import-wallet');
    await expect(importer.locator('input[type=password]')).toBeVisible();
    await importer.locator('input[type=password]').fill(fixturePassword);
    await importer.locator('.uk-card-footer button.uk-button-primary').click();
    await expect(page).toHaveURL(/\/accounts(?:[?#]|$)/);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-wallet')!));
    expect(stored.ciphertext).toMatch(/^nault:v3:/);
    expect(stored.accounts.map((account: { index: number }) => account.index)).toEqual([0, 7]);
  });
}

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

test('Wallet restoration groups external secrets and never reveals them', async ({ page }) => {
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  await expect(cards).toHaveCount(3);
  await cards.nth(2).click();
  await expect(setup.locator('input[type=file]')).toHaveCount(1);
  await setup.locator('.migration-mnemonic').click();
  await expect(setup.locator('.mnemonic-secret-input')).toHaveAttribute('type', 'password');
  await expect(setup.locator('.mnemonic-mask-toggle, textarea.mnemonic-secret-input')).toHaveCount(0);
  await setup.locator('a').filter({ hasText: 'BIP39' }).click();
  await expect(setup.locator('input[maxlength="10"]')).toBeVisible();
  await expect(setup.locator('.mnemonic-secret-input')).toHaveAttribute('type', 'password');
  await setup.locator('.migration-seed').click();
  const input = setup.locator('.recovery-secret-input');
  await expect(input).toHaveAttribute('type', 'password');
  await expect(setup.locator('.recovery-secret-mask-toggle')).toHaveCount(0);
  await setup.locator('.advanced-private-key').click();
  await expect(input).toHaveAttribute('type', 'password');
  await setup.locator('.migration-seed').click();
  await setup.locator('.advanced-expanded-key').click();
  await expect(input).toHaveAttribute('type', 'password');
});

test('Web QR shortcut enables wallet import on first launch with a camera', async ({ page }) => {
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
  await expect(camera).toBeEnabled();
  await expect(page).toHaveURL(/\/configure-wallet(?:[?#]|$)/);
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  await cards.nth(2).click();
  await setup.locator('.migration-mnemonic').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('a').filter({ hasText: 'BIP39' }).click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await setup.locator('.migration-seed').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.advanced-private-key').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
  await setup.locator('.migration-seed').click();
  await setup.locator('.advanced-expanded-key').click();
  await expect(setup.locator('button:has([uk-icon="icon: camera"])')).toHaveCount(0);
  await setup.locator('.import-panel-navigation').click();
  await cards.nth(2).click();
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
  await page.locator('app-configure-wallet button.wallet-option').nth(2).click();
  await expect(page.locator('.nano-card.is-wallet .balance-qr-button')).toBeDisabled();
  await expect(page.locator('app-configure-wallet .wallet-transfer-qr-button')).toBeDisabled();
});

test('Recovery import requires valid seed format and a valid 24-word Nano checksum', async ({ page }) => {
  await page.goto('/configure-wallet');
  const setup = page.locator('app-configure-wallet');
  const cards = setup.locator('button.wallet-option');
  const submit = setup.locator('.uk-card-footer button');
  await cards.nth(2).click();
  await setup.locator('.migration-seed').click();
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
  await cards.nth(2).click();
  await setup.locator('.migration-mnemonic').click();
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
  // Includes local wallet encryption and multiple page loads on shared CI runners.
  test.setTimeout(90_000);
  const { password } = await createOfflineWallet(page);
  // A direct link must not expose the settings or wallet before authentication.
  await page.goto('/manage-wallet');
  const startup = page.locator('.startup-wallet-overlay form');
  await expect(startup).toBeVisible();
  await expect(page.locator('app-manage-wallet')).toHaveCount(0);
  await startup.locator('#startup-wallet-password').fill('incorrect-fixture-password');
  await startup.locator('button[type="submit"]').click();
  await expect(startup.getByRole('alert')).toBeVisible();
  await expect(page.locator('app-root .app-grid')).toHaveCount(0);
  await unlockWalletAtStartup(page, password);
  const manage = page.locator('app-manage-wallet');
  const form = manage.locator('input[autocomplete="new-password"]');
  const widget = page.locator('app-wallet-widget');
  await expect(form).toHaveCount(2);
  // Preserve the original in-session locking test after startup succeeds.
  await widget.locator('.nav-status-row').filter({ has: page.locator('[uk-icon="icon: unlock; ratio: 1.2;"]') }).click();
  await expect(manage.locator('.password-change-locked')).toBeVisible();
  await expect(form).toHaveCount(0);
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

test('A restored Ledger profile enrolls a local credential and requires it after reload', async ({ page }) => {
  test.setTimeout(90_000);
  // A metadata-only offline Ledger fixture: no connected hardware, PIN,
  // seed, real accounts or transaction signatures are involved.
  await page.addInitScript(() => {
    if (!localStorage.getItem('nanovault-appsettings')) {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({
        serverName: 'offline', powSource: 'server',
      }));
    }
    if (!localStorage.getItem('nanovault-wallet')) {
      localStorage.setItem('nanovault-wallet', JSON.stringify({
        type: 'ledger', ledgerDeviceModel: 'nanoSPlus', accounts: [],
      }));
    }
  });
  const password = 'fictional-ledger-access-password-2026';
  await page.goto('/about-nault');
  const startup = page.locator('.startup-wallet-overlay form');
  const confirm = startup.locator('input[name="startupLedgerConfirm"]');
  const submit = startup.locator('button[type="submit"]');
  await expect(startup).toBeVisible();
  await expect(page.locator('app-root .app-grid')).toHaveCount(0);
  await expect(confirm).toBeVisible();
  await startup.locator('#startup-wallet-password').fill(password);
  await confirm.fill('a-different-fixture-password');
  await expect(submit).toBeDisabled();
  await confirm.fill(password);
  await unlockWalletAtStartup(page, password);
  await expect(page.locator('app-about-nault')).toBeVisible();

  await page.reload();
  await expect(startup).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(page.locator('app-root .app-grid')).toHaveCount(0);
  await startup.locator('#startup-wallet-password').fill('incorrect-fixture-password');
  await submit.click();
  await expect(startup.getByRole('alert')).toBeVisible();
  await expect(page.locator('app-root .app-grid')).toHaveCount(0);
  await unlockWalletAtStartup(page, password);
  await expect(page.locator('app-about-nault')).toBeVisible();
});

test('PBKDF2 wallet migrates atomically to Argon2id at password startup, preserving its accounts', async ({ page }) => {
  test.setTimeout(120_000);
  // Public synthetic fixture generated independently with Node native crypto.
  const { fixtureV2, fixturePassword } = await import('../src/app/services/wallet-encryption-fixtures');
  const accounts = [
    { id: 'nano_3ic3r4et6fgcmip4f1ifztcqhzb5uw8niid4aaw44gta5miarq3sqrsujuwt', index: 0 },
    { id: 'nano_38h4mjcfyifijpir97bxxtu8p36jwy4a7co1stkain3tofxyh54cdib7o39f', index: 1 },
  ];
  await page.addInitScript(({ ciphertext, accounts }) => {
    localStorage.setItem('nanovault-appsettings', JSON.stringify({ serverName: 'offline', powSource: 'server' }));
    if (!localStorage.getItem('nanovault-wallet')) {
      localStorage.setItem('nanovault-wallet', JSON.stringify({ type: 'seed', ciphertext, locked: true, accounts, selectedAccountId: accounts[1].id }));
    }
  }, { ciphertext: fixtureV2, accounts });
  await page.goto('/');
  const form = page.locator('.startup-wallet-overlay form');
  await expect(form).toBeVisible();
  await form.locator('#startup-wallet-password').fill('incorrect fixture password');
  await form.locator('button[type=submit]').click();
  await expect(form.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-wallet')!).ciphertext)).toBe(fixtureV2);
  await unlockWalletAtStartup(page, fixturePassword);
  const upgraded = await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-wallet')!));
  expect(upgraded.ciphertext).toMatch(/^nault:v3:/);
  expect(upgraded.accounts).toEqual(accounts);
  expect(upgraded.selectedAccountId).toBe(accounts[1].id);
  await page.reload();
  await unlockWalletAtStartup(page, fixturePassword);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-wallet')!).ciphertext)).toBe(upgraded.ciphertext);
});
