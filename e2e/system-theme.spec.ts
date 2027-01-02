import { expect, test } from '@playwright/test';

for (const initial of ['light', 'dark'] as const) {
  test('system theme starts in ' + initial + ' and changes live without a manual override', async ({ page }) => {
    await page.emulateMedia({ colorScheme: initial });
    // Older versions saved the opposite theme. Retire only that preference.
    await page.addInitScript(() => {
      if (localStorage.getItem('nanovault-appsettings')) return;
      localStorage.setItem('nanovault-appsettings', JSON.stringify({
        language: 'en', displayCurrency: 'EUR', lightModeEnabled: matchMedia('(prefers-color-scheme: dark)').matches
      }));
    });
    await page.goto('/');
    const body = page.locator('body');
    const logo = page.locator('picture img[alt="Logo"]');
    for (const scheme of [initial, initial === 'light' ? 'dark' : 'light', initial]) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect(body).toHaveClass(new RegExp('\\b' + scheme + '-mode\\b'));
      await expect(body).not.toHaveClass(new RegExp('\\b' + (scheme === 'light' ? 'dark' : 'light') + '-mode\\b'));
      await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(scheme === 'light' ? '/nault-logo.svg' : '/nault-logo-night-mode.svg');
      await expect(page.locator('.content-container')).toHaveCSS('background-color', scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)');
    }
    await expect(page.locator('.dark-mode-click-area')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-appsettings') || '{}').lightModeEnabled)).toBeUndefined();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nanovault-appsettings') || '{}').displayCurrency)).toBe('EUR');
    await page.goto('/configure-app');
    await expect(page.getByRole('heading', { name: 'Display Settings' })).toBeVisible();
    await expect(page.getByText(/^(Dark|Light) Mode$/i)).toHaveCount(0);
  });
}

test('theme follows the current preference when the PWA returns to the foreground after a missed media event', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = match(query);
      if (query === '(prefers-color-scheme: dark)') {
        // Simulate a suspended PWA missing the change notification.
        result.addEventListener = () => {};
      }
      return result;
    };
  });
  await page.goto('/');
  const body = page.locator('body');
  await expect(body).toHaveClass(/dark-mode/);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(body).toHaveClass(/light-mode/);
  await expect(body).not.toHaveClass(/dark-mode/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(body).toHaveClass(/dark-mode/);
  await expect(body).not.toHaveClass(/light-mode/);
});
