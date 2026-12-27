import { expect, test } from '@playwright/test';

test('bilingual legal notices are readable without a network connection', async ({ page, context }) => {
  await page.goto('/about-nault');
  const legal = page.locator('.legal-notices');
  await expect(legal).toBeVisible();
  await context.setOffline(true);
  try {
    await legal.getByText('English', { exact: true }).click();
    await expect(legal.getByRole('heading', { name: 'Wallet and terms of use' })).toBeVisible();
    await expect(legal).toContainText('Nault sells neither keys nor credits');
    await legal.getByText('Français', { exact: true }).click();
    await expect(legal.getByRole('heading', { name: 'Portefeuille et conditions d’utilisation' })).toBeVisible();
    await expect(legal).toContainText('sans commission, abonnement ni affiliation rémunérée');
    await expect(legal.locator('input,textarea,[contenteditable]')).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
});
