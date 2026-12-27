import { expect, test } from '@playwright/test';

test('macOS material styles reveal only shell surfaces and respect accessibility', async ({ page }) => {
  await page.goto('/');
  const root = page.locator('html');
  const sidebar = page.locator('.nav-container');
  const content = page.locator('.content-container');
  const header = page.locator('.nav-header');
  const balanceCard = header.locator('.nano-card.is-wallet');
  const accountPicker = page.locator('.accounts-dropdown');
  const search = page.locator('.nav-search input');
  const toolbar = page.locator('.mobile-top-bar');
  await expect(sidebar).toBeAttached();
  // Ordinary browser/PWA never opts in. Simulate only the isolated preload's
  // class, not native macOS compositing or the accessibility IPC.
  await expect(root).not.toHaveClass(/mac-native-vibrancy/);
  await expect(page.locator('.mac-vibrancy-fullscreen-control')).toHaveCount(0);
  const cdp = await page.context().newCDPSession(page);
  const media = async (reduced: boolean, contrast: boolean, light = false) => {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-transparency', value: reduced ? 'reduce' : 'no-preference' },
        { name: 'prefers-contrast', value: contrast ? 'more' : 'no-preference' },
        { name: 'forced-colors', value: 'none' },
        { name: 'prefers-color-scheme', value: light ? 'light' : 'dark' }
      ]
    });
  };
  await media(false, false);
  await root.evaluate(el => {
    el.classList.add('mac-native-vibrancy', 'mac-native-titlebar');
    const bar = document.createElement('div');
    bar.id = 'nault-mac-titlebar';
    bar.textContent = 'Nault';
    document.body.prepend(bar);
    const modal = document.createElement('div');
    modal.id = 'mac-scanner-fixture';
    modal.className = 'scanner-modal';
    modal.innerHTML = '<div class="modal-content"><app-qr-modal><select class="uk-select"><option>Camera</option></select><div class="uk-card"><video></video></div></app-qr-modal></div>';
    document.body.append(modal);
  });
  const titlebar = page.locator('#nault-mac-titlebar');
  const scanner = page.locator('#mac-scanner-fixture .modal-content');
  await expect(titlebar).toBeVisible();
  for (const light of [false, true]) {
    await media(false, false, light);
    await page.locator('body').evaluate((el, lightMode) => {
      el.classList.toggle('light-mode', lightMode);
      el.classList.toggle('dark-mode', !lightMode);
    }, light);
    const tint = 'rgba(0, 0, 0, 0)';
    const solid = light ? 'rgb(245, 245, 247)' : 'rgb(31, 31, 36)';
    const wallet = light ? 'rgb(255, 255, 255)' : 'rgb(25, 25, 27)';
    await expect(root).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(sidebar).toHaveCSS('background-color', tint);
    await expect(sidebar).toHaveCSS('scrollbar-color', 'auto');
    await expect(sidebar).toHaveCSS('scrollbar-width', 'auto');
    expect(await sidebar.evaluate(el => getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor)).toBe(tint);
    await expect(toolbar).toHaveCSS('background-color', tint);
    await expect(titlebar).toHaveCSS('background-color', tint);
    await expect(titlebar).toHaveCSS('height', '36px');
    await expect(content).toHaveCSS('background-color', wallet);
    await expect(scanner).toHaveCSS('background-color', light ? 'rgba(245, 245, 247, 0.78)' : 'rgba(31, 31, 36, 0.72)');
    await expect(scanner).toHaveCSS('backdrop-filter', 'blur(28px)');
    await expect(scanner.locator('select')).toHaveCSS('background-color', wallet);
    await expect(scanner.locator('video')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    // The header must not paint an opaque rectangle over the native sidebar.
    // The actual balance card and account picker remain independent solid surfaces.
    await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(balanceCard).toHaveCSS('background-color', light ? 'rgb(239, 246, 254)' : 'rgb(47, 50, 65)');
    await expect(accountPicker).toHaveCSS('background-color', 'rgb(44, 45, 57)');
    await expect(search).toHaveCSS('background-color', solid);
    if (light) {
      // Wallet-free fixture exercises the exact status-widget selectors.
      await header.evaluate(el => {
        const fixture = document.createElement('div');
        fixture.id = 'mac-light-status-fixture';
        fixture.innerHTML = '<div class="nav-status-row half-muted interactable"><div class="status-icon">Lock</div><div class="status-labels"><div class="label primary half-muted">Locked</div></div></div><div class="nav-representative-info"><div class="representative"><div class="representative-health-row health-green"><div class="health-icon"></div><div class="label">Good representative</div></div></div></div>';
        el.append(fixture);
      });
      const fixture = page.locator('#mac-light-status-fixture');
      await expect(fixture.locator('.status-icon')).toHaveCSS('color', 'rgb(48, 48, 52)');
      await expect(fixture.locator('.label.half-muted')).toHaveCSS('color', 'rgb(48, 48, 52)');
      await expect(fixture.locator('.health-green .label')).toHaveCSS('color', 'rgb(23, 96, 61)');
      await expect(fixture.locator('.health-icon')).toHaveCSS('background-color', 'rgb(23, 96, 61)');
      await expect(sidebar).toHaveCSS('color-scheme', 'light');
      await fixture.evaluate(el => el.remove());
    }
    for (const [reduced, contrast] of [[true, false], [false, true], [true, true]]) {
      await media(reduced, contrast, light);
      await expect(sidebar).toHaveCSS('background-color', solid);
      expect(await sidebar.evaluate(el => getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor)).toBe(solid);
      await expect(toolbar).toHaveCSS('background-color', solid);
      await expect(titlebar).toHaveCSS('background-color', solid);
      await expect(content).toHaveCSS('background-color', wallet);
      await expect(scanner).toHaveCSS('background-color', solid);
      await expect(scanner).toHaveCSS('backdrop-filter', 'none');
      await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(balanceCard).toHaveCSS('background-color', light ? 'rgb(239, 246, 254)' : 'rgb(47, 50, 65)');
      await expect(page.locator('body')).toHaveCSS('background-color', wallet);
    }
    await media(false, false, !light);
    await expect(sidebar).toHaveCSS('background-color', solid);
    await expect(titlebar).toHaveCSS('background-color', solid);
    await expect(scanner).toHaveCSS('background-color', solid);
    await expect(scanner).toHaveCSS('backdrop-filter', 'none');
    await media(false, false, light);
    await expect(sidebar).toHaveCSS('background-color', tint);
  }
  await page.setViewportSize({ width: 850, height: 720 });
  await expect(toolbar).toHaveCSS('top', '36px');
  await expect(sidebar).toHaveCSS('height', '634px');
  await root.evaluate(el => el.classList.add('mac-native-fullscreen'));
  await expect(titlebar).toBeHidden();
  await expect(toolbar).toHaveCSS('top', '0px');
  await expect(sidebar).toHaveCSS('height', '670px');
  await root.evaluate(el => el.classList.remove('mac-native-vibrancy'));
  await expect(sidebar).toHaveCSS('background-color', 'rgb(245, 245, 247)');
  await expect(scanner).toHaveCSS('backdrop-filter', 'none');
  await root.evaluate(el => el.classList.remove('mac-native-titlebar', 'mac-native-fullscreen'));
  await expect(sidebar).toHaveCSS('background-color', 'rgb(244, 250, 255)');
  await cdp.detach();
});

