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
  await expect(panel).toContainText('Import an encrypted wallet');
  await panel.getByText('Another question').click();
  await panel.getByText('Restore a backup').click();
  await panel.getByText('Recovery phrase or seed').click();
  await expect(panel).toContainText('Enter the secret privately');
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

test.describe('French mobile guide', () => {
  test.use({ locale: 'fr-FR', viewport: { width: 320, height: 568 } });

  test('keeps choices and dismissal accessible', async ({ page }) => {
    await page.goto('/about-nault');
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
    await panel.getByText('Phrase de récupération ou seed').click();
    await expect(panel).toContainText('à l’abri des regards');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByText('Fermer').click();
    await expect(panel).toBeHidden();
  });

  test('shows both encrypted import options', async ({ page }) => {
    await page.goto('/configure-wallet');
    const card = page.locator('button.wallet-option').filter({ hasText: 'Importer un portefeuille chiffré' });
    await expect(card).toContainText('QR code ou fichier Nault');
    await card.click();
    await expect(page.getByRole('heading', { name: 'Importer un portefeuille chiffré' })).toBeVisible();
    await expect(page.getByText("Si vous avez exporté votre portefeuille avec un mot de passe, utilisez un des deux boutons ci-dessous pour l'importer.")).toBeVisible();
    await expect(page.getByText('Importer depuis un QR code')).toBeVisible();
    await expect(page.getByText('Importer depuis un fichier')).toBeVisible();
  });
});

test('the guide stays available with a locked wallet', async ({ page }) => {
  // Includes local wallet encryption and multiple page loads on shared CI runners.
  test.setTimeout(90_000);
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

  for (const route of ['/about-nault', '/accounts']) {
    await page.goto(route);
    await expect(page.locator('app-wallet-widget .nav-status-row [uk-icon="icon: lock; ratio: 1.2;"]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Wallet assistant' }).click();
    await expect(page.getByRole('dialog', { name: 'Wallet assistant' })).toBeVisible();
    await expect(page.locator('#unlock-wallet-modal')).toBeHidden();
  }
});
