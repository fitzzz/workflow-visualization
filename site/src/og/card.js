// The share card. Loose tiles tumble in from the left, lock into the lit name, and the pipe
// carries on into a finished diagram. The name and headline stay inside the middle 630 px square.
import GLYPHS from '../js/glyphs.json';
import { flatten, paintTiles, PALETTE } from '../js/board-art.js';

const W = 1200, H = 630, T = 17, LEFT = 18.75, TOP = 5.3; // tile size in px, then the name's corner in tiles
const INK = '#0e1116', BLUE = '#1f6fe0', LIT = '#3b8bff';
const LINES = ['WORKFLOW', 'VISUALIZATION'];
const DIAGRAM = 1058; // center line of the diagram, in px
const PIECES = [
  [[[0, -.5], [0, .5]]],
  [[[0, -.5], [0, 0], [.5, 0]]],
  [[[-.5, 0], [.5, 0]], [[0, 0], [0, .5]]],
  [[[0, -.5], [0, 0], [-.5, 0]]],
  [[[-.5, 0], [.5, 0]]],
];

function drawCard(c) {
  const night = PALETTE.night, day = PALETTE.day;
  let seed = 41;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const px = tile => (tile + 0.5) * T, tile = pixel => pixel / T - 0.5;
  const line = (points, width, color, cap = 'butt') => {
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(px(x), px(y)) : c.moveTo(px(x), px(y)));
    Object.assign(c, { lineWidth: width * T, strokeStyle: color, lineCap: cap, lineJoin: 'round' });
    c.stroke();
  };

  // The wall, on the same grid as the letters.
  c.save();
  c.translate((LEFT % 1) * T, (TOP % 1) * T);
  paintTiles(c, 'night', -2, -2, Math.ceil(W / T) + 4, Math.ceil(H / T) + 4, T, 0);
  c.restore();
  const light = c.createRadialGradient(W / 2, H * 0.48, 40, W / 2, H * 0.48, 640);
  light.addColorStop(0, 'rgba(150,170,205,.08)');
  light.addColorStop(0.5, 'rgba(70,85,115,.04)');
  light.addColorStop(1, 'rgba(0,0,0,.5)');
  c.fillStyle = light;
  c.fillRect(0, 0, W, H);

  // The name, and the pipe that joins its lines and runs on into the diagram.
  const letters = [], ends = [];
  LINES.forEach((text, n) => {
    const y = TOP + n * 6;
    let x = LEFT, last = x;
    for (const letter of text) {
      const [width, ...strokes] = GLYPHS[letter];
      for (const stroke of strokes) letters.push(flatten(stroke.map(([a, b]) => [x + a, y + b])));
      last = x + width - 1;
      x += width;
    }
    ends.push([last, text.endsWith('W') ? y : y + 4]);
  });
  const lane = LEFT + 33, below = TOP + 5, rise = tile(941), over = tile(52), [[ax, ay], [bx, by]] = ends;
  const pipes = [
    [[-3, TOP], [LEFT, TOP]],
    [[ax, ay], [lane, ay], [lane, below], [LEFT, below], [LEFT, below + 1]],
    [[bx, by], [rise, by], [rise, over], [tile(DIAGRAM), over], [tile(DIAGRAM), tile(540)]],
  ];
  for (const pipe of pipes.map(flatten)) {
    line(pipe, 0.42, 'rgba(0,0,0,.35)');
    line(pipe, 0.34, night.wire);
    line(pipe, 0.08, night.wireCore);
  }
  for (const letter of letters) line(letter, 0.86, 'rgba(0,0,0,.92)', 'square');
  c.shadowColor = 'rgba(120,175,255,.95)';
  c.shadowBlur = T * 0.75;
  for (const letter of letters) line(letter, 0.54, '#dbe8ff', 'square');
  c.shadowBlur = 0;
  for (const letter of letters) line(letter, 0.54, '#ffffff', 'square');

  // The finished diagram.
  const shape = (fill, edge, trace) => {
    c.save();
    Object.assign(c, { shadowColor: 'rgba(0,0,0,.55)', shadowBlur: 24, shadowOffsetY: 9 });
    c.beginPath();
    trace();
    c.fillStyle = fill;
    c.fill();
    Object.assign(c, { shadowColor: 'transparent', lineWidth: 4, strokeStyle: edge });
    c.stroke();
    c.restore();
  };
  const box = y => () => c.roundRect(DIAGRAM - 104, y, 208, 72, 14);
  const diamond = (y, h) => () => {
    const w = 112, k = h / 2, q = 9, s = q * k / w, x = DIAGRAM;
    c.moveTo(x - q, y + s);
    c.quadraticCurveTo(x, y, x + q, y + s);
    c.lineTo(x + w - q, y + k - s);
    c.quadraticCurveTo(x + w, y + k, x + w - q, y + k + s);
    c.lineTo(x + q, y + h - s);
    c.quadraticCurveTo(x, y + h, x - q, y + h - s);
    c.lineTo(x - w + q, y + k + s);
    c.quadraticCurveTo(x - w, y + k, x - w + q, y + k - s);
    c.closePath();
  };
  shape(INK, '#ffffff', box(92));
  shape('#ffffff', LIT, diamond(206, 144));
  shape('#ffffff', '#ffffff', box(392));
  shape(BLUE, BLUE, box(506));
  for (const [x, y] of [[1000, 52], [DIAGRAM, 185], [DIAGRAM, 371], [DIAGRAM, 485]]) {
    c.beginPath();
    c.arc(x, y, 6.5, 0, 7);
    c.fillStyle = '#ffffff';
    c.fill();
  }
  Object.assign(c, { textAlign: 'center', font: '640 25px "Inter Variable"', letterSpacing: '-0.8px' });
  for (const [text, y, color] of [['New Order', 137, '#ffffff'], ['In Stock?', 287, INK], ['Pack the Box', 437, INK], ['Ship It', 551, '#ffffff']]) {
    c.fillStyle = color;
    c.fillText(text, DIAGRAM, y);
  }

  // Loose tiles, each carrying one piece of a route. They settle down from left to right.
  const loose = [], edge = 268, step = T * 1.6;
  for (let y = -step; y < H + step; y += step) for (let x = -step; x < edge; x += step) {
    const far = 1 - x / edge;
    if (random() >= 0.2 + far * 0.62) continue;
    loose.push({
      x: x + step / 2 + (random() - .5) * step * far * 1.5,
      y: y + step / 2 + (random() - .5) * step * far * 1.5,
      angle: (random() - .5) * (0.15 + far * 2.6),
      size: step * (0.98 + far * (0.1 + random() * 0.55)),
      far,
      piece: PIECES[Math.floor(random() * PIECES.length)],
      blue: random() < 0.24,
    });
  }
  loose.sort((a, b) => a.size - b.size);
  for (const { x, y, angle, size, far, piece, blue } of loose) {
    const face = c.createLinearGradient(-size / 2, -size / 2, size / 4, size / 2);
    face.addColorStop(0, '#ffffff');
    face.addColorStop(1, '#dfe3ea');
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    Object.assign(c, { shadowColor: 'rgba(0,0,0,.6)', shadowBlur: 6 + far * 22, shadowOffsetY: 3 + far * 12, fillStyle: face });
    c.beginPath();
    c.roundRect(-size / 2, -size / 2, size, size, size * 0.1);
    c.fill();
    c.shadowColor = 'transparent';
    c.clip();
    for (const points of piece.map(flatten)) for (const [width, color] of blue ? [[0.34, day.wire], [0.07, day.wireCore]] : [[0.6, day.ink], [0.1, day.core]]) {
      c.beginPath();
      points.forEach(([a, b], i) => i ? c.lineTo(a * size, b * size) : c.moveTo(a * size, b * size));
      Object.assign(c, { lineWidth: width * size, strokeStyle: color });
      c.stroke();
    }
    c.restore();
  }
}

window.cardReady = Promise.all(['640 25px', '650 60px'].map(font => document.fonts.load(`${font} "Inter Variable"`)))
  .then(() => drawCard(document.querySelector('canvas').getContext('2d')));
