#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ZOOM_STOPS } from '../src/core/camera.ts';
import { renderStandaloneHtml } from '../src/dom/export-html.ts';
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
      join(process.env.HOME, '.local/share/mise/installs/playwright/latest/node_modules/playwright/index.mjs'),
      join(process.env.HOME, '.local/share/mise/installs/npm-playwright/latest/node_modules/playwright/index.mjs'),
      join(process.env.HOME, '.local/share/mise/installs/npm-playwright/latest/lib/node_modules/playwright/index.mjs')
    );
    const miseDir = join(process.env.HOME, '.local/share/mise/installs/npm-playwright/latest/node_modules/.mise');
    if (existsSync(miseDir)) {
      const { readdirSync } = await import('node:fs');
      for (const entry of readdirSync(miseDir)) {
        if (entry.startsWith('playwright@')) {
          candidates.push(join(miseDir, entry, 'node_modules/playwright/index.mjs'));
        }
      }
    }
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

async function checkCardStyles(page, label) {
  const styles = await page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    const card = (id) => {
      const selector = `[data-wv-node="${id}"]`;
      const box = style(selector);
      return [box.backgroundColor, box.borderColor, box.borderStyle,
        style(selector + ' .wv-node-label').color, style(selector + ' .wv-node-eyebrow').color];
    };
    const frame = style('.wv-root');
    const diamond = style('.wv-diamond path');
    const wire = style('[data-wv-edge="e-pol-blk"] [marker-end]');
    return {
      frame: [frame.backgroundColor, frame.borderColor, frame.borderRadius],
      trigger: card('git-tag-push'),
      step: card('unit-contracts'),
      handoff: card('cve-scan'),
      exception: card('out-blocked'),
      diamond: [diamond.fill, diamond.stroke, diamond.strokeWidth],
      wire: [wire.stroke, wire.strokeDasharray],
    };
  });
  const white = 'rgb(255, 255, 255)';
  const ink = 'rgb(23, 25, 28)';
  const navy = 'rgb(18, 36, 58)';
  const border = 'rgb(184, 202, 221)';
  const slate = 'rgb(89, 113, 138)';
  assert.deepEqual(styles, {
    frame: ['rgb(248, 251, 254)', 'rgb(204, 217, 230)', '7px'],
    trigger: [navy, navy, 'solid', white, 'rgb(197, 212, 228)'],
    step: [white, border, 'solid', ink, slate],
    handoff: [white, border, 'dashed', 'rgb(23, 86, 147)', slate],
    exception: ['rgb(255, 252, 247)', 'rgb(229, 197, 156)', 'solid', ink, 'rgb(137, 82, 14)'],
    diamond: [white, 'rgb(101, 149, 194)', '1.35px'],
    wire: ['rgb(200, 113, 39)', '5px, 4px'],
  }, `[${label}] Semantic palette`);

  const step = page.locator('[data-wv-node="unit-contracts"]');
  await step.hover();
  assert.deepEqual(await step.evaluate((el) => {
    for (const animation of el.getAnimations()) animation.finish();
    const style = getComputedStyle(el);
    return [style.color, style.borderColor];
  }), ['rgb(0, 95, 201)', 'rgb(8, 116, 220)']);
  const diamond = page.locator('[data-wv-node="policy-gate"]');
  await diamond.hover();
  assert.deepEqual(await diamond.locator('path').evaluate((path) => {
    for (const animation of path.getAnimations()) animation.finish();
    const style = getComputedStyle(path);
    return [style.fill, style.stroke];
  }), ['rgb(242, 249, 255)', 'rgb(45, 134, 223)']);
}

async function checkMotion(page, label) {
  const result = await page.evaluate(() => {
    const svg = document.querySelector('.wv-svg-layer');
    const canvas = getComputedStyle(document.querySelector('.wv-root')).backgroundColor;
    const edges = [...svg.querySelectorAll('[data-wv-edge]')];
    const ballFor = (id) => svg.querySelector(`[data-wv-ball="${id}"]`);
    const routes = edges.map((edge) => {
      const id = edge.dataset.wvEdge;
      const path = edge.querySelector('path');
      const ball = ballFor(id);
      const motion = ball.querySelector('animateMotion');
      const ref = motion.querySelector('mpath').getAttribute('href');
      const halo = svg.querySelector(`use[href="${ref}"]`);
      const style = getComputedStyle(ball);
      if (document.querySelector(ref) !== path || edge.querySelectorAll('[d]').length !== 1 ||
          motion.hasAttribute('path') || motion.getAttribute('repeatCount') !== 'indefinite' ||
          motion.getAttribute('dur') !== '4s' || ball.getAttribute('r') !== '3' ||
          style.fill !== getComputedStyle(path).stroke || style.stroke !== canvas || style.strokeWidth !== '1.6px' ||
          getComputedStyle(halo).stroke !== canvas || getComputedStyle(halo).strokeWidth !== '6px') {
        throw new Error(`Invalid wire marker or halo: ${id}`);
      }
      return { id, path, ball, begin: parseFloat(motion.getAttribute('begin')) };
    });
    for (const bus of ['bus-sup-manifold', 'bus-sup-collector']) {
      const phases = routes.filter(({ id }) => id.startsWith(bus)).map(({ begin }) => begin);
      if (new Set(phases).size !== 4) throw new Error(`Missing stagger on ${bus}`);
    }

    // Sample the actual animated transform, including the rounded bends.
    svg.pauseAnimations();
    let maxError = 0;
    for (const t of [0, 0.9, 2.1, 3.6]) {
      svg.setCurrentTime(t);
      for (const { path, ball, begin } of routes) {
        const fraction = ((t - begin) % 4) / 4;
        const expected = path.getPointAtLength(path.getTotalLength() * fraction);
        const actual = ball.getCTM();
        maxError = Math.max(maxError, Math.hypot(actual.e - expected.x, actual.f - expected.y));
      }
    }

    const blocked = routes[0].id;
    const before = routes.slice(1).map(({ ball }) => ball.getCTM());
    window.__WV_CONTROLLER.setLive({ at: '2026-12-16T00:00:00Z', edges: { [blocked]: { blocked: true } } });
    const continuous = routes.slice(1).every(({ id }, i) => {
      const m = ballFor(id).getCTM();
      return Math.hypot(m.e - before[i].e, m.f - before[i].f) < 1;
    });
    svg.unpauseAnimations();
    const stage = getComputedStyle(document.querySelector('.wv-stage'));
    return {
      entrance: [stage.animationName, stage.animationDuration], maxError, continuous,
      blockedBall: !!ballFor(blocked), liveBalls: svg.querySelectorAll('.wv-wire-ball').length,
      edges: edges.length,
    };
  });
  assert.deepEqual(result.entrance, ['wv-arrive', '0.24s'], `[${label}] View navigation motion`);
  assert.ok(result.maxError < 1, `[${label}] Marker drifted ${result.maxError}px off its path`);
  assert.equal(result.blockedBall, false);
  assert.ok(result.continuous, `[${label}] Moving markers jumped on live update`);
  assert.equal(result.liveBalls, result.edges - 1);
  for (const media of [{ reducedMotion: 'reduce' }, { media: 'print', reducedMotion: 'no-preference' }]) {
    await page.emulateMedia(media);
    const reduced = await page.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      return [style('.wv-stage').animationName, style('.wv-wire-ball').display, style('.wv-node').transitionDuration];
    });
    assert.deepEqual(reduced, ['none', 'none', '0s'], `[${label}] Reduced motion or print`);
  }
  await page.emulateMedia({ media: 'screen', reducedMotion: 'no-preference' });
}