// This tests the renderer control with a narrow fake bridge; real macOS
// compositor and menu/keyboard behavior remain a hardware test.
test('macOS Vibrancy control follows native state and toggles both ways', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    let simpleFullscreen = false;
    let nativeFullscreen = false;
    let listener: ((state: NaultMacFullscreenState) => void) | undefined;
    const publish = () => listener?.({ simpleFullscreen, nativeFullscreen, label: 'Fullscreen · Vibrancy' });
    window.naultDesktop = {
      getSystemLocale: async () => 'en-US',
      setMenuLanguage: async () => true,
      isNetworkOnline: async () => true,
      on: () => true, send: () => true,
      releaseLedgerUsb: async () => true,
      beginLedgerSigning: async () => true, endLedgerSigning: async () => true,
      macVibrantFullscreen: {
        subscribe: callback => {
          listener = callback;
          publish();
          return () => { listener = undefined; };
        },
        toggle: async () => {
          if (nativeFullscreen) return false;
          simpleFullscreen = !simpleFullscreen;
          publish();
          return true;
        }
      }
    };
    window.addEventListener('test-vibrancy-shortcut', () => {
      simpleFullscreen = !simpleFullscreen;
      publish();
    });
    window.addEventListener('test-native-fullscreen', () => {
      simpleFullscreen = false;
      nativeFullscreen = true;
      publish();
    });
  });
  await page.goto('/');
  const button = page.locator('.dark-mode-column').getByRole('button', { name: 'Fullscreen · Vibrancy' });
  await expect(button).toHaveText('');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button.locator('[data-fullscreen-icon="enter"]')).toBeVisible();
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button.locator('[data-fullscreen-icon="exit"]')).toBeVisible();
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button.locator('[data-fullscreen-icon="enter"]')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('test-vibrancy-shortcut')));
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button.locator('[data-fullscreen-icon="exit"]')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('test-native-fullscreen')));
  await expect(button).toBeDisabled();
});
