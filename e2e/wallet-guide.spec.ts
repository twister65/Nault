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
  await panel.getByText('How do I store the file?').click();
  await panel.getByText('Restore a backup').click();
  await panel.getByText('Nault file').click();
  await expect(panel).toContainText('Import File');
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
    await page.goto('/');
    await page.getByRole('button', { name: 'Assistant portefeuille' }).click();
    const panel = page.getByRole('dialog', { name: 'Assistant portefeuille' });
    await panel.getByText('Restaurer une sauvegarde').click();
    await panel.getByText('Phrase de récupération ou seed').click();
    await expect(panel).toContainText('à l’abri des regards');
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByText('Fermer').click();
    await expect(panel).toBeHidden();
  });
});
