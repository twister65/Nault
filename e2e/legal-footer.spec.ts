import { expect, test } from '@playwright/test';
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
