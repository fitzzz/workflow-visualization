// Renders the share card to a PNG with headless Chromium. No server and no network.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

async function loadPlaywright() {
  for (const name of [process.env.PLAYWRIGHT_PATH, 'playwright'].filter(Boolean)) {
    try { return await import(name); } catch { /* try the next one */ }
  }
  return null;
}

/** Returns false when Playwright is not installed, so the build can keep the card it already has. */
export async function renderCard(html, path) {
  const playwright = await loadPlaywright();
  if (!playwright) return false;
  const executablePath = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
  const browser = await playwright.chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, offline: true });
    await page.setContent(html);
    await page.evaluate(() => window.cardReady);
    await page.screenshot({ path });
  } finally {
    await browser.close();
  }
  // Some chat apps skip large previews. With ImageMagick, a 256-color palette cuts the file to about a third.
  const shrunk = spawnSync('magick', [path, '-strip', '-dither', 'Riemersma', '-colors', '256', '-define', 'png:compression-level=9', `PNG8:${path}`]);
  if (shrunk.status !== 0) console.warn('ImageMagick is not installed, so the share card stays at full size.');
  return true;
}