async function checkZoneSurfaces(page, doc) {
  // Keep two views on the page to catch cross-view SVG paint server collisions.
  const [original, dark, light, restored] = await page.evaluate((doc) => {
    const read = (root) => {
      const gradients = root.querySelectorAll('defs linearGradient');
      if (gradients.length !== 1) throw new Error('Expected one shared zone reflection');
      const [gradient] = gradients;
      const stops = [...gradient.children].map((stop) => getComputedStyle(stop));
      const zones = [...root.querySelectorAll('[data-wv-zone]')].map((group) => {
        const panel = getComputedStyle(group.querySelector('rect'));
        const sheen = group.querySelector('.wv-zone-sheen');
        const rim = getComputedStyle(group.querySelector('.wv-zone-rim'));
        if (sheen.getAttribute('fill') !== `url(#${gradient.id})` || rim.strokeWidth !== '1px') {
          throw new Error(`Missing local reflection or rim on ${group.dataset.wvZone}`);
        }
        return {
          id: group.dataset.wvZone, fill: panel.fill, stroke: panel.stroke, dash: panel.strokeDasharray,
          rim: rim.stroke, ink: getComputedStyle(group.querySelector('.wv-zone-header')).fill,
        };
      });
      return { id: gradient.id, shine: stops[0].stopColor, opacity: stops.map((s) => Number(s.stopOpacity)), zones };
    };
    const host = document.body.appendChild(document.createElement('div'));
    const viewer = window.WorkflowViewer.mountWorkflowViewer(host, { document: doc, theme: 'dark' });
    const original = read(document.querySelector('#wv-app'));
    const dark = read(host);
    viewer.setTheme('light');
    const light = read(host);
    viewer.setTheme('dark');
    const restored = read(host);
    viewer.destroy();
    host.remove();
    return [original, dark, light, restored];
  }, doc);

  assert.notEqual(original.id, light.id);
  assert.deepEqual(original.zones, light.zones);
  assert.deepEqual(dark, restored);
  assert.equal(light.shine, 'rgb(255, 255, 255)');
  assert.notEqual(light.shine, dark.shine);
  assert.ok(Math.max(...light.opacity) < 1 && Math.max(...light.opacity) > Math.min(...light.opacity));
  assert.equal(light.zones.length, 4);
  for (const [i, zone] of light.zones.entries()) {
    assert.match(zone.fill, /^rgba\(255, 255, 255, 0\.\d+\)$/);
    assert.equal(zone.rim, 'rgb(255, 255, 255)');
    assert.equal(zone.dash, zone.id === 'z-carrier-pool' ? '5px, 4px' : 'none');
    assert.match(dark.zones[i].fill, /^rgba\(.*?, 0\.\d+\)$/);
    assert.equal(dark.zones[i].dash, zone.dash);
    for (const key of ['fill', 'stroke', 'rim', 'ink']) {
      assert.notEqual(zone[key], dark.zones[i][key], `${zone.id} ${key} must adapt to the theme`);
    }
  }
}

async function checkStandalone(browser) {
  const doc = JSON.parse(readFileSync(join(pkgRoot, 'examples/04-support-inbox-manifold.json'), 'utf8'));
  const html = renderStandaloneHtml(doc, {
    embedScript: readFileSync(join(pkgRoot, 'dist/embed.iife.js'), 'utf8'),
    cssText: readFileSync(join(pkgRoot, 'styles/tokens.css'), 'utf8'),
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.setContent(html);
  assert.deepEqual(errors, [], 'The bundled script must survive embedding in HTML');
  const moved = await page.evaluate(() => {
    const svg = document.querySelector('.wv-svg-layer');
    const ball = svg.querySelector('.wv-wire-ball');
    svg.pauseAnimations();
    svg.setCurrentTime(0);
    const start = ball.getCTM();
    svg.setCurrentTime(1);
    const next = ball.getCTM();
    return Math.hypot(next.e - start.e, next.f - start.f);
  });
  assert.ok(moved > 0, 'Exported wire ball should move');
  await checkZoneSurfaces(page, doc);
  await page.close();
}

async function checkZoneHues(page, label) {
  // Read the final border colors immediately after toggling the theme.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const palettes = await page.evaluate(() => {
    const viewer = window.__WV_CONTROLLER;
    const hues = ['sapphire', 'indigo', 'emerald', 'burgundy', 'amber', 'slate', 'obsidian'];
    const palettes = { light: {}, dark: {} };
    // Keep each topology within the schema's eight-zone limit.
    for (const ids of [['default', ...hues], ['standard']]) {
      const zones = ids.map((id) => ({
        id, kind: 'stage', label: id, note: 'Note',
        surface: id === 'standard' ? 'default' : 'focal',
        hue: id === 'default' ? undefined : id === 'standard' ? 'indigo' : id,
      }));
      const nodes = zones.flatMap(({ id }) => [
        { id: id + '-active', kind: 'unit', zone_id: id, label: 'Active', summary: 'Summary' },
        { id: id + '-idle', kind: 'unit', zone_id: id, label: 'Idle', standby: true },
      ]);
      const edges = ids.map((id) => ({ id: 'edge-' + id, from: id + '-active', to: id + '-idle' }));
      viewer.setDocument({
        schema_version: 'workflow.v1', title: 'Zone colors', id: 'colors', root_view: 'view',
        views: { view: { id: 'view', title: 'Zones', layout: 'topology', zones, nodes, edges } },
      });
      for (const theme of ['light', 'dark']) {
        viewer.setTheme(theme);
        for (const { id, hue, surface } of zones) {
          const group = document.querySelector(`[data-wv-zone="${id}"]`);
          if (group.querySelector('.wv-zone-sheen, .wv-zone-rim')) throw new Error(`Unexpected reflection on ${id}`);
          const card = document.querySelector(`[data-wv-node="${id}-active"]`);
          const idle = document.querySelector(`[data-wv-node="${id}-idle"]`);
          for (const el of [group, ...group.children, card, idle]) {
            if (el.dataset.hue !== (hue ?? 'sapphire') || el.dataset.surface !== (surface === 'focal' ? 'focal' : undefined)) {
              throw new Error(`Unexpected palette on ${id} ${el.tagName}`);
            }
          }
          const edge = document.querySelector(`[data-wv-edge="edge-${id}"]`);
          const wire = edge.querySelector('[marker-end]');
          const arrow = document.querySelector(wire.getAttribute('marker-end').slice(4, -1) + ' path');
          const stroke = getComputedStyle(wire).stroke;
          if (stroke !== getComputedStyle(arrow).fill || stroke !== getComputedStyle(document.querySelector(`[data-wv-ball="edge-${id}"]`)).fill ||
              (id !== 'obsidian' && stroke !== getComputedStyle(group.querySelector('rect')).stroke)) {
            throw new Error(`Inconsistent ${id} wire in ${theme} theme`);
          }
          palettes[theme][id] = {
            panel: getComputedStyle(group.querySelector('rect')).fill,
            header: getComputedStyle(group.querySelector('.wv-zone-header')).fill,
            card: getComputedStyle(card).backgroundColor,
            title: getComputedStyle(card.querySelector('.wv-node-label')).color,
            border: getComputedStyle(card).borderColor,
            standby: getComputedStyle(idle).borderColor,
            dashed: getComputedStyle(idle).borderStyle,
          };
        }
      }
    }
    return [palettes.light, palettes.dark];
  });
  const [light, dark] = palettes;
  for (const colors of palettes) {
    assert.deepEqual(colors.default, colors.sapphire, `[${label}] Default focal palette`);
    assert.deepEqual(colors.standard, colors.indigo, `[${label}] Explicit non-focal palette`);
    assert.equal(new Set(Object.values(colors).map((c) => c.panel)).size, 7);
    for (const c of Object.values(colors)) {
      assert.notEqual(c.panel, c.header);
      assert.notEqual(c.panel, c.card);
      assert.notEqual(c.card, c.border);
      assert.equal(c.dashed, 'dashed');
    }
  }
  for (const [id, c] of Object.entries(light)) {
    if (id === 'obsidian') continue;
    assert.equal(c.card, 'rgb(255, 255, 255)');
    assert.equal(c.title, 'rgb(23, 25, 28)');
    for (const key of ['panel', 'card', 'title', 'border', 'header', 'standby']) {
      assert.notEqual(c[key], dark[id][key], `[${label}] ${id} ${key} must change with the theme`);
    }
  }
  assert.deepEqual(light.obsidian, dark.obsidian);
  const { panel, card, border, standby } = light.obsidian;
  assert.deepEqual([panel, card, border, standby], [
    'rgb(20, 23, 29)', 'rgb(32, 37, 46)', 'rgb(60, 69, 84)', 'rgb(79, 91, 110)',
  ]);
}

