import { createOfflineWallet, unlockWalletAtStartup } from './test-wallet';
import { expect, test } from '@playwright/test';

test('local wallet guide branches offline and resets on dismissal', async ({ page, context }) => {
  await page.goto('/');
  const guide = page.locator('app-wallet-guide');
  const launch = guide.getByRole('button', { name: 'Wallet assistant' });
  await expect(launch).toBeVisible();
  await context.setOffline(true);
  await launch.click();
  const panel = guide.getByRole('dialog');
  await expect(panel.locator('input,textarea,[contenteditable],a')).toHaveCount(0);
  await panel.getByText('I am changing phones').click();
  await panel.getByText('Back up my wallet').click();
  await expect(panel).toContainText('Export as file');
  await expect(panel).toContainText('Export as QR code');
  await panel.getByText('How do I store the file?').click();
  await expect(panel).toContainText('Keep the encrypted file offline');
  await panel.getByText('Restore a backup').click();
  await panel.getByText('Nault file').click();
  await expect(panel).toContainText('Restore a wallet');
  await expect(panel).toContainText('Import From File');
  await expect(panel).toContainText('detects the supported encryption format automatically');
  await panel.getByText('Another question').click();
  await panel.getByText('Restore a backup').click();
  await panel.getByText('Migrate a recovery phrase or seed').click();
  await expect(panel).toContainText('Enter the secret privately');
  await expect(panel).toContainText('Natrium');
  await expect(panel).toContainText('clipboard');
  await expect(panel.locator('input,textarea,[contenteditable],a')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(launch).toBeFocused();
  await launch.click();
  await expect(panel).toContainText('What would you like');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(panel).toBeHidden();
  await context.setOffline(false);
  await page.goto('/configure-wallet');
  await expect(page.locator('app-configure-wallet')).toBeVisible();
  await expect(guide).toHaveCount(0);
});

test('wallet assistant explains secure creation, migration and Ledger setup offline', async ({ page, context }) => {
  await page.goto('/');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Wallet assistant' }).click();
  const panel = page.getByRole('dialog', { name: 'Wallet assistant' });
  await panel.getByRole('button', { name: 'Create a wallet', exact: true }).click();
  await expect(panel).toContainText('encrypted .nault file');
  await expect(panel).toContainText('does not display the seed or recovery phrase');
  await panel.getByRole('button', { name: 'Encryption and wallet migration', exact: true }).click();
  await expect(panel).toContainText('AES-256-GCM and Argon2id v1.3');
  await expect(panel).toContainText('PBKDF2');
  await expect(panel).toContainText('re-enrol the passkey');
  await expect(panel).toContainText('longer on mobile');
  await expect(panel).toContainText('startup authentication');
  await expect(panel).toContainText('Secure Enclave');
  await panel.getByRole('button', { name: 'Another question' }).click();
  await panel.getByRole('button', { name: 'Set up or replace a Ledger', exact: true }).click();
  await expect(panel).toContainText('Unlock any existing software wallet');
  await expect(panel).toContainText('Enter the PIN only on the Ledger');
  await expect(panel.locator('input,textarea,[contenteditable],a')).toHaveCount(0);
  await context.setOffline(false);
});

test('Ledger Nano X Windows troubleshooting is available offline and never handles secrets', async ({ page, context }) => {
  await page.goto('/');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Wallet assistant' }).click();
  const panel = page.getByRole('dialog', { name: 'Wallet assistant' });
  const openLedgerGuide = () => panel.getByRole('button', { name: 'Ledger Nano X Bluetooth® on Windows (Desktop)', exact: true }).click();
  const restart = () => panel.getByRole('button', { name: 'Another question' }).click();

  await openLedgerGuide();
  await expect(panel).toContainText('Nault Desktop (Electron)');
  await expect(panel).toContainText('Nano S Plus uses USB');
  await panel.getByRole('button', { name: 'Already paired, but connection fails' }).click();
  await expect(panel).toContainText('remove the old Nano X pairing');
  await expect(panel).toContainText('codes on both displays match');
  await expect(panel).toContainText('check its history before sending again');
  await panel.getByRole('button', { name: 'Pairing still fails' }).click();
  await expect(panel).toContainText('As a last resort');
  await expect(panel).toContainText('ALL Bluetooth pairings');
  await expect(panel).toContainText('without erasing the wallet');
  await expect(panel).toContainText('Do not select Reset device');
  await expect(panel).toContainText('use USB');
  await restart();
  await openLedgerGuide();
  await panel.getByRole('button', { name: 'A connection is already in progress' }).click();
  await expect(panel).toContainText('close Nault completely');
  await expect(panel).toContainText('try reconnecting once');
  await panel.getByRole('button', { name: 'Already paired, but connection fails' }).click();
  await expect(panel).toContainText('remove the old Nano X pairing');
  await restart();
  await openLedgerGuide();
  await panel.getByRole('button', { name: 'The Nano app is closed' }).click();
  await expect(panel).toContainText('open the Nano app');
  await expect(panel).toContainText('check its history before sending again');
  await expect(panel.locator('input,textarea,[contenteditable],a')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Wallet assistant' }).click();
  await expect(panel).toContainText('What would you like');
  await context.setOffline(false);
});

test('PoW outage guide explains Nano.to recovery without handling secrets or requiring connectivity', async ({ page, context }) => {
  await page.goto('/');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Wallet assistant' }).click();
  const panel = page.getByRole('dialog', { name: 'Wallet assistant' });
  await panel.getByRole('button', { name: 'Proof of work (PoW) unavailable', exact: true }).click();
  await expect(panel).toContainText('Twister32');
  await expect(panel).toContainText('Builds restricted to remote PoW have no local CPU/GPU fallback');
  await expect(panel).toContainText('local CPU or GPU/WebGL can be selected explicitly');
  await panel.getByRole('button', { name: 'Configure a custom PoW server', exact: true }).click();
  await expect(panel).toContainText('External - Custom Server');
  await expect(panel).toContainText('work_generate');
  await expect(panel).toContainText('CORS');
  await expect(panel).toContainText('This does not change the wallet RPC server');
  await expect(panel).toContainText('External - Selected Server');
  await expect(panel).toContainText('Remote-only builds reject localhost');
  await panel.getByRole('button', { name: 'Use Nano.to as a fallback', exact: true }).click();
  await expect(panel).toContainText('External - Nano.to (API key)');
  await expect(panel).toContainText('encrypted PoW vault');
  await expect(panel).toContainText('Update Wallet Settings');
  await expect(panel).toContainText('independent service');
  await expect(panel).toContainText('already obtained outside Nault');
  await expect(panel).not.toContainText('Create a Nano.to RPC/PoW API key');
  await panel.getByRole('button', { name: 'PoW is still unavailable', exact: true }).click();
  await expect(panel).toContainText('three consecutive incorrect attempts erase the PoW vault');
  await expect(panel).toContainText('select local CPU/GPU work if supported');
  await expect(panel).toContainText('check its history to avoid sending twice');
  await expect(panel).toContainText('Do not reset or restore the wallet');
  await expect(panel.getByRole('button', { name: 'Configure a custom PoW server', exact: true })).toBeVisible();
  await expect(panel.locator('input,textarea,[contenteditable],a')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Use Nano.to as a fallback', exact: true }).click();
  await panel.getByRole('button', { name: 'Another question' }).click();
  await expect(panel).toContainText('What would you like to do?');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await context.setOffline(false);
});

test('browser settings retain local and custom PoW choices', async ({ page }) => {
  await page.goto('/configure-app');
  const source = page.getByRole('combobox', { name: 'PoW Source' });
  await expect(source.locator('option[value="clientCPU"]')).toHaveCount(1);
  await expect(source.locator('option[value="clientWebGL"]')).toHaveCount(1);
  await expect(source.locator('option[value="nanoTo"]')).toHaveCount(1);
  await expect(source.locator('option[value="server"]')).toHaveCount(1);
  await expect(source.locator('option[value="custom"]')).toHaveCount(1);
  await source.selectOption('custom');
  await expect(page.getByPlaceholder('https://my-work-server:port')).toBeVisible();
});

test.describe('French mobile guide', () => {
  test.use({ locale: 'fr-FR', viewport: { width: 320, height: 568 } });

  test('keeps choices and dismissal accessible', async ({ page }) => {
    await page.goto('/manage-wallet');
    await page.getByRole('button', { name: 'Assistant portefeuille' }).click();
    const panel = page.getByRole('dialog', { name: 'Assistant portefeuille' });
    await panel.getByText('Sauvegarder mon portefeuille').click();
    await expect(panel).toContainText('Exporter en QR code');
    await expect(panel).toContainText('Exporter dans un fichier');
    await panel.getByText('Autre question').click();
    await panel.getByText('Restaurer une sauvegarde').click();
    await expect(panel).toContainText('Quel type de sauvegarde');
    await panel.getByRole('button', { name: 'QR code', exact: true }).click();
    await expect(panel).toContainText('Importer depuis un QR code');
    await panel.getByText('Autre question').click();
    await panel.getByText('Restaurer une sauvegarde').click();
    await panel.getByText('Migrer une phrase mnémonique ou une seed').click();
    await expect(panel).toContainText('à l’abri des regards');
    await expect(panel).toContainText('presse-papiers');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByText('Fermer').click();
    await expect(panel).toBeHidden();
  });

  test('Ledger pairing instructions fit a narrow French screen', async ({ page }) => {
    await page.goto('/manage-wallet');
    await page.getByRole('button', { name: 'Assistant portefeuille' }).click();
    const panel = page.getByRole('dialog', { name: 'Assistant portefeuille' });
    await panel.getByRole('button', { name: 'Ledger Nano X en Bluetooth® sous Windows (Desktop)', exact: true }).click();
    await panel.getByRole('button', { name: 'Déjà appairée, mais la connexion échoue' }).click();
    await expect(panel).toContainText('supprimez l’ancien appairage de la Nano X');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'L’appairage échoue toujours' }).click();
    await expect(panel).toContainText('Ne choisissez pas « Reset device »');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Autre question' }).click();
    await expect(panel).toContainText('Que souhaitez-vous faire ?');
    await panel.getByRole('button', { name: 'Fermer' }).click();
    await expect(panel).toBeHidden();
  });

  test('PoW outage and Nano.to recovery fit a narrow French screen', async ({ page, context }) => {
    await page.goto('/manage-wallet');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Assistant portefeuille' }).click();
    const panel = page.getByRole('dialog', { name: 'Assistant portefeuille' });
    await panel.getByRole('button', { name: 'Preuve de travail (PoW) indisponible', exact: true }).click();
    await expect(panel).toContainText('versions limitées au PoW distant');
    await expect(panel).toContainText('aucun repli local CPU/GPU');
    await expect(panel).toContainText('Dans la PWA et les applications de bureau compatibles, le CPU ou le GPU/WebGL local peut être sélectionné explicitement');
    await panel.getByRole('button', { name: 'Configurer un serveur PoW personnalisé', exact: true }).click();
    await expect(panel).toContainText('Externe — serveur personnalisé');
    await expect(panel).toContainText('Serveur PoW');
    await expect(panel).toContainText('Le serveur RPC du portefeuille reste inchangé');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Utiliser Nano.to en solution de repli', exact: true }).click();
    await expect(panel).toContainText('Externe — Nano.to (clé API)');
    await expect(panel).toContainText('Mettre à jour le portefeuille');
    await expect(panel).toContainText('déjà obtenue en dehors de Nault');
    await expect(panel).not.toContainText('Créer une clé API RPC/PoW Nano.to');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Le PoW est toujours indisponible', exact: true }).click();
    await expect(panel).toContainText('éviter un double envoi');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(panel).toBeHidden();
    await context.setOffline(false);
  });

  test('shows both encrypted import options', async ({ page }) => {
    await page.goto('/configure-wallet');
    const card = page.locator('button.wallet-option').filter({ hasText: 'Restaurer un portefeuille' });
    await expect(card).toContainText('Sauvegarde chiffrée ou migration depuis un autre portefeuille');
    await card.click();
    await expect(page.getByRole('heading', { name: 'Importer un portefeuille chiffré' })).toBeVisible();
    await expect(page.getByText("Sélectionnez un fichier de sauvegarde ou scannez un QR code chiffré. Le format de chiffrement pris en charge est reconnu automatiquement, y compris pour les anciennes sauvegardes compatibles.", { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Importer depuis un QR code', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Importer depuis un fichier', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Importer depuis un fichier', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Importer un portefeuille chiffré', exact: true })).toHaveCount(0);
  });
});

test('the guide stays available with a wallet relocked after startup authentication', async ({ page }) => {
  // Includes local wallet encryption and multiple page loads on shared CI runners.
  test.setTimeout(90_000);
  const { password } = await createOfflineWallet(page);

  for (const route of ['/manage-wallet', '/accounts']) {
    await page.goto(route);
    await expect(page.locator('.startup-wallet-overlay form')).toBeVisible();
    await expect(page.locator('app-wallet-guide')).toHaveCount(0);
    await unlockWalletAtStartup(page, password);
    const widget = page.locator('app-wallet-widget');
    await widget.locator('.nav-status-row').filter({ has: page.locator('[uk-icon="icon: unlock; ratio: 1.2;"]') }).click();
    await expect(widget.locator('[uk-icon="icon: lock; ratio: 1.2;"]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Wallet assistant' }).click();
    await expect(page.getByRole('dialog', { name: 'Wallet assistant' })).toBeVisible();
    await expect(page.locator('#unlock-wallet-modal')).toBeHidden();
  }
});
