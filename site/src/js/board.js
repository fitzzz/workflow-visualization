// The hero board. Every tile is a square cut from one drawing. The tiles start turned the
// wrong way, then each one rotates until the pieces join up and spell the name.
import { flatten, measure, paintBoard, paintTiles, PALETTE, planBoard } from './board-art.js';

export function createBoard(host, canvas, { still }) {
  const Q = Math.PI / 2, ctx = canvas.getContext('2d'), root = document.documentElement;
  const ease = { io: p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2, back: p => 1 + 2.1 * Math.pow(p - 1, 3) + 1.1 * Math.pow(p - 1, 2) };
  let geo = null, art = {}, base = null, bctx = null, dpr = 1, plan = null;
  let theme = 'day', shown = 'day'; // the chosen theme, and the one a tile shows until it flips
  let marks = new Map(), faces = new Map(), spins = new Map(), dots = [], dotsFrom = 0;
  let raf = 0, visible = true, played = still, lastTile = '';
  const key = (i, j) => i + ',' + j;

  function geometry() {
    const W = Math.max(320, root.clientWidth), wide = W >= 720, K = wide ? 36 : 19;
    const tall = wide ? Math.max(26, innerHeight / 20.5) : 26;
    const t = Math.floor(Math.min(48, W / K, tall)), ox = Math.floor((W - K * t) / 2);
    root.style.setProperty('--t', t + 'px'); root.style.setProperty('--ox', ox + 'px');
    host.style.minHeight = '';
    const rows = Math.ceil(host.offsetHeight / t);
    host.style.minHeight = rows * t + 'px';
    const i0 = -Math.ceil(ox / t), cols = K - 2 * i0;
    return { W, wide, K, t, ox, rows, i0, cols };
  }

  function sheet() { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; return c; }

  function paint(name) {
    if (art[name]) return art[name];
    const c = sheet(), x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBoard(x, name, geo);
    return art[name] = c;
  }

  function pattern() {
    // Repeat the same tiles down the rest of the page.
    const c = document.createElement('canvas'), n = geo.t * 8; c.width = c.height = n * dpr;
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintTiles(x, theme, 0, 0, 8, 8, geo.t, 0);
    document.querySelector('.page').style.backgroundImage = 'url(' + c.toDataURL('image/png') + ')';
  }

  function build() {
    geo = geometry(); dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(geo.W * dpr); canvas.height = Math.round(geo.rows * geo.t * dpr);
    art = {}; spins.clear(); faces.clear(); marks = new Map(); dots = [];
    base = sheet(); bctx = base.getContext('2d'); bctx.drawImage(paint(theme), 0, 0);
    plan = planBoard(geo.wide, geo.rows);
    const add = (pts, wire, n) => {
      const line = flatten(pts), at = measure(line), len = at[at.length - 1];
      line.forEach((p, k) => {
        const q = line[Math.min(k + 1, line.length - 1)], steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * 4));
        for (let s = 0; s <= steps; s++) for (const o of [-0.3, 0, 0.3]) for (const u of [-0.3, 0, 0.3]) {
          const i = Math.round(p[0] + (q[0] - p[0]) * s / steps + o), j = Math.round(p[1] + (q[1] - p[1]) * s / steps + u);
          if (j >= 0 && j < geo.rows && i >= geo.i0 && i < geo.i0 + geo.cols) marks.set(key(i, j), [i, j]);
        }
      });
      const count = wire ? Math.max(1, Math.round(len / 9)) : len > 2.5 ? 1 : 0;
      for (let k = 0; k < count; k++) dots.push({ line, at, len, wire, speed: wire ? 5 : 2.6, shift: wire ? k * len / count : n * 1.7 });
    };
    plan.letters.forEach((p, n) => add(p, false, n));
    plan.wires.forEach((p, n) => add(p, true, n));
    pattern();
  }

  const stamp = (i, j, name) => {
    const s = geo.t * dpr, x = (geo.ox + i * geo.t) * dpr, y = j * geo.t * dpr;
    bctx.drawImage(paint(name), x, y, s, s, x, y, s, s); faces.set(key(i, j), name);
  };
  const angle = (s, now) => {
    let a = s.segs[0].a;
    for (const g of s.segs) { if (now < g.t) break; const p = Math.min(1, (now - g.t) / g.d); a = g.a + (g.b - g.a) * ease[g.e](p); }
    return a;
  };
  const face = k => faces.get(k) || shown;

  function intro(now) {
    const first = geo.wide ? 2 : 3, words = geo.wide ? 2 : 4; let n = 0;
    for (const [k, [i, j]] of marks) {
      n = (n * 16807 + 11 + i * 31 + j * 17) % 2147483647;
      const order = Math.max(0, Math.min(1, (Math.floor((j - first + 1) / 6) + Math.max(0, i) / geo.K) / words));
      const turns = 1 + n % 3, t = now + 420 + order * 1150 + n % 230;
      spins.set(k, { i, j, segs: [{ t, d: 560 + turns * 90, a: -turns * Q, b: 0, e: 'back' }], end: t + 560 + turns * 90 });
    }
    dotsFrom = now + 2300;
  }

  function poke(i, j, now) {
    const k = key(i, j);
    if (!marks.has(k) || spins.has(k)) return;
    spins.set(k, { i, j, segs: [{ t: now, d: 220, a: 0, b: Q, e: 'io' }, { t: now + 640, d: 620, a: Q, b: 4 * Q, e: 'back' }], end: now + 1260 });
  }

  function ripple(ci, cj, now, to) {
    const go = (i, j) => {
      const k = key(i, j), old = spins.get(k); if (old && !to) return;
      const a = old ? angle(old, now) % (4 * Q) : 0, d = 620, t = now + Math.hypot(i - ci, j - cj) * 30;
      spins.set(k, { i, j, segs: [{ t, d, a, b: marks.has(k) || to ? (a > 0 ? 4 * Q : a < 0 ? 0 : 2 * 2 * Q) : 0, e: 'io' }], end: t + d, to, flip: t + d * 0.42 });
    };
    if (to) for (let j = 0; j < geo.rows; j++) for (let i = geo.i0; i < geo.i0 + geo.cols; i++) go(i, j);
    else for (const [i, j] of marks.values()) go(i, j);
  }

  function draw(now) {
    const { t, ox } = geo; if (now > dotsFrom) played = true;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(base, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const [k, s] of spins) {
      if (s.to && now >= s.flip) { stamp(s.i, s.j, s.to); s.to = null; }
      if (now >= s.end) { spins.delete(k); ctx.drawImage(base, (ox + s.i * t) * dpr, s.j * t * dpr, t * dpr, t * dpr, ox + s.i * t, s.j * t, t, t); continue; }
      const x = ox + s.i * t, y = s.j * t, a = angle(s, now), z = 1 - 0.29 * Math.abs(Math.sin(2 * a)), f = face(k);
      ctx.fillStyle = PALETTE[f].gap; ctx.fillRect(x, y, t, t);
      ctx.save(); ctx.translate(x + t / 2, y + t / 2); ctx.rotate(a); ctx.scale(z, z);
      ctx.drawImage(paint(f), x * dpr, y * dpr, t * dpr, t * dpr, -t / 2, -t / 2, t, t);
      ctx.restore();
    }
    if (still || now < dotsFrom) return;
    const P = PALETTE[theme]; ctx.globalAlpha = Math.min(1, (now - dotsFrom) / 500);
    for (const d of dots) {
      const s = ((now - dotsFrom) / 1000 * d.speed + d.shift) % (d.len + (d.wire ? 0 : 1.5)); if (s > d.len) continue;
      let n = 1; while (n < d.at.length - 1 && d.at[n] < s) n++;
      const p = (s - d.at[n - 1]) / (d.at[n] - d.at[n - 1] || 1), u = d.line[n - 1], v = d.line[n];
      const cx = u[0] + (v[0] - u[0]) * p, cy = u[1] + (v[1] - u[1]) * p, i = Math.round(cx), j = Math.round(cy);
      let dx = cx - i, dy = cy - j; const spin = spins.get(key(i, j));
      if (spin) { const a = angle(spin, now), c = Math.cos(a), z = Math.sin(a); [dx, dy] = [dx * c - dy * z, dx * z + dy * c]; }
      ctx.beginPath(); ctx.arc(ox + (i + dx + 0.5) * t, (j + dy + 0.5) * t, t * (d.wire ? 0.19 : 0.17), 0, 7);
      ctx.fillStyle = P.dot; ctx.fill();
      if (d.wire) { ctx.lineWidth = Math.max(1, t * 0.05); ctx.strokeStyle = P.wire; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) { raf = 0; draw(now); if (visible && (!still || spins.size)) raf = requestAnimationFrame(loop); }
  const wake = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const tileAt = e => { const r = canvas.getBoundingClientRect(); return [Math.floor((e.clientX - r.left - geo.ox) / geo.t), Math.floor((e.clientY - r.top) / geo.t)]; };

  build();
  if (still) draw(performance.now()); else intro(performance.now());
  wake();

  if (!still) {
    host.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || performance.now() < dotsFrom - 300) return;
      const [i, j] = tileAt(e), k = key(i, j); if (k !== lastTile) { lastTile = k; poke(i, j, performance.now()); }
    });
    host.addEventListener('click', e => {
      if (e.target.closest('a,button') || performance.now() < dotsFrom - 300) return;
      const [i, j] = tileAt(e); ripple(i, j, performance.now()); wake();
    });
  }
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; if (visible) wake(); }).observe(canvas);

  return {
    rebuild() {
      const now = performance.now(), first = !played;
      shown = theme; build(); dotsFrom = 0; if (first) intro(now); draw(now); wake();
    },
    setTheme(name, x, y) {
      theme = name; paint(name);
      if (still) { shown = name; faces.clear(); bctx.drawImage(paint(name), 0, 0); draw(performance.now()); } else {
        ripple((x - geo.ox) / geo.t, y / geo.t, performance.now(), name); wake();
      }
      pattern();
    },
    settled() {
      // Text can change height once the fonts arrive.
      host.style.minHeight = ''; const rows = Math.ceil(host.offsetHeight / geo.t); host.style.minHeight = geo.rows * geo.t + 'px';
      return rows === geo.rows;
    },
    get geo() { return geo; }, get plan() { return plan; },
  };
}
