#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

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
      const safeRel = urlPath === '/' ? 'demo/index.html' : urlPath.replace(/^\/+/, '');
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
      resolvePromise({ server, url: `http://127.0.0.1:${addr.port}/demo/index.html` });
    });
  });
}

async function runViewportChecks(browser, url, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-wv-node="core-platform"]');

  // 1. Zero horizontal overflow on Overview
  const checkOverflow = async (stage) => {
    const metrics = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    assert.ok(
      metrics.scrollW <= metrics.clientW,
      `[${label}/${stage}] Horizontal overflow: scrollWidth=${metrics.scrollW} > clientWidth=${metrics.clientW}`
    );
  };
  await checkOverflow('overview');

  // 2. Drill from Overview -> Growth (clicking Growth node on canvas)
  await page.click('[data-wv-node="team-growth"]');
  await page.waitForSelector('[data-wv-node="growth-hub"]');
  await checkOverflow('growth');

  // Verify Growth is visually centered (<= 1px error) AND intersection portals visible
  const growthCheck = await page.evaluate(() => {
    const vp = document.querySelector('.wv-viewport').getBoundingClientRect();
    const hub = document.querySelector('[data-wv-node="growth-hub"]').getBoundingClientRect();
    const hubCx = hub.left + hub.width / 2;
    const hubCy = hub.top + hub.height / 2;
    const vpCx = vp.left + vp.width / 2;
    const vpCy = vp.top + vp.height / 2;
    const portals = document.querySelectorAll('[data-wv-portal="true"]').length;
    return {
      dx: Math.abs(hubCx - vpCx),
      dy: Math.abs(hubCy - vpCy),
      err: Math.hypot(hubCx - vpCx, hubCy - vpCy),
      portals,
    };
  });
  assert.ok(
    growthCheck.err <= 1.0,
    `[${label}] Growth hub center error expected <= 1.0px (measured ${growthCheck.err.toFixed(2)}px, dx=${growthCheck.dx.toFixed(2)}, dy=${growthCheck.dy.toFixed(2)})`
  );
  assert.ok(growthCheck.portals >= 4, `[${label}] Expected >= 4 intersection portals on Growth, got ${growthCheck.portals}`);

  // 3. Navigate into Verification Stage 1 (Split View)
  await page.click('[data-demo-target="verification-stage1-review"]');
  await page.waitForSelector('[data-wv-node="auto-rule-hit"]');
  await page.waitForSelector('[data-wv-kpi="active-rules"]');
  await checkOverflow('verification-stage1');

  // Verify Split View has canvas on top half + KPI dashboard & Stop control on bottom half
  const splitCheck = await page.evaluate(() => {
    const canvas = document.querySelector('.wv-canvas-pane').getBoundingClientRect();
    const panel = document.querySelector('.wv-panel-pane').getBoundingClientRect();
    const stopCtrl = !!document.querySelector('[data-wv-control="stop-s1-worker"]');
    const safetyChips = document.querySelectorAll('[data-wv-safety-item]').length;
    return {
      canvasBottom: canvas.bottom,
      panelTop: panel.top,
      panelHeight: panel.height,
      stopCtrl,
      safetyChips,
    };
  });
  assert.ok(splitCheck.panelHeight > 80, `[${label}] Split panel should be visible with height > 80px`);
  assert.ok(splitCheck.panelTop >= splitCheck.canvasBottom - 2, `[${label}] Panel must sit below canvas`);
  assert.equal(splitCheck.stopCtrl, true, `[${label}] Stop Stage 1 Worker control must be present`);
  assert.equal(splitCheck.safetyChips, 5, `[${label}] Expected 5 safety net chips`);

  // 4. Click decision diamond -> Inspector opens
  await page.click('[data-wv-node="auto-rule-hit"]');
  await page.waitForSelector('.wv-inspector');
  const inspectorText = await page.locator('.wv-inspector').textContent();
  assert.ok(inspectorText && inspectorText.includes('Automatic rule hit?'), `[${label}] Inspector must display decision title`);
  assert.ok(inspectorText.includes('Monthly revenue under $20K'), `[${label}] Inspector must display rule predicates`);

  // Close Inspector
  await page.click('.wv-inspector-close');

  // 5. Click KPI -> highlights linked nodes on canvas
  await page.click('[data-wv-kpi="active-rules"]');
  const highlighted = await page.evaluate(() => {
    const el = document.querySelector('[data-wv-node="auto-rule-hit"]');
    return el?.getAttribute('data-highlighted');
  });
  assert.equal(highlighted, 'true', `[${label}] Clicking active-rules KPI must highlight auto-rule-hit node`);
  // Clear KPI selection
  await page.click('[data-wv-kpi="active-rules"]');

  // 6. Click "Show example" -> steps through synthetic trace
  await page.click('[data-wv-example-btn]');
  await page.waitForSelector('.wv-example-bar');
  const barText1 = await page.locator('.wv-example-bar').textContent();
  assert.ok(barText1 && barText1.includes('Step 1/'), `[${label}] Example bar should start at Step 1`);
  await page.click('.wv-example-bar button:has-text("Next")');
  const barText2 = await page.locator('.wv-example-bar').textContent();
  assert.ok(barText2 && barText2.includes('Step 2/'), `[${label}] Example bar should advance to Step 2`);
  await page.click('.wv-example-bar button:has-text("Done")');

  // 7. Wheel zoom smoothly changes scale
  const scaleBefore = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  const vpBox = await page.locator('.wv-viewport').boundingBox();
  await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
  await page.mouse.wheel(0, -180);
  const scaleAfter = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  assert.ok(scaleAfter > scaleBefore, `[${label}] Wheel zoom in should increase scale (${scaleBefore} -> ${scaleAfter})`);

  // 8. Switch to Topology & Routines (3-column architecture + focal stack + scheduled routines)
  await page.click('[data-demo-target="acme-platform-topology"]');
  await page.waitForSelector('[data-wv-node="core-stage1-worker"][data-surface="focal"]');
  await page.waitForSelector('[data-wv-node="core-shadow-stages"][data-standby="true"]');
  await page.waitForSelector('[data-wv-node="routine-db-backup"] .wv-node-schedule');
  await checkOverflow('acme-platform-topology');

  const topoCheck = await page.evaluate(() => {
    const focalCount = document.querySelectorAll('[data-surface="focal"]').length;
    const schedCount = document.querySelectorAll('.wv-node-schedule').length;
    return { focalCount, schedCount };
  });
  assert.ok(topoCheck.focalCount >= 6, `[${label}] Expected >= 6 focal core cards, got ${topoCheck.focalCount}`);
  assert.ok(topoCheck.schedCount >= 5, `[${label}] Expected >= 5 scheduled routine badges, got ${topoCheck.schedCount}`);

  // 9. Switch to Billing Invoice Manifold (multi-band swimlane + 1-to-4 vertical fan-out + dashed portal + sidecar)
  await page.click('[data-demo-target="acme-billing-manifold"]');
  await page.waitForSelector('[data-wv-node="bm-sort-type"]');
  await page.waitForSelector('[data-wv-node="bm-inbox-zero"]');
  await page.waitForSelector('[data-wv-node="bm-return-verify"]');
  await checkOverflow('acme-billing-manifold');

  const manifoldCheck = await page.evaluate(() => {
    const watchdogs = document.querySelectorAll('[data-wv-safety-item]').length;
    const pills = Array.from(document.querySelectorAll('.wv-edge-pill')).map((el) => el.textContent || '');
    return { watchdogs, pills };
  });
  assert.equal(manifoldCheck.watchdogs, 4, `[${label}] Expected 4 billing watchdog chips`);
  assert.ok(manifoldCheck.pills.includes('DISPUTE'), `[${label}] Expected DISPUTE manifold label`);
  assert.ok(manifoldCheck.pills.includes('INVOICE'), `[${label}] Expected INVOICE manifold label`);

  // 10. Switch to Legacy Plan v1 (Guarded mode) and verify data-note-anchor parity
  await page.click('[data-demo-target="legacy-plan-v1"]');
  await page.waitForSelector('[data-note-anchor="diagram:plan-validator"]');
  await checkOverflow('legacy-plan-v1');

  assert.deepEqual(consoleErrors, [], `[${label}] Console errors detected: ${consoleErrors.join('; ')}`);
  assert.deepEqual(pageErrors, [], `[${label}] Page errors detected: ${pageErrors.join('; ')}`);

  await context.close();
  console.log(
    `[chromium ${label}] PASSED (0 console errors, 0 page errors, 0 overflow, Growth center err=${growthCheck.err.toFixed(2)}px, wheel zoom ${scaleBefore.toFixed(2)} -> ${scaleAfter.toFixed(2)})`
  );
}

async function main() {
  const { chromium } = await loadPlaywright();
  const { server, url } = await startStaticServer(pkgRoot);
  let browser;
  try {
    const executablePath = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    await runViewportChecks(browser, url, { width: 1440, height: 900 }, '1440x900');
    await runViewportChecks(browser, url, { width: 390, height: 844 }, '390x844');
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error('Chromium verification FAILED:', err);
  process.exit(1);
});