async function checkLiveSignals(page, label) {
  const doc = JSON.parse(readFileSync(join(pkgRoot, 'examples/08-observatory-map.json'), 'utf8'));
  const signals = [
    { id: 'forecast', from: 'atmosphere', to: 'dispatch', label: 'Forecast' },
    { id: 'pulse', from: 'radio-array', to: 'dispatch', label: 'Pulse' },
    { id: 'backlog', from: 'archive', to: 'dispatch', label: 'Backlog' },
    { id: 'schedule', from: 'dispatch', to: 'field-stations', label: 'Schedule' },
    { id: 'alert', from: 'dispatch', to: 'night-desk', label: 'Alert' },
    { id: 'target', from: 'star-catalog', to: 'optics', label: 'Target', bidirectional: true },
  ];
  const update = live => page.evaluate(data => {
    window.__WV_CONTROLLER.setLive({ at: '2026-12-29T00:00:00Z', ...data });
  }, live);
  const geometry = () => page.evaluate(() => {
    const { camera, report } = window.__WV_CONTROLLER.getState();
    if (report.wiresThroughNodes || report.overlappingSegments || report.microJogs) throw Error('Invalid hub route');
    if (document.documentElement.scrollWidth > innerWidth) throw Error('Hub overflows page');
    const nodes = [...document.querySelectorAll('[data-wv-node]')].map(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [el.dataset.wvNode, x, y, width, height];
    });
    return { camera, nodes };
  });
  await page.mouse.move(1, 1);
  await page.evaluate(doc => window.__WV_CONTROLLER.setDocument(doc), doc);
  const before = await geometry();
  assert.equal(before.nodes.length, 12);
  assert.equal(await page.locator('[data-signal]').count(), 0);
  await update({ signals });
  assert.deepEqual(await geometry(), before, 'Signal update moved a node or the camera');
  for (const part of ['edge', 'ball', 'pill']) {
    const ids = await page.locator('[data-wv-' + part + '][data-signal="true"]')
      .evaluateAll((items, part) => items.map(item => item.getAttribute('data-wv-' + part)), part);
    assert.deepEqual(ids.sort(), signals.map(s => s.id).sort());
  }
  const palette = () => page.evaluate(() => {
    const strokes = [];
    let foreground = false;
    for (const edge of document.querySelectorAll('[data-wv-edge]')) {
      if (!edge.dataset.signal) {
        if (foreground) throw Error('Base spoke painted over a live signal');
        continue;
      }
      foreground = true;
      const id = edge.dataset.wvEdge;
      const wire = edge.querySelector('[marker-end]');
      const arrow = document.querySelector(wire.getAttribute('marker-end').slice(4, -1) + ' path');
      const ball = document.querySelector('[data-wv-ball="' + id + '"]');
      const pill = document.querySelector('[data-wv-pill="' + id + '"]');
      const stroke = getComputedStyle(wire).stroke;
      if (stroke === 'none' || stroke !== getComputedStyle(arrow).fill || stroke !== getComputedStyle(ball).fill ||
          !ball.querySelector('animateMotion mpath') || getComputedStyle(ball).display === 'none' ||
          [wire, edge, ball, pill].some(el => getComputedStyle(el).opacity !== '1')) {
        throw Error('Inactive signal ' + id);
      }
      strokes.push(stroke);
    }
    return strokes;
  });
  const light = await palette();
  assert.equal(await page.locator('[data-wv-edge="target"] [marker-start]').count(), 1);
  await page.evaluate(() => window.__WV_CONTROLLER.setTheme('dark'));
  assert.notDeepEqual(await palette(), light);
  await page.evaluate(() => window.__WV_CONTROLLER.setTheme('light'));
  await update({ signals, edges: { alert: { blocked: true } } });
  assert.equal(await page.locator('[data-wv-ball="alert"]').count(), 0);
  await update({ signals: [] });
  assert.equal(await page.locator('[data-signal]').count(), 0);
  assert.deepEqual(await geometry(), before, 'Clearing signals moved a node or the camera');

  doc.views[doc.root_view].edges.push({
    id: 'watch', from: 'atmosphere', to: 'night-desk', kind: 'relation', visibility: 'active', label: 'Watch', tone: 'negative',
  });
  await page.evaluate(doc => {
    const viewer = window.__WV_CONTROLLER;
    viewer.setDocument(doc);
    viewer.fit(); // Bring the top and bottom rows into reach on compact screens.
  }, doc);
  const watch = page.locator('[data-wv-edge="watch"], [data-wv-pill="watch"]');
  const opacity = () => watch.evaluateAll(items => items.map(el => Number(getComputedStyle(el).opacity)));
  const ball = page.locator('[data-wv-ball="watch"]');
  assert.equal(await page.locator('[data-latent="true"]').count(), 3);
  assert.equal(await page.locator('[data-wv-node="night-desk"][data-fallback]').count(), 0,
    'A hidden route marked its destination as an exception');
  assert.deepEqual(await opacity(), [0, 0]);
  assert.ok(await ball.isHidden());

  await update({ signals });
  await page.locator('[data-wv-node="optics"]').hover();
  await page.locator('[data-wv-pill="target"].wv-neighbor').waitFor();
  assert.deepEqual(await opacity(), [0, 0], 'Unrelated preview exposed a latent link');
  assert.ok(await page.locator('[data-wv-pill="forecast"]').evaluate(el => getComputedStyle(el).opacity < 0.5));
  await page.keyboard.press('Escape'); // The Optics popup covers the top row on phones.
  await page.locator('[data-wv-node="atmosphere"]').hover();
  await page.locator('[data-wv-pill="watch"].wv-neighbor').waitFor();
  assert.deepEqual(await opacity(), [0.72, 0.72]);
  assert.ok(await ball.isHidden(), 'Hover should reveal the route without suggesting live traffic');
  await page.locator('[data-wv-node="atmosphere"]').click();
  await page.mouse.move(1, 1);
  await update({ signals: [] });
  assert.deepEqual(await opacity(), [0.72, 0.72], 'Pin must survive a live update');
  await page.keyboard.press('Escape');
  assert.deepEqual(await opacity(), [0, 0]);
  await page.evaluate(() => window.__WV_CONTROLLER.highlight(['atmosphere', 'night-desk']));
  assert.deepEqual(await opacity(), [1, 1]);
  assert.ok(await ball.isVisible());
  await page.evaluate(() => window.__WV_CONTROLLER.highlight([]));
  assert.deepEqual(await opacity(), [0, 0]);
  await update({ signals, edges: { watch: { active: true } } });
  assert.deepEqual(await opacity(), [1, 1]);
  assert.equal(await page.locator('[data-latent]').count(), 0);
  assert.ok(await ball.isVisible());
  assert.equal(await ball.locator('animateMotion mpath').count(), 1);
  for (const media of [{ reducedMotion: 'reduce' }, { media: 'print', reducedMotion: 'no-preference' }]) {
    await page.emulateMedia(media);
    assert.ok(await ball.isHidden());
    assert.equal(await page.locator('.wv-wire-ball[data-signal]:visible').count(), 0);
    // Straight SVG lines have zero width or height even when their strokes are visible.
    assert.equal(await page.locator('[data-wv-edge][data-signal]').evaluateAll(edges =>
      edges.filter(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).opacity === '1').length
    ), signals.length);
  }
  await page.emulateMedia({ media: 'screen', reducedMotion: 'no-preference' });
  await update({});
  assert.deepEqual(await opacity(), [0, 0]);
  console.log(`[chromium ${label}] PASSED (six live signals, stable geometry, clearing, hover, pin, activation)`);
}

