import { expect, test } from '@playwright/test';
import { createOfflineWallet, unlockWalletAtStartup } from './test-wallet';
import legalNotices from '../src/assets/legal/notices.json';

for (const [locale, label] of [
  ['en', 'Privacy and legal information'],
  ['fr', 'Confidentialité et informations légales'],
  ['de', 'Datenschutz und rechtliche Informationen'],
  ['ja', 'プライバシーと法的情報'],
]) {
  test('footer opens the shared localized legal document offline: ' + locale, async ({ page, context }) => {
    const notice = legalNotices.languages.find(entry => entry.lang === locale)!;
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.addInitScript(language => {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({ language }));
    }, locale);
    await page.goto('/');
    const link = page.locator('.footer-attribution .legal-footer-link');
    await expect(link).toHaveText(label);
    await expect(link).toHaveAttribute('href', '/legal-notices');
    await expect(page.locator('.footer-attribution .app-brand')).toContainText('Nault by Twister');
    await context.setOffline(true);
    try {
      await link.click();
      await expect(page).toHaveURL(/\/legal-notices$/);
      const legal = page.locator('.legal-notices');
      await expect(legal.locator('details')).toHaveAttribute('lang', locale);
      await expect(legal.locator('details')).toHaveJSProperty('open', true);
      await expect(legal.getByRole('heading', { name: notice.sections[0].title })).toBeVisible();
      await expect(legal.locator('h4')).toHaveCount(7);
      await expect(legal.locator('[role="note"]')).toHaveCount(legalNotices.status === 'approved' ? 0 : 1);
      await expect(page.locator('app-wallet-guide')).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });
}

test('configured wallet startup still gates the new legal footer and direct legal route', async ({ page }) => {
  const { password } = await createOfflineWallet(page);
  await page.goto('/legal-notices');
  await expect(page.locator('.startup-wallet-overlay form')).toBeVisible();
  await expect(page.locator('.footer-attribution .legal-footer-link')).toHaveCount(0);
  await expect(page.locator('.legal-notices')).toHaveCount(0);
  await unlockWalletAtStartup(page, password);
  await expect(page.locator('.footer-attribution .legal-footer-link')).toBeVisible();
  await expect(page.locator('.legal-notices')).toBeVisible();
});

test('wallet assistant is moved to Manage wallet and diagnostics are explicitly opt-in', async ({ page }) => {
  await page.goto('/about-nault');
  const about = page.locator('app-about-nault');
  await expect(about).toBeVisible();
  await expect(about.locator('app-wallet-guide')).toHaveCount(0);
  const diagnostics = about.getByTestId('diagnostic-report');
  if (process.env.NAULT_DEV_DIAGNOSTICS === '1') {
    await expect(diagnostics).toBeVisible();
    await diagnostics.getByRole('button', { name: 'Prepare an error report' }).click();
    await expect(diagnostics.locator('#diagnostic-preview')).toBeVisible();
    await expect(diagnostics.getByRole('button', { name: 'Copy report' })).toBeVisible();
    await expect(diagnostics.getByRole('button', { name: 'TXT' })).toBeVisible();
    await expect(diagnostics.getByRole('button', { name: 'JSON' })).toBeVisible();
    await expect(diagnostics.getByRole('button', { name: /GitHub/i })).toHaveCount(0);
  } else {
    await expect(diagnostics).toHaveCount(0);
  }
  await page.goto('/manage-wallet');
  const manage = page.locator('app-manage-wallet');
  await expect(manage).toBeVisible();
  const assistant = manage.getByRole('button', { name: 'Wallet assistant' });
  await expect(assistant).toBeVisible();
  await assistant.click();
  await expect(manage.getByRole('dialog', { name: 'Wallet assistant' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(assistant).toBeFocused();
});
