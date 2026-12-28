// Starts the hero board as early as possible, before the rest of the page's script arrives.
import { $, still } from './dom.js';
import { createBoard } from './board.js';

window.heroBoard = createBoard($('.hero'), $('.hero canvas'), { still });
