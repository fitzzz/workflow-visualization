// The blue pipe that carries on from the last letter of the hero, through every section head.
// It splits where the content splits, joins again, and fills as you scroll.
import { $, $$, still } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
function draw(tag, attrs, parent) {
  const el = document.createElementNS(NS, tag);
  for (const name in attrs) el.setAttribute(name, attrs[name]);
  parent.append(el);
  return el;
}

/** An SVG path through these points, with rounded corners. */
function route(points, radius) {
  const p = points.filter((q, i) => !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.5);
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    const before = Math.hypot(a[0] - b[0], a[1] - b[1]), after = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(radius, before / 2, after / 2);
    d += `L${b[0] + (a[0] - b[0]) / before * k} ${b[1] + (a[1] - b[1]) / before * k}Q${b[0]} ${b[1]} ${b[0] + (c[0] - b[0]) / after * k} ${b[1] + (c[1] - b[1]) / after * k}`;
  }
  return d + `L${p[p.length - 1][0]} ${p[p.length - 1][1]}`;
}

export function startPipe(board) {
  const heads = $$('.head').map(el => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    el.prepend(svg);
    return { el, svg, runs: [], starts: [], ends: [] };
  });

  function lay() {
    const { t, ox } = board.geo, main = ox + (board.plan.exit + 0.5) * t, row = y => (Math.floor(y / t) + 0.5) * t;
    for (const head of heads) {
      const box = head.el.getBoundingClientRect(), top = box.top + scrollY, height = head.el.offsetHeight;
      // Side by side, each card takes a joint at its exact center. Stacked or alone, it keeps the main line.
      const ports = list => {
        if (!list) return [main];
        const cards = list.split(',').map(selector => $(selector).getBoundingClientRect());
        return [...new Set(cards.map(card => cards.length > 1 && card.width < box.width * 0.7
          ? (card.left + card.right) / 2
          : Math.max(card.left + t, Math.min(card.right - t, main))))];
      };
      const from = ports(head.el.dataset.from), to = ports(head.el.dataset.to);
      const upper = row(top + t) - top, lower = row(top + height - t * 1.2) - top;
      const paths = [...to.map(x => [from[0], x]), ...from.slice(1).map(x => [x, to[0]])]
        .map(([a, b]) => route([[a, 0], [a, upper], [main, upper], [main, lower], [b, lower], [b, height]], t * 0.5));
      const { svg } = head;
      const line = (d, stroke, width, fills) => draw('path', { d, fill: 'none', stroke, 'stroke-width': width, ...(fills && { pathLength: 1, 'stroke-dasharray': '1 1' }) }, svg);
      const joint = (x, y) => draw('circle', { cx: x, cy: y, r: t * 0.34, stroke: 'var(--line)', 'stroke-width': 2 }, svg);
      svg.replaceChildren();
      for (const d of paths) line(d, 'var(--flow-off)', t * 0.3);
      head.runs = paths.map(d => ({ d, pipe: line(d, 'var(--flow)', t * 0.3, true) }));
      for (const run of head.runs) run.core = line(run.d, 'var(--flow-core)', Math.max(1.2, t * 0.06), true);
      head.starts = head.el.dataset.from ? from.map(x => joint(x, 0)) : [];
      head.ends = to.map(x => joint(x, height));
      for (const run of head.runs) {
        run.length = run.pipe.getTotalLength();
        run.ball = draw('circle', { r: Math.max(4, t * 0.2), fill: '#fff', stroke: 'var(--flow)', 'stroke-width': 2 }, svg);
      }
    }
    fill();
  }

  let queued = false;
  function fill() {
    queued = false;
    const line = innerHeight * 0.66, tone = on => on ? 'var(--flow)' : 'var(--flow-off)';
    for (const { el, runs, starts, ends } of heads) {
      const box = el.getBoundingClientRect(), done = still ? 1 : Math.max(0, Math.min(1, (line - box.top) / box.height));
      if (done > 0.3) el.classList.add('lit');
      for (const { pipe, core, ball, length } of runs) {
        pipe.setAttribute('stroke-dashoffset', 1 - done);
        core.setAttribute('stroke-dashoffset', 1 - done);
        const moving = done > 0 && done < 1;
        ball.style.display = moving ? '' : 'none';
        if (!moving) continue;
        const { x, y } = pipe.getPointAtLength(done * length);
        ball.setAttribute('cx', x);
        ball.setAttribute('cy', y);
      }
      starts.forEach(joint => joint.setAttribute('fill', tone(done > 0)));
      ends.forEach(joint => joint.setAttribute('fill', tone(done >= 1)));
    }
  }
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(fill); } }, { passive: true });

  let settle = 0;
  const watch = new ResizeObserver(() => { clearTimeout(settle); settle = setTimeout(lay, 60); });
  heads.forEach(head => watch.observe(head.el));
  lay();
  return { lay, fill };
}
