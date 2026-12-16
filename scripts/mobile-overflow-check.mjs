/**
 * Mobile overflow verification script at 360x800 and 390x844 viewports.
 * Usage:
 *   1. npm run build
 *   2. npx vite preview --port 4173
 *   3. node scripts/mobile-overflow-check.mjs
 */
import { chromium } from 'playwright';

const URL = process.env.APP_URL || 'http://localhost:4173';
const VIEWPORTS = [
  { name: '360px', width: 360, height: 800 },
  { name: '390px', width: 390, height: 844 },
];

async function main() {
  const browser = await chromium.launch();
  const failures = [];

  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto(URL, { waitUntil: 'networkidle' });

    // Start a quick career if on StartScreen
    const startBtn = page.locator('button:has-text("Start")').first();
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
      await page.waitForTimeout(600);
    }

    const tabs = ['Home', 'Squad', 'Match', 'Auction', 'More'];
    for (const tab of tabs) {
      const btn = page.locator(`nav button:has-text("${tab}")`).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        if (overflow.scrollWidth > overflow.innerWidth) {
          failures.push(`${vp.name} [${tab}]: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`);
        }
      }
    }
    await page.close();
  }

  await browser.close();
  if (failures.length > 0) {
    console.error('Mobile overflow detected:\n' + failures.join('\n'));
    process.exit(1);
  }
  console.log('All checked screens passed: scrollWidth <= innerWidth at 360px and 390px.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
