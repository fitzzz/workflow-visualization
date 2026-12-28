#!/usr/bin/env node
// Builds the project website into site/dist from site/src and the repository's own files.
//
//   node site/build.mjs                          full public addresses for link previews
//   SITE_URL= node site/build.mjs                relative addresses, for a local check
//   SITE_URL=https://example.com/docs/ node ...  another public address
//
// Needs Bun, like the package build. The share card also needs Playwright (set PLAYWRIGHT_PATH to
// its index.mjs if it is not installed here). Without it, the build keeps the card already in dist.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderCard } from './src/og/render.mjs';

const src = file => new URL(`./src/${file}`, import.meta.url);
const repo = file => new URL(`../${file}`, import.meta.url);
const dist = file => new URL(`./dist/${file}`, import.meta.url);
const text = url => readFileSync(url, 'utf8');
const escapeHtml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// The viewer bundle and the example page both contain closing script tags. Same escape as src/dom/export-html.ts.
const insideScript = code => code.replace(/<\/script/gi, '<\\/script');
const bundle = entry => insideScript(execFileSync('bun', ['build', fileURLToPath(src(entry)), '--format', 'iife', '--target', 'browser', '--minify'], { encoding: 'utf8' }).trim());
const fill = (template, parts) => template.replace(/\{\{([a-z-]+)\}\}/g, (_, name) => {
  if (!(name in parts)) throw new Error(`Nothing to put in {{${name}}}`);
  return parts[name];
});

/* Addresses */
const siteUrl = process.env.SITE_URL ?? 'https://fitzzz.github.io/workflow-visualization/';
if (siteUrl && !siteUrl.endsWith('/')) throw new Error('SITE_URL must end with a slash');
const imageUrl = siteUrl ? new URL('og-image.png', siteUrl).href : './og-image.png';

/* Fonts and styles, from the package */
const font = file => 'data:font/woff2;base64,' + readFileSync(repo(`styles/fonts/${file}`)).toString('base64');
const inter = font('InterVariable.woff2');
const viewerCss = text(repo('styles/tokens.css'))
  .replace('./fonts/InterVariable.woff2', inter)
  .replace('./fonts/GeistMono.woff2', font('GeistMono.woff2')) + text(src('styles/viewer-theme.css'));
if (viewerCss.includes('url("./')) throw new Error('styles/tokens.css loads a file this build does not inline');

/* Samples, from the package. Status lines and panels hold invented figures, so the site leaves them out. */
const SAMPLES = [
  '01-robotics-fleet-hub', '02-cicd-release-pipeline', '03-streaming-topology-routines', '06-payments-architecture-tiers',
  '07-robotics-navigation-hub', '08-observatory-map', '09-observation-window', '10-observatory-architecture',
];
// The site is black, white and blue, so the rose icons and lines in the samples turn blue here.
const ROSE_TO_BLUE = { '#ffc9d7': '#84f5ff', '#e44878': '#128ade', '#661546': '#123469' };
const SVG_DATA = 'data:image/svg+xml;base64,';
function recolor(node) {
  if (node.hue === 'burgundy') node.hue = 'sapphire';
  if (!node.artwork?.startsWith(SVG_DATA)) return;
  const svg = Buffer.from(node.artwork.slice(SVG_DATA.length), 'base64').toString('utf8');
  node.artwork = SVG_DATA + Buffer.from(svg.replace(/#[0-9a-f]{6}/gi, color => ROSE_TO_BLUE[color.toLowerCase()] ?? color)).toString('base64');
}
const samples = {};
for (const file of SAMPLES) {
  const { status, cadence, sync, ...doc } = JSON.parse(text(repo(`examples/${file}.json`)));
  for (const view of Object.values(doc.views)) {
    delete view.panel;
    view.nodes.forEach(recolor);
  }
  samples[doc.id] = doc;
}

/* The page */
const mark = text(src('mark.svg')).trim();
const page = fill(text(src('index.html')), {
  'share-title': 'Turn a list of steps into an interactive diagram',
  'share-text': 'An open source library by Fitz. You or your agent write the steps. It draws a diagram people can click, zoom and follow.',
  'share-image': imageUrl,
  'share-url': siteUrl ? `<meta property="og:url" content="${escapeHtml(siteUrl)}">\n` : '',
  'share-alt': 'Loose tiles tumble in from the left and lock together to spell Workflow Visualization. A blue pipe runs on into a finished diagram. The headline reads: Describe the steps. Get the diagram.',
  icon: 'data:image/svg+xml;base64,' + Buffer.from(mark).toString('base64'),
  mark: mark.replace('<svg ', '<svg aria-hidden="true" '),
  'viewer-css': viewerCss,
  'page-css': text(src('styles/page.css')),
  'snippet-agent': escapeHtml(text(src('snippets/agent.txt')).trim()),
  'snippet-page': escapeHtml(text(src('snippets/page.html')).trim()),
  'hero-js': bundle('js/hero.js'),
  examples: JSON.stringify(samples).replace(/</g, '\\u003c'),
  license: text(repo('LICENSE')).trim(),
  bundle: insideScript(text(repo('dist/embed.iife.js'))),
  'main-js': bundle('js/main.js'),
});

mkdirSync(dist(''), { recursive: true });
writeFileSync(dist('index.html'), page);
writeFileSync(dist('.nojekyll'), '');
console.log(`site/dist/index.html  ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB  ${siteUrl || 'relative addresses'}`);

/* The share card */
const card = fill(text(src('og/card.html')), { inter, 'card-js': bundle('og/card.js') });
if (await renderCard(card, fileURLToPath(dist('og-image.png')))) {
  console.log(`site/dist/og-image.png  ${(readFileSync(dist('og-image.png')).length / 1024).toFixed(0)} KB`);
} else if (existsSync(dist('og-image.png'))) {
  console.warn('Playwright is not installed, so site/dist/og-image.png was not redrawn.');
} else {
  throw new Error('site/dist/og-image.png is missing and Playwright is not installed. Set PLAYWRIGHT_PATH and build again.');
}