async function checkIllustrations(page, viewport, checkOverflow) {
  const button = id => page.locator(`[data-wv-node="${id}"]`);
  const tip = page.locator('.wv-preview');
  async function open(name) {
    await page.click(`[data-example-target="${name}"]`);
    await checkOverflow(name);
  }
  async function checkPorts() {
    const errors = await page.evaluate(async () => {
      await Promise.all([...document.querySelectorAll('.wv-art img')].map(img => img.decode()));
      const { scene } = window.__WV_CONTROLLER.getState();
      const errors = [];
      for (const edge of scene.edges) {
        const path = document.querySelector(`[data-wv-edge="${edge.id}"] path`);
        for (const [id, distance] of [[edge.from, 0], [edge.to, path.getTotalLength()]]) {
          const node = document.querySelector(`[data-wv-node="${id}"]`);
          const img = node.querySelector('.wv-art');
          if (!img) continue;
          const { x, y } = path.getPointAtLength(distance).matrixTransform(path.getScreenCTM());
          const a = img.getBoundingClientRect();
          const head = node.querySelector('.wv-node-head').getBoundingClientRect();
          const radius = a.width / 2;
          const gap = Math.abs(Math.hypot(x - a.left - radius, y - a.top - radius) - radius);
          const atCaption = Math.abs(y - head.bottom) < 1 && x >= head.left && x <= head.right;
          if (gap > 1 && !atCaption) errors.push({ id, gap });
        }
      }
      return errors;
    });
    assert.deepEqual(errors, [], 'Every visible lead must touch its image or caption');
  }

  await open('observatory-map');
  assert.equal(await page.locator('.wv-art img').count(), 12);
  await checkPorts();
  await button('meridian').hover();
  await tip.waitFor({ timeout: 2000 });
  assert.match(await tip.innerText(), /Coordinates every observation/);
  await page.keyboard.press('Escape');
  assert.ok(await tip.isHidden());
  await button('dispatch').click();
  await checkOverflow('observation-window');
  await checkPorts();
  const grid = () => page.locator('.wv-viewport').evaluate(el => {
    const style = getComputedStyle(el);
    return [style.backgroundSize, style.backgroundPosition];
  });
  const before = await grid();
  assert.match(before[0], /^16px 16px/);
  await page.evaluate(() => window.__WV_CONTROLLER.zoomBy(1.25));
  assert.deepEqual(await grid(), before);
  await checkPorts();

  // Cross the compact breakpoint in place. Wait for the observer and camera.
  const scale = () => page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  const zoomed = await scale();
  await page.setViewportSize({ width: viewport.width > 640 ? 390 : 1440, height: viewport.height });
  await page.waitForSelector(`.wv-root[data-size="${viewport.width > 640 ? 'compact' : 'regular'}"]`);
  assert.equal(await scale(), zoomed);
  await checkPorts();
  await page.setViewportSize(viewport);
  await page.waitForSelector(`.wv-root[data-size="${viewport.width > 640 ? 'regular' : 'compact'}"]`);
  assert.equal(await scale(), zoomed);
  await checkOverflow('restored workflow', { opening: false });
  await checkPorts();

  await button('dawn').hover();
  await tip.waitFor({ timeout: 2000 });
  assert.match(await tip.innerText(), /Morning Observation Window/);
  const body = tip.locator('.wv-preview-body');
  await body.hover();
  await page.waitForTimeout(220);
  assert.ok(await body.isVisible(), 'Preview must survive travel from clock to text');
  await body.dblclick();
  assert.ok(await page.evaluate(() => getSelection().toString().length > 0), 'Selectable preview prose');
  await button('dawn').click();
  await page.mouse.move(1, 1);
  await page.waitForTimeout(220);
  assert.equal(await button('dawn').getAttribute('aria-pressed'), 'true');
  assert.ok(await tip.isVisible());
  await page.evaluate(() => window.__WV_CONTROLLER.setLive({ nodes: {} }));
  assert.ok(await tip.isVisible(), 'Live updates must retain the pinned schedule');
  await button('dawn').click();
  assert.ok(await tip.isHidden());
  await button('dawn').click();
  await page.keyboard.press('Escape');
  assert.ok(await tip.isHidden());

  await button('morning').hover();
  await tip.waitFor({ timeout: 2000 });
  assert.equal(await tip.innerText(), 'The timer starts a fresh check of local weather conditions.');
  await button('station').hover();
  await tip.locator('button').waitFor({ timeout: 2000 });
  assert.ok(['flex-start', 'flow-start'].includes(await tip.locator('button').evaluate(el => getComputedStyle(el).alignItems)));
  await tip.locator('button').click();
  assert.equal(await page.evaluate(() => window.__WV_CONTROLLER.getState().docId), 'observatory-map');
  await open('observatory-architecture');
  assert.equal(await page.locator('.wv-node-eyebrow').count(), 18);
  assert.equal(await page.locator('.wv-node .wv-caption').count(), 0);
  const desk = button('operations-desk');
  await desk.hover();
  await tip.waitFor({ timeout: 2000 });
  assert.match(await tip.textContent(), /Approve the night plan/);
  assert.doesNotMatch(await desk.textContent(), /Approve the night plan/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-border="dotted"]').count(), 2);

  await page.mouse.move(1, 1);
  // Host destination and inline visual slots also work without a catalog entry.
  await page.evaluate(() => {
    const ctrl = window.__WV_CONTROLLER;
    const { view } = ctrl.getState().scene;
    ctrl.destroy();
    const first = view.nodes[0];
    Object.assign(first, { presentation: 'link', caption: 'Open Schedule', visual_key: 'host',
      drill_to: { target: 'external/calendar' } });
    const desk = view.nodes[1];
    desk.inline_fallback = { label: 'Backup', summary: 'Use the alternate desk' };
    desk.detail = {
      summary: desk.summary, rules: [{ label: 'Operator present' }],
      source: [{ path: 'local/source', symbol: 'review' }],
      links: [{ label: 'Notes', ref: 'local/notes' }],
    };
    view.panel = { slot: 'custom', entity_ref: 'local', kpis: [] };
    window.selections = [];
    window.__WV_CONTROLLER = window.WorkflowViewer.mountWorkflowViewer(document.querySelector('#viewer-mount'), {
      document: { schema_version: 'workflow.v1', id: 'local', root_view: view.id, title: 'Local', views: { [view.id]: view } },
      slots: {
        renderNodeVisual(node, el) { el.textContent = '✧'; },
        renderDetailExtras(node, el) { if (node.id === desk.id) el.textContent = 'Extra detail'; },
        renderPanel() {
          return { update(next) { window.panelSelection = next.selectedNodeId; }, destroy() {} };
        },
      },
      onSelect(event) { window.selections.push(event.nodeId); },
      onOpenRef(event) { window.opened = event; },
    });
  });
  const host = button('observer-console');
  assert.equal(await host.locator('.wv-art').textContent(), '✧');
  await host.click();
  assert.deepEqual(await page.evaluate(() => window.opened), { nodeId: 'observer-console', ref: 'external/calendar' });
  await page.evaluate(() => window.__WV_CONTROLLER.select('operations-desk'));
  assert.equal(await tip.locator('.wv-preview-body').count(), 1, 'Duplicate summary prose');
  assert.equal(await page.evaluate(() => window.panelSelection), 'operations-desk');
  assert.match(await tip.textContent(), /Extra detail/);
  assert.match(await tip.textContent(), /Use the alternate desk/);
  assert.match(await tip.textContent(), /Operator present/);
  assert.ok(await page.locator('.wv-inspector').isHidden());
  for (const ref of ['local/source', 'local/notes']) {
    await tip.getByRole('button', { name: ref === 'local/source' ? /review/ : 'Notes' }).click();
    assert.deepEqual(await page.evaluate(() => window.opened), { nodeId: 'operations-desk', ref });
  }
  await page.evaluate(() => window.__WV_CONTROLLER.setLive({ nodes: { 'operations-desk': { badge: 'Online' } } }));
  assert.match(await tip.textContent(), /Online/);
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => window.selections), ['operations-desk', null]);
  assert.equal(await page.evaluate(() => window.panelSelection), null);
  assert.ok(await tip.isHidden());
}

