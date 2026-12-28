import GLYPHS from './glyphs.json';

// The drawing on the hero wall: tiles, the routed wordmark, and the pipe that joins its lines.

export function flatten(pts) {
  // Rounded polyline to sampled points, in tiles. Corners take half a tile, like the typeface.
  const out = [];
  const push = (x, y) => { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - x, l[1] - y) > 1e-4) out.push([x, y]); };
  push(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const u = [(p[0] - a[0]) / da, (p[1] - a[1]) / da], v = [(b[0] - p[0]) / db, (b[1] - p[1]) / db];
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    if (Math.abs(turn) < 1e-3) { push(p[0], p[1]); continue; }
    const d = Math.min(0.5, i === 1 ? da : da / 2, i === pts.length - 2 ? db : db / 2);
    const s = turn > 0 ? 1 : -1, r = d / Math.tan(Math.abs(turn) / 2);
    const x = p[0] - u[0] * d, y = p[1] - u[1] * d, cx = x - u[1] * r * s, cy = y + u[0] * r * s;
    const a0 = Math.atan2(y - cy, x - cx);
    for (let k = 0; k <= 10; k++) push(cx + r * Math.cos(a0 + turn * k / 10), cy + r * Math.sin(a0 + turn * k / 10));
  }
  push(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  return out;
}

export function measure(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return at;
}

export const PALETTE = {
  day: { tile: [249, 250, 252], joint: '#e4e7ec', sheen: 3, vary: 4, gap: '#98a1ae', ink: '#0e1116', core: '#ffffff', coreW: 0.1, glow: '', wire: '#1f6fe0', wireCore: '#d6e8ff', dot: '#ffffff' },
  night: { tile: [18, 21, 28], joint: '#07080b', sheen: 5, vary: 5, gap: '#000000', ink: '#05060a', core: '#ffffff', coreW: 0.17, glow: 'rgba(170,205,255,.8)', wire: '#3b8bff', wireCore: '#e4f0ff', dot: '#ffffff' },
};

function tileShade(i, j) {
  // A fixed 8 by 8 pattern, so the page background can repeat it without a seam.
  const n = Math.sin(((i % 8 + 8) % 8) * 12.9898 + ((j % 8 + 8) % 8) * 78.233) * 43758.5453;
  return n - Math.floor(n) - 0.5;
}

export function paintTiles(c, theme, i0, j0, cols, rows, t, x0) {
  // Glazed tiles: a soft face, a light top edge and a thin joint between them.
  const P = PALETTE[theme], g = Math.max(1, t * 0.03), r = t * 0.09;
  c.fillStyle = P.joint; c.fillRect(x0 + i0 * t, j0 * t, cols * t, rows * t);
  for (let j = j0; j < j0 + rows; j++) for (let i = i0; i < i0 + cols; i++) {
    const s = tileShade(i, j) * P.vary, x = x0 + i * t + g / 2, y = j * t + g / 2, w = t - g;
    const f = c.createLinearGradient(x, y, x + w * 0.45, y + w), mix = d => 'rgb(' + P.tile.map(v => Math.max(0, Math.min(255, Math.round(v + s + d)))).join(',') + ')';
    f.addColorStop(0, mix(P.sheen)); f.addColorStop(1, mix(-P.sheen * 0.5));
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + w, r); c.arcTo(x + w, y + w, x, y + w, r); c.arcTo(x, y + w, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    c.fillStyle = f; c.fill();
  }
}

// Where the words and the connecting wire go, in tiles. `exit` is the column the wire leaves by.
export function planBoard(wide, rows) {
  const lines = wide ? [['WORKFLOW', 2], ['VISUALIZATION', 8]] : [['WORK', 3], ['FLOW', 9], ['VISUAL', 15], ['IZATION', 21]];
  const lane = wide ? 34 : 18, exit = wide ? 33 : 18; // tile columns
  const letters = [], wires = [];
  let prev = null;
  lines.forEach(([text, r], n) => {
    let c = 1, last = 1;
    for (const ch of text) {
      const [w, ...paths] = GLYPHS[ch];
      for (const p of paths) letters.push(p.map(([x, y]) => [c + x, r + y]));
      last = c + w - 1; c += w;
    }
    if (!prev) wires.push([[-40, r], [1, r]]);
    else wires.push([[prev.x, prev.y], [lane, prev.y], [lane, r - 1], [1, r - 1], [1, r]]);
    prev = { x: last, y: text.endsWith('W') ? r : r + 4 };
  });
  wires.push(wide ? [[prev.x, prev.y], [prev.x, rows + 1]] : [[prev.x, prev.y], [exit, prev.y], [exit, rows + 1]]);
  return { letters, wires, exit };
}

export function paintBoard(c, theme, geo) {
  const { t, ox, i0, cols, rows, wide } = geo, P = PALETTE[theme];
  paintTiles(c, theme, i0, 0, cols, rows, t, ox);
  const plan = planBoard(wide, rows);
  const X = x => ox + (x + 0.5) * t, Y = y => (y + 0.5) * t;
  const stroke = (pts, w, color, cap) => {
    c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])));
    c.lineWidth = w * t; c.strokeStyle = color; c.lineCap = cap; c.lineJoin = 'round'; c.stroke();
  };
  const wires = plan.wires.map(flatten), letters = plan.letters.map(flatten);
  for (const p of wires) stroke(p, 0.3, P.wire, 'butt');
  for (const p of letters) stroke(p, 0.62, P.ink, 'square');
  if (P.glow) { c.shadowColor = P.glow; c.shadowBlur = t * 0.42 * c.getTransform().a; }
  for (const p of letters) stroke(p, P.coreW, P.core, 'square');
  c.shadowBlur = 0; c.shadowColor = 'transparent';
  for (const p of wires) stroke(p, 0.06, P.wireCore, 'butt');
}
