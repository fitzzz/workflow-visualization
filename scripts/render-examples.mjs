#!/usr/bin/env node
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutView } from '../src/core/layout.ts';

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

// Every example renders at one uniform 1720px width and exact 100% canvas scale so box typography
// stays visually identical across every screenshot in the GitHub gallery.
const UNIFORM_WIDTH = 1720;

const EXAMPLES = [
  { file: '01-robotics-fleet-hub.json', docId: 'robotics-fleet-hub', slug: '01-robotics-fleet-hub', waitSelector: '[data-wv-node="flight-control-core"]' },
  { file: '02-cicd-release-pipeline.json', docId: 'cicd-release-pipeline', slug: '02-cicd-release-pipeline', waitSelector: '[data-wv-node="policy-gate"]' },
  { file: '03-streaming-topology-routines.json', docId: 'streaming-topology-routines', slug: '03-streaming-topology-routines', waitSelector: '[data-wv-node="core-orchestrator"]' },
  { file: '04-support-inbox-manifold.json', docId: 'support-inbox-manifold', slug: '04-support-inbox-manifold', waitSelector: '[data-wv-node="sup-classify"]' },
  { file: '05-clinical-triage-flow.json', docId: 'clinical-triage-flow', slug: '05-clinical-triage-flow', waitSelector: '[data-wv-node="med-red-flag"]' },
  { file: '06-payments-architecture-tiers.json', docId: 'payments-architecture-tiers', slug: '06-payments-architecture-tiers', waitSelector: '[data-wv-node="double-entry-ledger"]' },
  { file: '07-robotics-navigation-hub.json', docId: 'robotics-navigation-hub', slug: '07-robotics-navigation-hub', waitSelector: '[data-wv-node="nav-hub"]' },
  { file: '08-observatory-map.json', docId: 'observatory-map', slug: '08-observatory-map', waitSelector: '[data-wv-node="meridian"]' },
  { file: '09-observation-window.json', docId: 'observation-window', slug: '09-observation-window', waitSelector: '[data-wv-node="dawn"]' },
  { file: '10-observatory-architecture.json', docId: 'observatory-architecture', slug: '10-observatory-architecture', waitSelector: '[data-wv-node="run-coordinator"]' },
];

function computeExact100ViewportHeight(file) {
  const doc = JSON.parse(readFileSync(join(pkgRoot, 'examples', file), 'utf8'));
  const view = doc.views[doc.root_view];
  const scene = layoutView(view, { sizeClass: 'regular', containerWidth: UNIFORM_WIDTH, showIntersections: true });
  const fitH = scene.centerOrigin
    ? Math.max(Math.abs(scene.bounds.minY - scene.centerOrigin.y), Math.abs(scene.bounds.maxY - scene.centerOrigin.y)) * 2
    : scene.bounds.height;

  const embedChrome = 30; // 14px top/bottom stage padding + 2px frame border
  const toolbarH = 48;
  const canvasPadY = 64; // 28px top/bottom fit padding + 8px breathing room
  const hasSafety = (view.strips ?? []).some((s) => !s.zone_id);
  const safetyH = hasSafety ? 52 : 0;
  const legendH = view.nodes.some(node => node.presentation) ? 0 : 36;
  const neededCanvasPaneH = Math.ceil(toolbarH + fitH + canvasPadY + safetyH + legendH);

  if (view.panel) {
    const ratio = view.panel.default_canvas_ratio ?? 0.56;
    const splitTotal = Math.ceil(neededCanvasPaneH / ratio);
    return embedChrome + Math.max(splitTotal, neededCanvasPaneH + 300);
  }
  return embedChrome + neededCanvasPaneH;
}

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
      const height = computeExact100ViewportHeight(ex.file);
      const context = await browser.newContext({
        viewport: { width: UNIFORM_WIDTH, height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      await page.goto(`${baseUrl}?embed=1&doc=${encodeURIComponent(ex.docId)}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(ex.waitSelector);
      const zoomPct = await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images, img => img.decode()));
        // Freeze the SVG clock at a repeatable point on every branch.
        for (const animation of document.querySelector('.wv-stage').getAnimations()) animation.finish();
        const svg = document.querySelector('.wv-svg-layer');
        svg.pauseAnimations();
        svg.setCurrentTime(0);
        const frame = document.querySelector('.wv-root').getBoundingClientRect();
        if (frame.top < 0 || frame.left < 0 || frame.right > innerWidth || frame.bottom > innerHeight) {
          throw new Error(`Clipped viewer frame: ${frame.width}x${frame.height} in ${innerWidth}x${innerHeight}`);
        }
        return window.__WV_CONTROLLER.getState().camera.scale * 100;
      });
      if (zoomPct !== 100) {
        throw new Error(`Expected 100% scale for ${ex.slug} at ${UNIFORM_WIDTH}x${height}, got ${zoomPct}%`);
      }
      const outPath = join(outDir, `${ex.slug}.png`);
      await page.screenshot({ path: outPath });
      await context.close();
      console.log(`Captured ${outPath} (${UNIFORM_WIDTH}x${height} @ ${zoomPct}%)`);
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