async function checkToolbarlessNavigation(page) {
  await page.mouse.move(1, 1);
  const topGap = await page.evaluate(() => {
    window.__WV_CONTROLLER.destroy();
    const nodes = [
      { id: 'start', kind: 'trigger', label: 'Start Review' },
      { id: 'external', kind: 'step', tone: 'external', label: 'External Review' },
      { id: 'portal', kind: 'portal', label: 'Review Portal', summary: 'Sent for review.' },
      { id: 'linked', kind: 'portal', label: 'Review Results', drill_to: { target: 'results' } },
    ];
    const edges = nodes.slice(1).map(({ id }, i) => ({ id: 'to-' + id, from: nodes[i].id, to: id }));
    window.cameraEvents = [];
    window.__WV_CONTROLLER = window.WorkflowViewer.mountWorkflowViewer(document.querySelector('#viewer-mount'), {
      document: {
        schema_version: 'workflow.v1', id: 'review', title: 'Review', root_view: 'start',
        views: {
          start: { id: 'start', title: 'Start Review', layout: 'flow', nodes, edges },
          results: { id: 'results', title: 'Review Results', layout: 'flow', nodes: [nodes[0]], edges: [] },
        },
      },
      showToolbar: false,
      onCameraChange: camera => window.cameraEvents.push(camera),
    });
    const root = document.querySelector('.wv-root');
    const viewport = root.querySelector('.wv-viewport');
    return viewport.getBoundingClientRect().top - root.getBoundingClientRect().top - root.clientTop;
  });
  assert.equal(topGap, 0, 'A hidden toolbar must leave no gap inside the frame');
  assert.equal(await page.locator('.wv-toolbar:visible, [data-wv-zoom-readout]').count(), 0);

  const readCamera = async () => {
    const { reported, camera } = await page.evaluate(() => ({
      reported: window.cameraEvents.at(-1), camera: window.__WV_CONTROLLER.getState().camera,
    }));
    assert.deepEqual(reported, camera, 'Host camera must match the visible transform');
    return camera.scale;
  };
  const initial = await readCamera();
  assert.equal(initial, 1, 'Toolbarless viewers must also start at 100%');
  const viewport = page.locator('.wv-viewport');
  await viewport.hover({ position: { x: 8, y: 8 } });
  await page.mouse.wheel(0, -160);
  await page.waitForFunction(scale => window.cameraEvents.at(-1).scale > scale, initial);
  const wheel = await readCamera();
  await page.evaluate(() => window.__WV_CONTROLLER.zoomBy(1.2));
  assert.ok((await readCamera()) > wheel, 'zoomBy must update the host without a toolbar');
  const fitted = await page.evaluate(() => {
    const { scene } = window.__WV_CONTROLLER.getState();
    const box = document.querySelector('.wv-viewport').getBoundingClientRect();
    window.__WV_CONTROLLER.fit();
    return window.WorkflowViewer.computeCameraFit(scene, box, scene.sizeClass).scale;
  });
  assert.equal(await readCamera(), fitted);

  for (const id of ['external', 'portal']) {
    const card = page.locator(`[data-wv-node="${id}"]`);
    assert.equal(await card.locator('.wv-node-arrow').count(), 0);
    assert.equal(await card.locator('.wv-node-eyebrow').textContent(), 'HANDOFF');
    const offset = await card.evaluate(el => {
      const title = el.querySelector('.wv-node-label').getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return (title.left + title.right - box.left - box.right) / 2;
    });
    assert.ok(Math.abs(offset) < 0.5, 'Unlinked handoff title should be centered');
    await card.click();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('.wv-preview').isVisible());
    assert.equal(await page.locator('.wv-preview-link').count(), 0);
    await page.keyboard.press('Escape');
  }
  const linked = page.locator('[data-wv-node="linked"]');
  assert.equal(await linked.locator('.wv-node-arrow').textContent(), '↗');
  await linked.locator('.wv-node-label').click();
  assert.equal(await page.evaluate(() => window.__WV_CONTROLLER.getState().viewId), 'results');
}

async function assertZoom(page, scale) {
  const actual = await page.evaluate(() => [
    window.__WV_CONTROLLER.getState().camera.scale,
    document.querySelector('[data-wv-zoom-readout]').textContent,
  ]);
  assert.deepEqual(actual, [scale, Math.round(scale * 100) + '%'], 'Camera and zoom readout');
}

async function checkScheduleCollector(page, compact) {
  await page.mouse.move(1, 1);
  const result = await page.evaluate(compact => {
    const host = document.querySelector('#viewer-mount');
    window.__WV_CONTROLLER.destroy();
    host.style.flex = '0 0 500px';
    host.style.width = compact ? '100%' : '1392px';
    const clocks = Array.from({ length: 7 }, (_, i) => ({
      id: 'clock-' + i, kind: 'trigger', presentation: 'schedule',
      label: `Weekdays ${i + 1}:00 PM`, summary: 'Start the hourly observation.',
    }));
    const steps = ['Gather Observations', 'Check Readings', 'Store Results', 'Send Report'].map((label, i) =>
      ({ id: 'step-' + i, kind: 'step', label }));
    const view = {
      id: 'timers', title: 'Observations', layout: 'flow', direction: 'LR', nodes: [...clocks, ...steps],
      edges: [
        ...clocks.map(({ id }, i) => ({ id: 'lead-' + i, from: id, to: steps[0].id })),
        ...steps.slice(1).map(({ id }, i) => ({ id: 'next-' + i, from: steps[i].id, to: id })),
      ],
    };
    const doc = { schema_version: 'workflow.v1', id: view.id, title: view.title, root_view: view.id, views: { timers: view } };
    const mount = () => window.WorkflowViewer.mountWorkflowViewer(host, { document: doc, showToolbar: false });
    let viewer = mount();
    const cards = () => [...host.querySelectorAll('.wv-node')].map(el => el.getBoundingClientRect());
    if (!compact) {
      // Leave room for the content but less than the layout's outer padding.
      const rects = cards();
      host.style.width = Math.ceil(Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left)) + 22) + 'px';
      viewer.destroy();
      viewer = mount();
    }
    window.__WV_CONTROLLER = viewer;
    const { camera, report } = viewer.getState();
    const v = host.querySelector('.wv-viewport').getBoundingClientRect();
    const rects = cards();
    const rail = host.querySelector('.wv-collector');
    const paths = [...rail.querySelectorAll('[data-wv-edge] path')];
    const target = host.querySelector('[data-wv-node="step-0"]').getBoundingClientRect();
    const tip = rail.querySelector('[marker-end]');
    const marker = host.querySelector(tip.getAttribute('marker-end').slice(4, -1) + ' path');
    const portErrors = paths.map(path => {
      const p = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM());
      const x = compact ? target.left + target.width / 2 : target.left;
      const y = compact ? target.top : target.top + target.height / 2;
      return Math.hypot(p.x - x, p.y - y);
    });
    return {
      scale: camera.scale, crossings: report.crossings,
      left: Math.min(...rects.map(r => r.left)) - v.left, right: v.right - Math.max(...rects.map(r => r.right)),
      weights: [...host.querySelectorAll('[data-presentation="schedule"] .wv-node-label')].map(el => getComputedStyle(el).fontWeight),
      arrows: rail.querySelectorAll('[marker-end]').length, opacity: getComputedStyle(rail).opacity,
      tipOnLeg: paths.includes(host.querySelector(tip.getAttribute('href'))),
      legs: paths.length, maxError: Math.max(...portErrors),
      clean: paths.every(path => getComputedStyle(path.parentElement).opacity === '1' &&
        getComputedStyle(path).stroke === getComputedStyle(marker).fill),
      balls: host.querySelectorAll('[data-wv-ball^="lead-"] mpath').length,
    };
  }, compact);
  assert.equal(result.scale, 1);
  assert.equal(result.crossings, 0);
  if (compact) assert.equal(result.left, 12);
  else assert.deepEqual([result.left, result.right], [10, 10], 'Native scale must use both edges without clipping');
  assert.deepEqual(result.weights, Array(7).fill('400'));
  assert.deepEqual([result.legs, result.balls, result.arrows, result.opacity], [7, 7, 1, '0.64']);
  assert.ok(result.clean && result.tipOnLeg && result.maxError < 1, 'The rail needs one centered, color-matched tip');

  const clock = page.locator('[data-wv-node="clock-1"]');
  await clock.hover();
  await page.locator('.wv-preview').waitFor({ timeout: 2000 });
  assert.match(await page.locator('.wv-preview').innerText(), /Start the hourly observation/);
  const clockStyle = () => clock.evaluate(el => {
    const title = getComputedStyle(el.querySelector('.wv-node-label'));
    const head = getComputedStyle(el.querySelector('.wv-node-head'));
    return [title.fontWeight, head.textDecorationLine, title.color];
  });
  const accent = ['400', 'underline', 'rgb(129, 74, 8)'];
  assert.deepEqual(await clockStyle(), accent);
  const highlighted = page.locator('.wv-collector .wv-neighbor');
  assert.equal(await highlighted.count(), 1);
  assert.equal(await highlighted.getAttribute('data-wv-edge'), 'lead-1');
  assert.equal(await page.locator('.wv-collector [marker-end]').evaluate(el => getComputedStyle(el).opacity), '1');
  await page.mouse.move(1, 1);
  await page.locator('[data-wv-node="clock-0"]').focus();
  await page.keyboard.press('Tab');
  assert.equal(await clock.evaluate(el => el.matches(':focus-visible')), true);
  assert.deepEqual(await clockStyle(), accent);
  console.log(`[chromium ${compact ? 'compact' : 'regular'}] PASSED (100% framing, 7 clock leads, one centered arrow, hover)`);
}

