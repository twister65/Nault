import { expect, test } from '@playwright/test';

test('installed Android PWA uses an opaque touch-friendly shell and accessibility fallback', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 16)' });
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = query => nativeMatchMedia(query === '(display-mode: standalone)' ? '(min-width: 0px)' : query);
  });
  await page.goto('/');
  const root = page.locator('html');
  const sidebar = page.locator('.nav-container');
  await expect(root).toHaveClass(/android-pwa-appearance/);
  await expect(root).not.toHaveClass(/apple-pwa-vibrancy|mac-native-vibrancy/);
  await page.locator('.mobile-top-bar .nav-button').click();
  await expect(sidebar).toHaveClass(/nav-open/);
  for (const light of [false, true]) {
    await page.locator('body').evaluate((body, enabled) => {
      body.classList.toggle('light-mode', enabled);
      body.classList.toggle('dark-mode', !enabled);
    }, light);
    await expect(sidebar).toHaveCSS('background-color', light ? 'rgb(239, 244, 251)' : 'rgb(36, 40, 50)');
    await expect(page.locator('.content-container')).toHaveCSS('background-color', light ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)');
    await expect(sidebar.locator('.left-nav > li > a:not(.wallet-action-disabled)').first()).toHaveCSS('min-height', '48px');
    expect((await sidebar.boundingBox())?.width).toBeLessThanOrEqual(360);
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(root).not.toHaveClass(/android-pwa-appearance/);
  await page.emulateMedia({ forcedColors: 'none' });
  await expect(root).toHaveClass(/android-pwa-appearance/);
});

for (const [platform, dark, light] of [
  ['linux', 'rgb(37, 39, 42)', 'rgb(241, 242, 244)'],
  ['windows', 'rgb(32, 37, 46)', 'rgb(234, 240, 248)'],
] as const) {
  test(platform + ' desktop shell styles keep wallet content opaque', async ({ page }) => {
    await page.goto('/');
    const root = page.locator('html');
    // Simulate renderer CSS only; real Electron platform selection is unit-tested
    // and still requires native package acceptance on each desktop system.
    await expect(root).not.toHaveClass(/linux-desktop-appearance|windows-desktop-appearance/);
    await root.evaluate((el, name) => el.classList.add(name + '-desktop-appearance'), platform);
    for (const isLight of [false, true]) {
      await page.locator('body').evaluate((body, enabled) => {
        body.classList.toggle('light-mode', enabled);
        body.classList.toggle('dark-mode', !enabled);
      }, isLight);
      await expect(page.locator('.nav-container')).toHaveCSS('background-color', isLight ? light : dark);
      await expect(page.locator('.content-container')).toHaveCSS('background-color', isLight ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)');
      await expect(page.locator('.content-container')).toHaveCSS('backdrop-filter', 'none');
    }
  });
}
