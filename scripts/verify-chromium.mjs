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
  '.woff2': 'font/woff2',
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
      resolvePromise({ server, url: `http://127.0.0.1:${addr.port}/examples/index.html` });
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
  await page.waitForSelector('[data-wv-node="flight-control-core"]');
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    // FontFaceSet.check() alone also succeeds for an undeclared family.
    return [...document.fonts].filter((face) => face.status === 'loaded')
      .map((face) => face.family.replaceAll('"', ''));
  });
  for (const family of ['Inter Variable', 'Geist Mono']) {
    assert.ok(loadedFonts.includes(family), `[${label}] Missing loaded font: ${family}`);
  }

  const checkOverflow = async (stage) => {
    const metrics = await page.evaluate(() => {
      const { report, camera } = window.__WV_CONTROLLER.getState();
      const clipped = [];
      const unexpectedTitles = [];
      for (const card of document.querySelectorAll('[data-wv-node]')) {
        const box = card.getBoundingClientRect();
        const id = card.getAttribute('data-wv-node');
        const kind = card.dataset.kind;
        const title = getComputedStyle(card.querySelector('.wv-node-label'));
        const size = kind === 'hub' ? '15px' : '13.5px';
        const weight = kind === 'hub' ? '600' : kind === 'decision' ? '520' : '575';
        if (title.fontSize !== size || title.fontWeight !== weight) {
          unexpectedTitles.push([id, title.fontSize, title.fontWeight]);
        }
        for (const row of card.querySelectorAll('.wv-node-label, .wv-node-eyebrow, .wv-node-summary, .wv-node-schedule, .wv-badge, .wv-live-badge, .wv-member-chip')) {
          const r = row.getBoundingClientRect();
          if (r.left < box.left || r.top < box.top || r.right > box.right || r.bottom > box.bottom ||
              row.scrollWidth > row.clientWidth + 1 || row.scrollHeight > row.clientHeight + 1) {
            clipped.push([id, row.className]);
          }
        }
      }
      return {
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        zoom: document.querySelector('[data-wv-zoom-readout]').textContent,
        expectedZoom: Math.round(camera.scale * 100) + '%',
        wires: report.wiresThroughNodes,
        overlaps: report.overlappingSegments,
        jogs: report.microJogs,
        clipped,
        unexpectedTitles,
        mixedCaseEdges: [...document.querySelectorAll('.wv-edge-pill')]
          .filter((el) => getComputedStyle(el).textTransform !== 'uppercase')
          .map((el) => el.textContent),
      };
    });
    assert.deepEqual(metrics.clipped, [], `[${label}/${stage}] Card text outside its bounds`);
    assert.deepEqual(metrics.unexpectedTitles, [], `[${label}/${stage}] Unexpected card typography`);
    assert.deepEqual(metrics.mixedCaseEdges, [], `[${label}/${stage}] Edge labels must be uppercase`);
    assert.equal(metrics.wires, 0, `[${label}/${stage}] Wire through a card`);
    assert.equal(metrics.overlaps, 0, `[${label}/${stage}] Overlapping wire segments`);
    assert.equal(metrics.jogs, 0, `[${label}/${stage}] Micro-jog wire kinks`);
    assert.equal(metrics.zoom, metrics.expectedZoom, `[${label}/${stage}] Stale zoom readout`);
    assert.ok(
      metrics.scrollW <= metrics.clientW,
      `[${label}/${stage}] Horizontal overflow: scrollWidth=${metrics.scrollW} > clientWidth=${metrics.clientW}`
    );
  };
  await checkOverflow('robotics-fleet-hub');

  // 1. Drill from Robotics Fleet Hub -> Path Planner Subsystem Hub (clicking canvas node)
  await page.click('[data-wv-node="sub-navigation"]');
  await page.waitForSelector('[data-wv-node="nav-hub"]');
  await checkOverflow('robotics-navigation-hub');

  // Verify focal hub is visually centered (<= 1.0px error) AND intersection portals visible
  const hubCheck = await page.evaluate(() => {
    const vp = document.querySelector('.wv-viewport').getBoundingClientRect();
    const hub = document.querySelector('[data-wv-node="nav-hub"]').getBoundingClientRect();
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
    hubCheck.err <= 1.0,
    `[${label}] Path Planner hub center error expected <= 1.0px (measured ${hubCheck.err.toFixed(2)}px)`
  );
  assert.ok(hubCheck.portals >= 4, `[${label}] Expected >= 4 intersection portals on Path Planner, got ${hubCheck.portals}`);

  // 2. Navigate into CI/CD Release Pipeline (Split View + KPIs + Safety Nets + Trace)
  await page.click('[data-example-target="cicd-release-pipeline"]');
  await page.waitForSelector('[data-wv-node="policy-gate"]');
  await page.waitForSelector('[data-wv-kpi="policy-pass"]');
  await checkOverflow('cicd-release-pipeline');

  const splitCheck = await page.evaluate(() => {
    const canvas = document.querySelector('.wv-canvas-pane').getBoundingClientRect();
    const panel = document.querySelector('.wv-panel-pane').getBoundingClientRect();
    const stopCtrl = !!document.querySelector('[data-wv-control="freeze-deploys"]');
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
  assert.equal(splitCheck.stopCtrl, true, `[${label}] Pause Production Deploys control must be present`);
  assert.equal(splitCheck.safetyChips, 4, `[${label}] Expected 4 deployment safety net chips`);

  const path = page.locator('[data-wv-node="policy-gate"] .wv-diamond path');
  assert.equal((await path.getAttribute('d')).match(/Q/g)?.length, 4);
  assert.equal(await page.locator('[data-wv-node="git-tag-push"] .wv-node-eyebrow').textContent(), 'TRIGGER');
  assert.equal(await page.locator('[data-wv-node="canary-shadow"] .wv-node-eyebrow').textContent(), 'STANDBY');

  const typography = await page.evaluate(() =>
    ['.wv-node-eyebrow', '[data-kind="trigger"] .wv-node-label', '[data-kind="decision"] .wv-node-label',
      '.wv-edge-pill', '.wv-zone-header', '.wv-zone-note', '.wv-zoom-readout', '.wv-btn', '.wv-kpi-value']
      .map((selector) => {
        const style = getComputedStyle(document.querySelector(selector));
        return [style.fontFamily.split(',')[0].replaceAll('"', ''), style.fontSize, style.fontWeight];
      })
  );
  const compact = (await page.locator('.wv-root').getAttribute('data-size')) === 'compact';
  assert.deepEqual(typography, [
    ['Geist Mono', compact ? '9.5px' : '10px', '500'],
    ['Inter Variable', '13.5px', '575'],
    ['Inter Variable', '13.5px', '520'],
    ['Geist Mono', compact ? '9.5px' : '10px', '520'],
    ['Geist Mono', '11.5px', '550'],
    ['Inter Variable', '11.5px', '400'],
    ['Geist Mono', '11.5px', '500'],
    ['Inter Variable', '12px', '500'],
    ['Geist Mono', compact ? '18px' : '20px', '550'],
  ], `[${label}] Unexpected workflow typography`);

  // 3. Click decision diamond -> Inspector opens
  await page.click('[data-wv-node="policy-gate"]');
  await page.waitForSelector('.wv-inspector');
  const inspectorText = await page.locator('.wv-inspector').textContent();
  assert.ok(inspectorText && inspectorText.includes('Hard policy violation?'), `[${label}] Inspector must display decision title`);
  assert.ok(inspectorText.includes('Zero critical CVEs in image'), `[${label}] Inspector must display rule predicates`);
  await page.click('.wv-inspector-close');

  // 4. Click KPI -> highlights linked nodes on canvas
  await page.click('[data-wv-kpi="policy-pass"]');
  const highlighted = await page.evaluate(() => {
    const el = document.querySelector('[data-wv-node="policy-gate"]');
    return el?.getAttribute('data-highlighted');
  });
  assert.equal(highlighted, 'true', `[${label}] Clicking policy-pass KPI must highlight policy-gate node`);
  await page.click('[data-wv-kpi="policy-pass"]');

  // 5. Click "Show example" -> steps through synthetic trace
  await page.click('[data-wv-example-btn]');
  await page.waitForSelector('.wv-example-bar');
  const barText1 = await page.locator('.wv-example-bar').textContent();
  assert.ok(barText1 && barText1.includes('Step 1/'), `[${label}] Example bar should start at Step 1`);
  await page.click('.wv-example-bar button:has-text("Next")');
  const barText2 = await page.locator('.wv-example-bar').textContent();
  assert.ok(barText2 && barText2.includes('Step 2/'), `[${label}] Example bar should advance to Step 2`);
  await page.click('.wv-example-bar button:has-text("Done")');

  // 6. Wheel zoom smoothly changes scale
  const scaleBefore = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  const vpBox = await page.locator('.wv-viewport').boundingBox();
  await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
  await page.mouse.wheel(0, -180);
  const scaleAfter = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  assert.ok(scaleAfter > scaleBefore, `[${label}] Wheel zoom in should increase scale (${scaleBefore} -> ${scaleAfter})`);

  await checkOverflow('wheel zoom');

  // 7. Streaming Topology (3-column architecture + focal stack + scheduled routines)
  await page.click('[data-example-target="streaming-topology-routines"]');
  await page.waitForSelector('[data-wv-node="core-orchestrator"][data-surface="focal"]');
  await page.waitForSelector('[data-wv-node="core-shadow-rec"][data-standby="true"]');
  await page.waitForSelector('[data-wv-node="cron-archive"] .wv-node-schedule');
  await checkOverflow('streaming-topology-routines');

  await page.click('#theme-toggle');
  assert.equal(await page.locator('.wv-root').getAttribute('data-wv-theme'), 'dark');
  await checkOverflow('topology dark');
  await page.click('#theme-toggle');

  const topoCheck = await page.evaluate(() => ({
    focalCount: document.querySelectorAll('[data-surface="focal"]').length,
    schedCount: document.querySelectorAll('.wv-node-schedule').length,
  }));
  assert.ok(topoCheck.focalCount >= 6, `[${label}] Expected >= 6 focal core cards`);
  assert.ok(topoCheck.schedCount >= 5, `[${label}] Expected >= 5 scheduled routine badges`);

  // 8. Support Inbox Manifold (multi-band swimlane + 1-to-4 vertical fan-out + dashed portal + sidecar)
  await page.click('[data-example-target="support-inbox-manifold"]');
  await page.waitForSelector('[data-wv-node="sup-classify"]');
  await page.waitForSelector('[data-wv-node="sup-inbox-zero"]');
  await page.waitForSelector('[data-wv-node="sup-return-verify"]');
  await checkOverflow('support-inbox-manifold');

  const manifoldCheck = await page.evaluate(() => ({
    watchdogs: document.querySelectorAll('[data-wv-safety-item]').length,
    pills: Array.from(document.querySelectorAll('.wv-edge-pill')).map((el) => el.textContent || ''),
  }));
  assert.equal(manifoldCheck.watchdogs, 4, `[${label}] Expected 4 support watchdog chips`);
  assert.ok(manifoldCheck.pills.includes('DAMAGE / REFUND'), `[${label}] Expected DAMAGE / REFUND manifold label`);
  assert.ok(manifoldCheck.pills.includes('LOST PARCEL'), `[${label}] Expected LOST PARCEL manifold label`);

  // 9. Clinical Triage & Payments Tiers
  await page.click('[data-example-target="clinical-triage-flow"]');
  await page.waitForSelector('[data-wv-node="med-red-flag"]');
  await checkOverflow('clinical-triage-flow');

  await page.click('[data-example-target="payments-architecture-tiers"]');
  await page.waitForSelector('[data-wv-node="double-entry-ledger"]');
  await checkOverflow('payments-architecture-tiers');

  // 10. Legacy Plan v1 (Guarded mode) and data-note-anchor parity
  await page.click('[data-example-target="legacy-plan-v1"]');
  await page.waitForSelector('[data-note-anchor="diagram:plan-validator"]');
  await checkOverflow('legacy-plan-v1');

  // Unbroken text must wrap inside cards, even beside a long schedule.
  await page.evaluate(() => {
    const nodes = ['routine', 'portal'].flatMap((kind) =>
      ['1'.repeat(65), 'W'.repeat(34)].map((label, i) => ({
        kind, id: kind + i, label, summary: label + ' some more text', badges: ['Alert path', 'Active'],
        schedule: kind === 'routine' ? 'Weekdays 12:00 and 15:30 UTC' : undefined,
      }))
    );
    window.__WV_CONTROLLER.setDocument({
      schema_version: 'workflow.v1', title: 'Long labels', id: 'long-labels', root_view: 'path',
      views: { path: { id: 'path', title: 'Path', layout: 'flow', nodes, edges: [] } },
    });
  });
  await checkOverflow('long labels');

  assert.deepEqual(consoleErrors, [], `[${label}] Console errors detected: ${consoleErrors.join('; ')}`);
  assert.deepEqual(pageErrors, [], `[${label}] Page errors detected: ${pageErrors.join('; ')}`);

  await context.close();
  console.log(
    `[chromium ${label}] PASSED (0 console errors, 0 page errors, 0 overflow, Hub center err=${hubCheck.err.toFixed(2)}px, wheel zoom ${scaleBefore.toFixed(2)} -> ${scaleAfter.toFixed(2)})`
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