async function checkCanvas(page, viewport, embedded = false) {
  const doc = JSON.parse(readFileSync(join(pkgRoot, 'examples/04-support-inbox-manifold.json'), 'utf8'));
  const label = embedded ? '650px guarded embed' : `${viewport.width}x${viewport.height}`;
  const initial = await page.evaluate(({ doc, embedded }) => {
    window.__WV_CONTROLLER.destroy();
    const host = document.querySelector('#viewer-mount');
    host.style.width = embedded ? '650px' : '100%';
    if (embedded) {
      // A host can offer comments as soon as a nonempty selection appears.
      window.commentSelection = '';
      document.addEventListener('selectionchange', () => {
        const text = window.getSelection()?.toString();
        if (text) window.commentSelection = text;
      });
    }
    window.__WV_CONTROLLER = window.WorkflowViewer.mountWorkflowViewer(host, {
      document: doc, interaction: embedded ? 'guarded' : 'full',
    });
    const { scene } = window.__WV_CONTROLLER.getState();
    const box = host.querySelector('.wv-viewport').getBoundingClientRect();
    const stage = getComputedStyle(host.querySelector('.wv-stage'));
    const content = host.querySelectorAll(
      '[data-wv-zone] rect, .wv-node, [data-wv-edge] path, .wv-edge-pill, .wv-guard-box, .wv-world-strip'
    );
    return {
      width: host.clientWidth,
      overflow: scene.bounds.width > box.width && scene.bounds.height > box.height,
      left: Math.min(...Array.from(content, el => el.getBoundingClientRect().left)) - box.left,
      motion: [stage.opacity, stage.animationName],
      selection: ['.wv-viewport', '.wv-node', '.wv-zone-header', '.wv-preview', '.wv-inspector']
        .map(selector => getComputedStyle(host.querySelector(selector)).userSelect),
    };
  }, { doc, embedded });
  if (embedded) assert.equal(initial.width, 650);
  assert.ok(initial.overflow, `[${label}] Fixture must overflow on both axes`);
  assert.equal(initial.left, viewport.width < 640 ? 12 : 16);
  assert.deepEqual(initial.motion, ['1', 'none']);
  assert.deepEqual(initial.selection, ['none', 'none', 'none', 'text', 'text']);
  assert.equal(await page.locator('.wv-guard-badge, .wv-viewport[data-guarded]').count(), 0);
  assert.doesNotMatch(await page.locator('body').textContent(), /Explore canvas|Interactive \(Esc to release\)/);
  await assertZoom(page, 1);

  const camera = () => page.evaluate(() => window.__WV_CONTROLLER.getState().camera);
  const fit = page.getByRole('button', { name: 'Fit to canvas', exact: true });
  const reset = page.locator('[data-wv-zoom-readout]');
  const plus = page.getByRole('button', { name: 'Zoom in', exact: true });
  const minus = page.getByRole('button', { name: 'Zoom out', exact: true });
  assert.equal(await reset.getAttribute('aria-label'), 'Reset zoom to 100%');
  assert.equal(await reset.getAttribute('title'), 'Reset zoom to 100%');
  await fit.click();
  const fitted = (await camera()).scale;
  assert.ok(fitted > 0 && fitted < 1, `[${label}] Fit must shrink the overflowing workflow`);
  await assertZoom(page, fitted);
  for (const stop of ZOOM_STOPS.filter(s => s > fitted && s <= 1)) {
    await plus.click();
    await assertZoom(page, stop);
  }
  await assertZoom(page, 1);
  await plus.click();
  assert.ok((await camera()).scale > 1);
  await minus.click();
  await assertZoom(page, 1);
  await fit.click();
  await reset.click();
  await assertZoom(page, 1);

  const canvas = page.locator('.wv-viewport');
  async function drag(x, y, dx, dy) {
    const before = await camera();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    assert.equal(await canvas.getAttribute('data-dragging'), 'true');
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '');
    await page.mouse.up();
    assert.equal(await canvas.getAttribute('data-dragging'), null);
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '');
    assert.equal(await page.locator('.wv-node[data-selected]').count(), 0);
    const after = await camera();
    assert.equal(after.scale, before.scale);
    assert.ok(Math.abs(after.tx - before.tx - dx) < 1 && Math.abs(after.ty - before.ty - dy) < 1,
      `[${label}] Camera must follow each drag from press to release`);
  }
  const card = page.locator('[data-wv-node="sup-new-ticket"] .wv-node-label');
  await card.hover();
  await page.locator('.wv-preview').waitFor({ timeout: 2000 });
  const title = await card.boundingBox();
  await drag(title.x + title.width / 2, title.y + title.height / 2, -48, -12);
  const header = await page.locator('[data-wv-zone="z-sup-s1"] .wv-zone-header').boundingBox();
  await drag(header.x + header.width / 2, header.y + header.height / 2, 48, 12);
  await plus.click();
  const box = await canvas.boundingBox();
  await drag(box.x + 12, box.y + 12, 72, 32);
  await drag(box.x + 12, box.y + 12, 48, 16);
  await reset.click();
  await assertZoom(page, 1);

  if (embedded) {
    await page.mouse.move(box.x + 10, box.y + 10);
    const last = page.locator('[data-wv-node="sup-return-verify"]');
    const offscreen = await last.boundingBox();
    assert.ok(offscreen.x > box.x + box.width && offscreen.y > box.y + box.height);
    await page.mouse.wheel(0, offscreen.y - box.y);
    await page.mouse.wheel(offscreen.x - box.x - 24, 0);
    await page.waitForFunction(() => {
      const v = document.querySelector('.wv-viewport').getBoundingClientRect();
      const r = document.querySelector('[data-wv-node="sup-return-verify"]').getBoundingClientRect();
      return r.top >= v.top && r.left >= v.left && r.right <= v.right && r.bottom <= v.bottom;
    });
    await assertZoom(page, 1);
    assert.equal(await page.evaluate(() => window.commentSelection), '', 'A drag must never prompt for a comment');
    await page.locator('.ex-title').dblclick();
    await page.waitForFunction(() => window.commentSelection.length > 0);
  }

  // Sample the frames spanning ResizeObserver delivery and the scheduled camera update.
  const widths = embedded ? [620, 680, 650] : [viewport.width - 40, viewport.width + 40, viewport.width];
  for (const width of widths) {
    if (!embedded) await page.setViewportSize({ ...viewport, width });
    await page.evaluate(async ({ embedded, width }) => {
      const host = document.querySelector('#viewer-mount');
      if (embedded) host.style.width = width + 'px';
      for (let i = 0; i < 3; i++) {
        await new Promise(requestAnimationFrame);
        const stage = getComputedStyle(host.querySelector('.wv-stage'));
        const { camera } = window.__WV_CONTROLLER.getState();
        if (camera.scale !== 1 || stage.opacity !== '1' || stage.animationName !== 'none' ||
            new DOMMatrix(stage.transform).a !== 1) {
          throw new Error(`Resize flicker at ${width}px: opacity ${stage.opacity}, scale ${camera.scale}`);
        }
      }
    }, { embedded, width });
    await assertZoom(page, 1);
  }
  console.log(`[chromium ${label}] PASSED (100% opening, fit, zoom stops, reset, direct drags, selection, resize)`);
}

