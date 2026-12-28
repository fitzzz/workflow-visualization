import { $ } from './dom.js';
import { startBench } from './bench.js';
import { startCopyButtons } from './clipboard.js';
import { startGallery } from './gallery.js';
import { startMinis } from './minis.js';
import { startPipe } from './pipe.js';
import { keepCardDrags, lightsOn, setViewerTheme } from './viewers.js';

const board = window.heroBoard;
if (matchMedia('(hover: none)').matches) $('#hint').textContent = 'Tap a card for details.';

keepCardDrags();
startCopyButtons();
const bench = startBench(), minis = startMinis(), gallery = startGallery(), pipe = startPipe(board);

$('#lights').addEventListener('click', ({ currentTarget: button }) => {
  const on = !lightsOn();
  document.documentElement.dataset.lights = on ? 'on' : 'off';
  button.setAttribute('aria-checked', String(on));
  board.setTheme(on ? 'day' : 'night', button.offsetLeft + button.offsetWidth / 2, button.offsetTop + button.offsetHeight / 2);
  setViewerTheme(on ? 'light' : 'dark');
});

const refit = () => { bench.refit(); minis.fit(); gallery.refit(); pipe.lay(); };
// The viewers settle a frame after their boxes change size, so fit them once more.
function relayout() { board.rebuild(); refit(); setTimeout(refit, 140); }

let width = innerWidth, resizing = 0;
addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    if (innerWidth === width) return pipe.fill();
    width = innerWidth;
    relayout();
  }, 160);
});
document.fonts.ready.then(() => board.settled() ? pipe.lay() : relayout());
