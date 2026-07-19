const { chromium } = require('@playwright/test');

const base = 'https://open-collab-ai-lab.jys20240601.chatgpt.site';
const routes = ['/', '/posts/import', '/posts/new', '/posts/compare-accessible-map-tools', '/posts/compare-accessible-map-tools/solve'];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const consoleErrors = [];
  page.on('console', msg => msg.type() === 'error' && consoleErrors.push(msg.text()));
  page.on('pageerror', error => consoleErrors.push(error.message));
  const results = [];
  for (const route of routes) {
    const response = await page.goto(base + route, { waitUntil: 'networkidle' });
    results.push({
      route,
      status: response?.status(),
      finalUrl: page.url(),
      title: await page.title(),
      heading: await page.locator('h1').first().textContent().catch(() => null),
      links: await page.locator('a').evaluateAll(nodes => nodes.map(a => ({ text: a.textContent.trim(), href: a.href }))),
    });
  }
  await page.screenshot({ path: '02. output/playwright-site-check.png', fullPage: true });
  console.log(JSON.stringify({ results, consoleErrors }, null, 2));
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
