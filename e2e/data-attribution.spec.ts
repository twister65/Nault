import { expect, test } from '@playwright/test';

const marketUrl = 'https://www.coingecko.com/en/api';
const monitorUrl = 'https://nanonode.de/';

for (const [locale, width, marketLabel, monitorLabel, updateLabel] of [
  ['en', 1280, 'Data provided by CoinGecko', 'Representative monitoring: Nanonode.de', 'Update Display Settings'],
  ['fr', 360, 'Données fournies par CoinGecko', 'Surveillance des représentants : Nanonode.de', "Mettre à jour l'affichage"],
] as const) {
  test('data sources are locally rendered links and the balance credit follows fiat: ' + locale, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(language => {
      if (!localStorage.getItem('nanovault-appsettings')) {
        localStorage.setItem('nanovault-appsettings', JSON.stringify({
          language, serverName: 'offline', displayCurrency: 'EUR'
        }));
      }
    }, locale);
    const attributionRequests: string[] = [];
    for (const url of [marketUrl, monitorUrl]) {
      await page.route(url, route => {
        attributionRequests.push(route.request().url());
        return route.abort();
      });
    }
    await page.route('https://api.coingecko.com/**', route =>
      route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { market_data: { current_price: { eur: 1, btc: 0.00001 } } } }));
    await page.route('https://nanonode.de/api/**', route =>
      route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { takenAt: Date.now() / 1000, representatives: [] } }));
    await page.goto('/configure-app');
    if (width === 360) await page.locator('.mobile-top-bar .nav-button').click();
    const card = page.locator('.nav-container .nano-card.is-wallet');
    const market = card.locator('.market-data-attribution');
    await expect(market).toBeVisible();
    await expect(market).toHaveText(marketLabel);
    await expect(market).toHaveAttribute('href', marketUrl);
    await expect(market).toHaveAttribute('target', '_blank');
    await expect(market).toHaveAttribute('rel', 'noopener noreferrer');
    const bounds = await card.boundingBox();
    const linkBounds = await market.boundingBox();
    expect(bounds).not.toBeNull();
    expect(linkBounds).not.toBeNull();
    expect(linkBounds!.y + linkBounds!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
    if (width === 360) await page.locator('.mobile-top-bar .nav-button').click();
    const fiat = page.locator('#configure-fiat-currency');
    await expect(fiat).toHaveValue('EUR');
    await fiat.selectOption('');
    await page.getByRole('button', { name: new RegExp(updateLabel, 'i') }).click();
    await expect(market).toHaveCount(0);
    await page.goto('/representatives');
    const monitor = page.locator('app-representatives .representative-source-attribution');
    await expect(monitor).toBeVisible();
    await expect(monitor).toHaveText(monitorLabel);
    await expect(monitor).toHaveAttribute('href', monitorUrl);
    await expect(monitor).toHaveAttribute('rel', 'noopener noreferrer');
    await page.goto('/about-nault');
    const about = page.locator('app-about-nault');
    await expect(about.locator('.market-data-attribution')).toHaveText(marketLabel);
    await expect(about.locator('.representative-source-attribution')).toHaveText(monitorLabel);
    expect(attributionRequests).toEqual([]);
  });
}
