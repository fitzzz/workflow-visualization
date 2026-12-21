#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const distDir = join(pkgRoot, 'dist');
const tmpEntries = join(distDir, '.entries');

rmSync(distDir, { recursive: true, force: true });
mkdirSync(tmpEntries, { recursive: true });

// Create temporary subpath barrel entries inside dist/.entries (cleaned up after build)
writeFileSync(
  join(tmpEntries, 'schema.ts'),
  `export * from '../../src/schema/types.ts';\nexport * from '../../src/schema/validate.ts';\nexport * from '../../src/schema/diff.ts';\n`
);
writeFileSync(
  join(tmpEntries, 'core.ts'),
  `export * from '../../src/core/metrics.ts';\nexport * from '../../src/core/layout.ts';\nexport * from '../../src/core/router.ts';\nexport * from '../../src/core/camera.ts';\n`
);
writeFileSync(
  join(tmpEntries, 'dom.ts'),
  `export * from '../../src/dom/mount.ts';\nexport * from '../../src/dom/export-html.ts';\nexport * from '../../src/dom/split-view.ts';\n`
);

function bunBuild(args) {
  execFileSync('bun', ['build', ...args], {
    cwd: pkgRoot,
    stdio: 'pipe',
  });
}

// 1. Subpath ESM modules
bunBuild(['./src/index.ts', '--outfile', './dist/index.js', '--format', 'esm', '--target', 'browser']);
bunBuild(['./dist/.entries/schema.ts', '--outfile', './dist/schema.js', '--format', 'esm', '--target', 'browser']);
bunBuild(['./dist/.entries/core.ts', '--outfile', './dist/core.js', '--format', 'esm', '--target', 'browser']);
bunBuild(['./dist/.entries/dom.ts', '--outfile', './dist/dom.js', '--format', 'esm', '--target', 'browser']);
bunBuild([
  './src/adapters/plan-v1.ts',
  '--outfile',
  './dist/adapters-plan-v1.js',
  '--format',
  'esm',
  '--target',
  'browser',
]);
bunBuild([
  './src/react/index.ts',
  '--outfile',
  './dist/react.js',
  '--format',
  'esm',
  '--target',
  'browser',
  '--external',
  'react',
  '--external',
  'react/jsx-runtime',
]);

// 2. The browser consumes window.WorkflowViewer. Import for side effects so
// Bun omits the unused module export table and its interop helpers.
writeFileSync(join(tmpEntries, 'embed.ts'), `import '../../src/embed/index.ts';\n`);
bunBuild([
  './dist/.entries/embed.ts',
  '--outfile',
  './dist/embed.iife.js',
  '--format',
  'iife',
  '--target',
  'browser',
  '--minify',
]);

rmSync(tmpEntries, { recursive: true, force: true });

// 3. Self-contained WKWebView / offline viewer.html
const cssText = readFileSync(join(pkgRoot, 'styles/tokens.css'), 'utf8');
const iifeText = readFileSync(join(pkgRoot, 'dist/embed.iife.js'), 'utf8');
const safeIife = iifeText.replace(/<\/script>/gi, '<\\/script>');

const viewerHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />
  <title>Workflow Viewer</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #ffffff; }
    #wv-app { width: 100%; height: 100%; }
${cssText}
  </style>
</head>
<body>
  <div id="wv-app"></div>
  <script>${safeIife}</script>
  <script>
    (function () {
      var el = document.getElementById('wv-app');
      if (el && window.WorkflowViewer) {
        window.WorkflowViewer.installWKWebViewBridge(el);
      }
    })();
  </script>
</body>
</html>
`;

writeFileSync(join(distDir, 'viewer.html'), viewerHtml, 'utf8');
const fontsSrc = join(pkgRoot, 'styles/fonts');
if (existsSync(fontsSrc)) {
  cpSync(fontsSrc, join(distDir, 'fonts'), { recursive: true });
}

const rawBytes = Buffer.byteLength(iifeText, 'utf8');
const gzBytes = gzipSync(iifeText).length;
console.log(
  `Build succeeded: dist/embed.iife.js = ${(rawBytes / 1024).toFixed(1)} KB raw / ${(gzBytes / 1024).toFixed(2)} KB gzipped; dist/viewer.html generated.`
);
