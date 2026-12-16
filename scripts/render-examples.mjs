#!/usr/bin/env node
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const outDir = join(pkgRoot, 'examples/screenshots');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const EXAMPLES = [
  { docId: 'robotics-fleet-hub', slug: '01-robotics-fleet-hub', waitSelector: '[data-wv-node="flight-control-core"]', height: 820 },
  { docId: 'cicd-release-pipeline', slug: '02-cicd-release-pipeline', waitSelector: '[data-wv-node="policy-gate"]', height: 1040 },
  { docId: 'streaming-topology-routines', slug: '03-streaming-topology-routines', waitSelector: '[data-wv-node="core-orchestrator"]', height: 860 },
  { docId: 'support-inbox-manifold', slug: '04-support-inbox-manifold', waitSelector: '[data-wv-node="sup-classify"]', height: 880 },
  { docId: 'clinical-triage-flow', slug: '05-clinical-triage-flow', waitSelector: '[data-wv-node="med-red-flag"]', height: 860 },
  { docId: 'payments-architecture-tiers', slug: '06-payments-architecture-tiers', waitSelector: '[data-wv-node="double-entry-ledger"]', height: 680 },
  { docId: 'robotics-navigation-hub', slug: '07-robotics-navigation-hub', waitSelector: '[data-wv-node="nav-hub"]', height: 920 },
];

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_PATH) candidates.push(process.env.PLAYWRIGHT_PATH);
  if (process.env.HOME) {
    candidates.push(
      join(process.env.HOME, '.local/share/mise/installs/playwright/latest/node_modules/playwright/index.mjs')
    );
  }
  candidates.push('playwright');
  for (const mod of candidates) {
    try {
      return await import(mod);
    } catch {
      // try next
    }
  }
  throw new Error('Playwright module could not be loaded.');
}

function startStaticServer(rootDir) {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const safeRel = urlPath === '/' ? 'examples/index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = resolve(rootDir, safeRel);
      if (!fullPath.startsWith(rootDir) || !existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(readFileSync(fullPath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ server, baseUrl: `http://127.0.0.1:${addr.port}/examples/index.html` });
    });
  });
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const { chromium } = await loadPlaywright();
  const { server, baseUrl } = await startStaticServer(pkgRoot);
  let browser;
  try {
    const executablePath = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    for (const ex of EXAMPLES) {
      const context = await browser.newContext({
        viewport: { width: 1400, height: ex.height },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await page.goto(`${baseUrl}?embed=1&doc=${encodeURIComponent(ex.docId)}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(ex.waitSelector);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
      const outPath = join(outDir, `${ex.slug}.png`);
      await page.screenshot({ path: outPath });
      await context.close();
      console.log(`Captured ${outPath}`);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error('Screenshot rendering FAILED:', err);
  process.exit(1);
});