async function runViewportChecks(browser, url, viewport, label) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 640 });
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

  const checkOverflow = async (stage, { opening = true, fit = true } = {}) => {
    if (opening) await assertZoom(page, 1);
    // At native scale, large views deliberately extend past the viewport.
    // Keep checking every card, label and route after explicitly fitting them.
    const metrics = await page.evaluate((checkFit) => {
      const viewport = document.querySelector('.wv-viewport').getBoundingClientRect();
      for (const a of document.querySelector('.wv-stage').getAnimations()) a.finish();
      if (checkFit) window.__WV_CONTROLLER.fit();
      const { report, camera, scene } = window.__WV_CONTROLLER.getState();
      const linked = new Set(scene.nodes.filter(({ node }) => node.drill_to?.target).map(({ id }) => id));
      const clipped = [];
      const unexpectedTitles = [];
      if (checkFit) {
        for (const el of document.querySelectorAll('.wv-node, .wv-guard-box, .wv-edge-pill, .wv-world-strip, .wv-zone-header, .wv-zone-note')) {
          const r = el.getBoundingClientRect();
          if (r.left < viewport.left || r.top < viewport.top || r.right > viewport.right || r.bottom > viewport.bottom) {
            clipped.push([el.textContent, 'outside viewport']);
          }
        }
      }
      const fontSizes = new Set([...document.querySelectorAll('.wv-root *')].map((el) => getComputedStyle(el).fontSize));
      for (const guard of document.querySelectorAll('.wv-guard-box')) {
        if (guard.offsetHeight > parseFloat(guard.style.minHeight) || guard.scrollWidth > guard.clientWidth) {
          clipped.push([guard.textContent, guard.className]);
        }
      }
      for (const card of document.querySelectorAll('[data-wv-node]')) {
        const box = card.getBoundingClientRect();
        const id = card.getAttribute('data-wv-node');
        if (!card.hasAttribute('data-art') && !!card.querySelector('.wv-node-arrow') !== linked.has(id)) {
          unexpectedTitles.push([id, 'Navigation arrow does not match drill target']);
        }
        const kind = card.dataset.kind;
        const title = getComputedStyle(card.querySelector('.wv-node-label'));
        const size = kind === 'hub' ? '16px' : '14px';
        const style = getComputedStyle(card);
        if (style.textAlign !== 'center' || style.alignItems !== 'center' ||
            (!card.hasAttribute('data-art') && card.querySelector('.wv-caption')) ||
            card.querySelector('.wv-badge, .wv-node-summary, .wv-live-badge, .wv-ensemble-row')) {
          unexpectedTitles.push([id, 'Expected a centered card without prose or badges']);
        }
        const eyebrow = card.querySelector('.wv-node-eyebrow');
        if (kind === 'decision' || card.hasAttribute('data-art') ? eyebrow : !eyebrow || getComputedStyle(eyebrow).fontSize !== '10px') {
          unexpectedTitles.push([id, 'Unexpected eyebrow']);
        }
        const weight = card.dataset.presentation === 'schedule' ? '400' : kind === 'hub' ? '600' : kind === 'decision' ? '520' : '575';
        if (title.fontSize !== size || title.fontWeight !== weight) {
          unexpectedTitles.push([id, title.fontSize, title.fontWeight]);
        }
        for (const row of card.querySelectorAll('.wv-node-label, .wv-node-eyebrow, .wv-node-schedule, .wv-node-arrow, .wv-ensemble-row, .wv-caption, .wv-art')) {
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
        unexpectedSizes: [...fontSizes].filter((size) => !['10px', '12px', '14px', '16px', '18px', '20px'].includes(size)),
        unexpectedTitles,
        mixedCaseEdges: [...document.querySelectorAll('.wv-edge-pill')]
          .filter((el) => getComputedStyle(el).textTransform !== (el.hasAttribute('data-branch') ? 'none' : 'uppercase'))
          .map((el) => el.textContent),
      };
    }, fit);
    assert.deepEqual(metrics.clipped, [], `[${label}/${stage}] Clipped content`);
    assert.deepEqual(metrics.unexpectedSizes, [], `[${label}/${stage}] Font sizes outside the locked scale`);
    assert.deepEqual(metrics.unexpectedTitles, [], `[${label}/${stage}] Unexpected card typography`);
    assert.deepEqual(metrics.mixedCaseEdges, [], `[${label}/${stage}] Branch captions preserve case and other edge labels use uppercase`);
    assert.equal(metrics.wires, 0, `[${label}/${stage}] Wire through a card`);
    assert.equal(metrics.overlaps, 0, `[${label}/${stage}] Overlapping wire segments`);
    assert.equal(metrics.jogs, 0, `[${label}/${stage}] Micro-jog wire kinks`);
    assert.equal(metrics.zoom, metrics.expectedZoom, `[${label}/${stage}] Stale zoom readout`);
    assert.ok(
      metrics.scrollW <= metrics.clientW,
      `[${label}/${stage}] Horizontal overflow: scrollWidth=${metrics.scrollW} > clientWidth=${metrics.clientW}`
    );
  };
  const preview = page.locator('.wv-preview');
  const inspector = page.locator('.wv-inspector');
  const assertPinned = async (id, expected) => {
    await preview.waitFor({ timeout: 2000 });
    assert.ok(await inspector.isHidden(), `[${label}] Unexpected node inspector on ${id}`);
    assert.equal(await page.locator('.wv-preview:visible').count(), 1);
    assert.equal(await preview.locator('.wv-badge, .wv-inspector-close, .wv-inspector-actions').count(), 0);
    const text = await preview.textContent();
    assert.doesNotMatch(text, /Trace Paths/);
    for (const value of expected) assert.ok(text.includes(value), `[${label}] Missing ${value} in ${text}`);
    const errors = await preview.evaluate((tip, id) => {
      const el = document.querySelector(`[data-wv-node="${id}"]`);
      const box = el.getBoundingClientRect();
      const r = tip.getBoundingClientRect();
      const v = tip.closest('.wv-viewport').getBoundingClientRect();
      const errors = [];
      if (r.left < v.left - 1 || r.top < v.top - 1 || r.right > v.right + 1 || r.bottom > v.bottom + 1 ||
          tip.scrollWidth > tip.clientWidth + 1) errors.push('outside viewport');
      if (r.bottom > box.top + 1 && r.top < box.bottom - 1) errors.push('covers anchor');
      const content = tip.firstElementChild;
      if (content.scrollWidth > content.clientWidth + 1) errors.push('horizontal overflow');
      if (content.scrollHeight > content.clientHeight + 1 && getComputedStyle(content).overflowY !== 'auto') {
        errors.push('unreachable detail');
      }
      if (!el.hasAttribute('data-selected') || el.getAttribute('aria-pressed') !== 'true' ||
          el.getAttribute('aria-describedby') !== tip.id || !el.classList.contains('wv-neighbor')) errors.push('pin state');
      return errors;
    }, id);
    assert.deepEqual(errors, [], `[${label}] Preview bounds and selection on ${id}`);
  };
  const assertClosed = async () => {
    assert.ok(await preview.isHidden());
    assert.ok(await inspector.isHidden());
    assert.equal(await page.locator('.wv-neighbor, [data-wv-node][data-selected]').count(), 0);
  };
  await assertZoom(page, 1);
  for (const width of [viewport.width > 640 ? 390 : 1440, viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    await page.waitForSelector(`.wv-root[data-size="${width < 640 ? 'compact' : 'regular'}"]`);
    await assertZoom(page, 1);
    const offset = await page.evaluate(() => {
      const v = document.querySelector('.wv-viewport').getBoundingClientRect();
      const h = document.querySelector('[data-wv-node="flight-control-core"]').getBoundingClientRect();
      return Math.hypot((h.left + h.right - v.left - v.right) / 2, (h.top + h.bottom - v.top - v.bottom) / 2);
    });
    assert.ok(offset <= 1, `Hub shifted ${offset}px at the ${width}px breakpoint`);
  }
  await checkOverflow('robotics-fleet-hub');
  const drillable = page.locator('[data-wv-node="sub-navigation"]');
  assert.equal(await drillable.locator('.wv-node-arrow').textContent(), '↗');
  await drillable.locator('.wv-node-eyebrow').click();
  await assertPinned('sub-navigation', ['Conflict-free multi-agent routing', 'Computes deadlock-free trajectories', 'Live', 'Open Path Planner']);
  await page.keyboard.press('Escape');
  await assertClosed();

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

  const aisle = page.locator('[data-wv-node="nav-aisle-locks"]');
  await aisle.hover();
  await preview.waitFor({ timeout: 2000 });
  const hoverText = await preview.textContent();
  if (viewport.width < 640) await aisle.tap();
  else await aisle.click();
  await assertPinned('nav-aisle-locks', ['Aisle Reservation Broker', 'Prevents head-on deadlocks']);
  assert.equal(await preview.textContent(), hoverText);
  await aisle.click();
  await assertClosed();
  await page.evaluate(() => window.__WV_CONTROLLER.select('nav-aisle-locks'));
  await assertPinned('nav-aisle-locks', ['Aisle Reservation Broker']);
  await page.mouse.click(1, 1);
  await assertClosed();

  // 2. Navigate into CI/CD Release Pipeline (Split View + KPIs + Safety Nets + Trace)
  await page.click('[data-example-target="cicd-release-pipeline"]');
  await page.waitForSelector('[data-wv-node="policy-gate"]');
  await page.waitForSelector('[data-wv-kpi="policy-pass"]');
  await checkOverflow('cicd-release-pipeline');
  await checkCardStyles(page, label);
  assert.equal(await page.locator('[data-wv-node="out-blocked"] .wv-node-eyebrow').textContent(), 'EXCEPTION');
  await page.click('[data-wv-node="git-tag-push"]');
  await assertPinned('git-tag-push', ['v2.18.4']);
  await page.keyboard.press('Escape');
  await assertClosed();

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
  assert.equal(await page.locator('.wv-panel-pane').evaluate(el => getComputedStyle(el).userSelect), 'text');
  assert.ok(splitCheck.panelTop >= splitCheck.canvasBottom - 2, `[${label}] Panel must sit below canvas`);
  assert.equal(splitCheck.stopCtrl, true, `[${label}] Pause Production Deploys control must be present`);
  assert.equal(splitCheck.safetyChips, 4, `[${label}] Expected 4 deployment safety net chips`);

  const path = page.locator('[data-wv-node="policy-gate"] .wv-diamond path');
  assert.equal((await path.getAttribute('d')).match(/Q/g)?.length, 4);
  assert.equal(await page.locator('[data-wv-node="git-tag-push"] .wv-node-eyebrow').textContent(), 'TRIGGER');
  assert.equal(await page.locator('[data-wv-node="canary-shadow"] .wv-node-eyebrow').textContent(), 'EXCEPTION');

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
    ['Geist Mono', '10px', '500'],
    ['Inter Variable', '14px', '575'],
    ['Inter Variable', '14px', '520'],
    ['Geist Mono', '10px', '520'],
    ['Geist Mono', '12px', '550'],
    ['Inter Variable', '12px', '400'],
    ['Geist Mono', '12px', '500'],
    ['Inter Variable', '12px', '500'],
    ['Geist Mono', compact ? '18px' : '20px', '550'],
  ], `[${label}] Unexpected workflow typography`);

  // 3. Safety items retain their own details, never alongside a node preview.
  const chip = page.locator('[data-wv-safety-item]').first();
  await chip.click();
  await inspector.waitFor({ timeout: 2000 });
  assert.ok(await preview.isHidden());
  const gate = page.locator('[data-wv-node="policy-gate"]');
  await gate.hover();
  await preview.waitFor({ timeout: 2000 });
  assert.ok(await inspector.isHidden());
  await gate.click();
  await assertPinned('policy-gate', ['Hard Policy Violation?', '4 gates', 'Zero critical CVEs in image']);
  await chip.click();
  assert.ok(await preview.isHidden());
  assert.ok(await inspector.isVisible());
  await page.click('.wv-inspector-close');
  await assertClosed();

  // Trace owns clicks while enabled. Disabling it restores ordinary pinning.
  const trace = page.getByRole('button', { name: 'Trace', exact: true });
  await trace.click();
  await gate.click();
  assert.ok(await preview.isHidden());
  assert.equal(await gate.getAttribute('data-highlighted'), 'true');
  await trace.click();
  await gate.click();
  await assertPinned('policy-gate', ['4 gates']);
  await page.keyboard.press('Escape');
  await assertClosed();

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
  const previous = page.locator('.wv-example-bar').getByRole('button', { name: 'Prev' });
  await previous.click();
  assert.equal(await page.locator('.wv-example-bar').textContent(), barText1);
  assert.ok(await previous.isDisabled());
  await page.click('.wv-example-bar button:has-text("Done")');

  // 6. Wheel zoom smoothly changes scale
  const scaleBefore = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  const vpBox = await page.locator('.wv-viewport').boundingBox();
  await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
  await page.mouse.wheel(0, -180);
  await page.waitForFunction(before => window.__WV_CONTROLLER.getState().camera.scale > before, scaleBefore);
  const scaleAfter = await page.evaluate(() => window.__WV_CONTROLLER.getState().camera.scale);
  assert.ok(scaleAfter > scaleBefore, `[${label}] Wheel zoom in should increase scale (${scaleBefore} -> ${scaleAfter})`);

  await checkOverflow('wheel zoom', { opening: false, fit: false });

  // 7. Streaming Topology (3-column architecture + focal stack + scheduled routines)
  await page.click('[data-example-target="streaming-topology-routines"]');
  await page.waitForSelector('[data-wv-node="core-orchestrator"][data-surface="focal"]');
  await page.waitForSelector('[data-wv-node="core-shadow-rec"][data-standby="true"]');
  await page.waitForSelector('[data-wv-node="cron-archive"] .wv-node-schedule');
  await checkOverflow('streaming-topology-routines');
  const strip = page.locator('[data-wv-strip="strip-edge-proto"]');
  assert.doesNotMatch(await strip.textContent(), /Mutual TLS/);
  await strip.click();
  assert.ok(await inspector.isVisible());
  assert.match(await inspector.textContent(), /Mutual TLS/);
  assert.ok(await preview.isHidden());
  await page.click('.wv-inspector-close');
  assert.equal(await page.locator('[data-wv-node="core-shadow-rec"] .wv-node-eyebrow').textContent(), 'STANDBY');

  await page.click('#theme-toggle');
  assert.equal(await page.locator('.wv-root').getAttribute('data-wv-theme'), 'dark');
  await checkOverflow('topology dark', { opening: false });
  await page.click('#theme-toggle');

  const topoCheck = await page.evaluate(() => ({
    focalCount: document.querySelectorAll('.wv-node[data-surface="focal"][data-hue="sapphire"]').length,
    wires: [...document.querySelectorAll('[data-wv-edge][data-hue="sapphire"] [marker-end]')].map((wire) => {
      const arrow = document.querySelector(wire.getAttribute('marker-end').slice(4, -1) + ' path');
      return getComputedStyle(wire).stroke === getComputedStyle(arrow).fill;
    }),
    labels: document.querySelectorAll('.wv-edge-pill[data-hue="sapphire"]').length,
    schedCount: document.querySelectorAll('.wv-node-schedule').length,
  }));
  assert.deepEqual(topoCheck.wires, [true, true, true], `[${label}] Focal arrows must match the wire color`);
  assert.equal(topoCheck.labels, 3);
  assert.ok(topoCheck.focalCount >= 6, `[${label}] Expected >= 6 focal core cards`);
  assert.ok(topoCheck.schedCount >= 5, `[${label}] Expected >= 5 routine schedules`);

  // 8. Support Inbox Manifold (multi-band swimlane + 1-to-4 vertical fan-out + dashed portal + sidecar)
  await page.click('[data-example-target="support-inbox-manifold"]');
  await page.waitForSelector('[data-wv-node="sup-classify"]');
  await page.waitForSelector('[data-wv-node="sup-inbox-zero"]');
  await page.waitForSelector('[data-wv-node="sup-return-verify"]');
  await checkOverflow('support-inbox-manifold');
  assert.equal(await page.locator('.wv-node .wv-ensemble-row').count(), 0);
  await page.locator('.wv-node[data-kind="ensemble"]').click();
  assert.equal(await preview.locator('.wv-ensemble-row').textContent(), 'Policy Model + Vision Audit');
  await page.keyboard.press('Escape');

  const manifoldCheck = await page.evaluate(() => ({
    watchdogs: document.querySelectorAll('[data-wv-safety-item]').length,
    pills: Array.from(document.querySelectorAll('.wv-edge-pill')).map((el) => el.textContent || ''),
  }));
  assert.equal(manifoldCheck.watchdogs, 4, `[${label}] Expected 4 support watchdog chips`);
  assert.ok(manifoldCheck.pills.includes('DAMAGE / REFUND'), `[${label}] Expected DAMAGE / REFUND manifold label`);
  assert.ok(manifoldCheck.pills.includes('LOST PARCEL'), `[${label}] Expected LOST PARCEL manifold label`);

  await checkMotion(page, label);

  // 9. Clinical Triage & Payments Tiers
  await page.click('[data-example-target="clinical-triage-flow"]');
  await page.waitForSelector('[data-wv-node="med-red-flag"]');
  await checkOverflow('clinical-triage-flow');

  await page.click('[data-example-target="payments-architecture-tiers"]');
  await page.waitForSelector('[data-wv-node="double-entry-ledger"]');
  await checkOverflow('payments-architecture-tiers');

  await checkIllustrations(page, viewport, checkOverflow);

  // 10. Legacy Plan v1 still accepts the guarded option and exposes note anchors.
  await page.click('[data-example-target="legacy-plan-v1"]');
  await page.waitForSelector('[data-note-anchor="diagram:plan-validator"]');
  await checkOverflow('legacy-plan-v1');
  await checkLiveSignals(page, label);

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
  await checkZoneHues(page, label);
  await checkToolbarlessNavigation(page);
  await checkCanvas(page, viewport);
  if (viewport.width === 1440) await checkCanvas(page, viewport, true);
  await checkScheduleCollector(page, viewport.width < 640);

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

    await checkStandalone(browser);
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
