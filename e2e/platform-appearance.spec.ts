import { expect, test } from '@playwright/test';

test('installed Android PWA uses an opaque touch-friendly shell and accessibility fallback', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 16)' });
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'Linux armv8l' });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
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
    await page.emulateMedia({ colorScheme: light ? 'light' : 'dark' });
    await expect(page.locator('body')).toHaveClass(light ? /light-mode/ : /dark-mode/);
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

test('Android PWA wins over a conflicting MacIntel host platform hint', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 16)' });
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' });
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = query => nativeMatchMedia(query === '(display-mode: standalone)' ? '(min-width: 0px)' : query);
  });
  await page.goto('/');
  const root = page.locator('html');
  await expect(root).toHaveClass(/android-pwa-appearance/);
  await expect(root).not.toHaveClass(/apple-pwa-vibrancy|mac-native-vibrancy/);
});

// A fake narrow desktop bridge exercises the real settings UI and renderer
// classes. Native persistence, title bars and material require hardware tests.
for (const [platform, profile, dark, light] of [
  ['linux', 'linux', 'rgb(37, 39, 42)', 'rgb(241, 242, 244)'],
  ['win32', 'windows', 'rgb(32, 37, 46)', 'rgb(234, 240, 248)'],
  ['darwin', 'vibrancy', null, null],
] as const) {
  test(platform + ' offers only Electron and its platform theme, with persisted changes', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.addInitScript(({ platform, profile }) => {
      const current = () => localStorage.getItem('test-native-profile') ?? profile;
      window.naultDesktop = {
        platform,
        getSystemLocale: async () => 'en-US',
        setMenuLanguage: async () => true,
        isNetworkOnline: async () => true,
        on: () => true, send: () => true,
        releaseLedgerUsb: async () => true,
        beginLedgerSigning: async () => true, endLedgerSigning: async () => true,
        appearance: {
          get: async () => current(),
          set: async value => {
            if (value !== 'electron' && value !== profile) return false;
            localStorage.setItem('test-native-profile', value);
            return true;
          }
        }
      };
    }, { platform, profile });
    await page.goto('/configure-app');
    const root = page.locator('html');
    const selector = page.locator('#desktop-appearance');
    const platformClass = profile + '-desktop-appearance';
    await expect(selector).toHaveValue(profile);
    await expect(selector.locator('option')).toHaveText(['Electron', profile === 'windows' ? 'Windows' : profile === 'linux' ? 'Linux' : 'Vibrancy']);
    await expect(page.locator('.nav-container > .footer')).toHaveCount(1);
    await expect(page.locator('.footer-attribution .app-brand')).toContainText('Nault by Twister');
    await expect(page.locator('.footer-actions, .mac-vibrancy-fullscreen-control, .pwa-vibrancy-control')).toHaveCount(0);
    if (dark && light) {
      for (const isLight of [false, true]) {
        await page.emulateMedia({ colorScheme: isLight ? 'light' : 'dark' });
        await expect(page.locator('body')).toHaveClass(isLight ? /light-mode/ : /dark-mode/);
        await expect(root).toHaveClass(new RegExp(platformClass));
        await expect(page.locator('.nav-container')).toHaveCSS('background-color', isLight ? light : dark);
        await expect(page.locator('.content-container')).toHaveCSS('background-color', isLight ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)');
      }
    }
    await selector.selectOption('electron');
    await expect(selector).toHaveValue('electron');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('test-native-profile'))).toBe('electron');
    await expect(root).not.toHaveClass(/linux-desktop-appearance|windows-desktop-appearance/);
    await page.reload();
    await expect(selector).toHaveValue('electron');
    await selector.selectOption(profile);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('test-native-profile'))).toBe(profile);
    await page.reload();
    await expect(selector).toHaveValue(profile);
    if (dark && light) {
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(root).not.toHaveClass(new RegExp(platformClass));
      await expect(selector).toHaveValue(profile);
      await page.emulateMedia({ forcedColors: 'none' });
      await expect(root).toHaveClass(new RegExp(platformClass));
    }
  });
}
