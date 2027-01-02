import { expect, test } from '@playwright/test';
import legalNotices from '../src/assets/legal/notices.json';

for (const [locale, heading] of [
  ['en', 'Wallet and terms of use'],
  ['fr', 'Portefeuille et conditions d’utilisation'],
  ['de', 'Wallet und Nutzungsbedingungen'],
  ['ja', 'ウォレットと利用条件'],
  ['zh-Hans', '钱包和使用条款'],
  ['zh-Hant', '錢包及使用條款'],
] as const) {
  test('legal notices follow the selected language offline: ' + locale, async ({ page, context }) => {
    await page.addInitScript(language => {
      localStorage.setItem('nanovault-appsettings', JSON.stringify({ language }));
    }, locale);
    await page.goto('/about-nault');
    const legal = page.locator('.legal-notices');
    await expect(legal).toBeVisible();
    await expect(legal.locator('details')).toHaveCount(1);
    await expect(legal.locator('details')).toHaveAttribute('lang', locale);
    await context.setOffline(true);
    try {
      await legal.locator('summary').click();
      await expect(legal.getByRole('heading', { name: heading })).toBeVisible();
      await expect(legal.locator('h4')).toHaveCount(7);
      const localizedNotice = legalNotices.languages.find(notice => notice.lang === locale)!;
      await expect(legal.getByText(localizedNotice.sections[0].body, { exact: true })).toBeVisible();
      await expect(legal.getByText(localizedNotice.sections[4].body, { exact: true })).toBeVisible();
      if (legalNotices.publisher.name) {
        const publisher = legal.locator('details > h4:last-of-type ~ p').filter({
          has: page.getByText(localizedNotice.publisherLabel + ' :', { exact: true }),
        });
        await expect(publisher).toHaveText(localizedNotice.publisherLabel + ' : ' + legalNotices.publisher.name);
      } else {
        await expect(legal.getByText(localizedNotice.publisherLabel + ' :', { exact: true })).toHaveCount(0);
      }
      if (legalNotices.publisher.contact) {
        const contact = legal.getByRole('link', { name: legalNotices.publisher.contact, exact: true });
        await expect(contact).toBeVisible();
        await expect(contact).toHaveAttribute('href', 'mailto:' + legalNotices.publisher.contact);
        await expect(legal.locator('details > p').last()).toContainText(legalNotices.publisher.contact);
      } else {
        await expect(legal.getByText(localizedNotice.contactLabel + ' :', { exact: true })).toHaveCount(0);
      }
      if (legalNotices.status === 'approved') {
        await expect(legal.locator('[role="note"]')).toHaveCount(0);
      } else {
        await expect(legal.locator('[role="note"]')).toBeVisible();
      }
      await expect(legal.locator('input,textarea,[contenteditable]')).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });
}
