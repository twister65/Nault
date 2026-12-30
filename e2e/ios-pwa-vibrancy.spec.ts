import { expect, test } from '@playwright/test';

const mac = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/27.3 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 };
const iphone = {
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  platform: 'iPhone', maxTouchPoints: 5
};

test('installed iOS PWA uses decorative glass only in the navigation shell', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(device => {
    for (const [key, value] of Object.entries(device)) {
      Object.defineProperty(navigator, key, { configurable: true, value });
    }
  }, { ...iphone, standalone: true });
  const cdp = await page.context().newCDPSession(page);
  let lightAppearance = false;
  const accessibility = async (reduced = false, contrast = false, forced = false) => {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-transparency', value: reduced ? 'reduce' : 'no-preference' },
        { name: 'prefers-contrast', value: contrast ? 'more' : 'no-preference' },
        { name: 'forced-colors', value: forced ? 'active' : 'none' },
        { name: 'prefers-color-scheme', value: lightAppearance ? 'light' : 'dark' }
      ]
    });
  };
  await accessibility();
  await page.goto('/');
  const root = page.locator('html');
  const sidebar = page.locator('.nav-container');
  const toolbar = page.locator('.mobile-top-bar');
  const content = page.locator('.content-container');
  const balance = sidebar.locator('.nano-card.is-wallet');
  const search = sidebar.locator('.nav-search input');
  await expect(root).toHaveClass(/apple-pwa-vibrancy/);
  await expect(root).not.toHaveClass(/mac-native-vibrancy/);
  await expect(page.locator('.mac-vibrancy-fullscreen-control')).toHaveCount(0);
  await expect(page.locator('body')).toHaveClass(/(?:light|dark)-mode/);
  await expect(toolbar).toBeVisible();
  await toolbar.locator('.nav-button').click();
  await expect(sidebar).toHaveClass(/nav-open/);

  for (const light of [false, true]) {
    lightAppearance = light;
    await accessibility();
    await expect(page.locator('body')).toHaveClass(light ? /light-mode/ : /dark-mode/);
    const base = light ? 'rgb(245, 247, 251)' : 'rgb(31, 31, 36)';
    const wallet = light ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)';
    await expect(sidebar).toHaveCSS('background-color', base);
    await expect(sidebar).toHaveCSS('background-image', /radial-gradient/);
    await expect(toolbar).toHaveCSS('background-image', /radial-gradient/);
    await expect(content).toHaveCSS('background-color', wallet);
    await expect(content).toHaveCSS('backdrop-filter', 'none');
    await expect(balance).toHaveCSS('background-color', light ? 'rgb(239, 246, 254)' : 'rgb(47, 50, 65)');
    await expect(search).toHaveCSS('background-color', light ? base : 'rgb(34, 34, 42)');
    for (const [reduced, contrast] of [[true, false], [false, true], [true, true]]) {
      await accessibility(reduced, contrast);
      await expect(sidebar).toHaveCSS('background-image', 'none');
      await expect(toolbar).toHaveCSS('background-image', 'none');
      await expect(page.getByRole('checkbox', { name: 'Vibrancy' })).toBeDisabled();
      await expect(content).toHaveCSS('background-color', wallet);
    }
    await accessibility(false, false, true);
    await expect(sidebar).toHaveCSS('background-image', 'none');
    await expect(page.getByRole('checkbox', { name: 'Vibrancy' })).toBeDisabled();
    await accessibility();
    await expect(page.getByRole('checkbox', { name: 'Vibrancy' })).toBeEnabled();
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toHaveCSS('background-image', /radial-gradient/);
  await cdp.detach();
});

for (const [name, device] of [
  ['iPhone browser tab', { ...iphone, standalone: false }],
  ['macOS browser tab', { ...mac, standalone: false }],
  ['Android browser tab', { userAgent: 'Mozilla/5.0 (Linux; Android 16)', platform: 'Linux armv8l', maxTouchPoints: 5, standalone: false }],
] as const) {
  test(name + ' retains the ordinary web appearance', async ({ page }) => {
    await page.addInitScript(device => {
      for (const [key, value] of Object.entries(device)) {
        Object.defineProperty(navigator, key, { configurable: true, value });
      }
    }, device);
    await page.goto('/');
    await expect(page.locator('body')).toHaveClass(/(?:light|dark)-mode/);
    await expect(page.locator('html')).not.toHaveClass(/apple-pwa-vibrancy/);
    await expect(page.locator('.nav-container')).toHaveCSS('background-image', 'none');
    await expect(page.locator('.pwa-vibrancy-control')).toHaveCount(0);
  });
}

for (const [name, device] of [
  ['macOS Safari web app', mac],
  ['iPhone installed WebKit PWA', iphone],
  ['desktop-class iPad installed WebKit PWA', { ...mac, maxTouchPoints: 5 }],
] as const) {
  test(name + ' works without the reduced-transparency media feature and keeps manual preference', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.addInitScript(device => {
      for (const [key, value] of Object.entries(device)) {
        Object.defineProperty(navigator, key, { configurable: true, value });
      }
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => {
        if (query.includes('prefers-reduced-transparency')) {
          return matchMedia('(unknown-nault-test-feature: unknown)');
        }
        if (query === '(display-mode: standalone)') return matchMedia('(min-width: 0px)');
        return matchMedia(query);
      };
    }, { ...device, standalone: false });
    await page.goto('/');
    const root = page.locator('html');
    const sidebar = page.locator('.nav-container');
    const control = page.getByRole('checkbox', { name: 'Vibrancy' });
    await expect(root).toHaveClass(/apple-pwa-vibrancy/);
    await expect(sidebar).toHaveCSS('background-image', /radial-gradient/);
    await expect(control).toBeChecked();
    await control.uncheck();
    await expect(root).not.toHaveClass(/apple-pwa-vibrancy/);
    await expect(sidebar).toHaveCSS('background-image', 'none');
    await page.reload();
    await expect(control).not.toBeChecked();
    await expect(root).not.toHaveClass(/apple-pwa-vibrancy/);
    await control.check();
    await expect(root).toHaveClass(/apple-pwa-vibrancy/);
    await expect(sidebar).toHaveCSS('background-image', /radial-gradient/);
    await page.reload();
    await expect(control).toBeChecked();
    await expect(root).toHaveClass(/apple-pwa-vibrancy/);
  });
}
