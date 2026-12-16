#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function walkFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const failures = [];

// Gate 1: Agnosticism grep across core agnostic source directories
const BANNED_WORD_RE = /\b(acme|billing|growth|verification|payroll|invoice|salesforce|hubspot|stripe|pillar|widget|bot|cloud|crm)\b/gi;
const agnosticDirs = [
  join(pkgRoot, 'src/schema'),
  join(pkgRoot, 'src/core'),
  join(pkgRoot, 'src/dom'),
  join(pkgRoot, 'src/react'),
  join(pkgRoot, 'src/embed'),
];

for (const dir of agnosticDirs) {
  for (const file of walkFiles(dir)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, idx) => {
      BANNED_WORD_RE.lastIndex = 0;
      const matches = line.match(BANNED_WORD_RE);
      if (matches) {
        failures.push(
          `[agnosticism] ${relative(pkgRoot, file)}:${idx + 1} contains banned domain/host word(s): ${matches.join(', ')}`
        );
      }
    });
  }
}

// Gate 2: Zero-network gate across src/ and styles/
const NETWORK_PATTERNS = [
  { name: 'fetch(', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'fonts.googleapis.com', re: /fonts\.googleapis\.com/i },
  { name: 'cdn.', re: /\bcdn\./i },
  { name: 'http://', re: /http:\/\//i },
  { name: 'https://', re: /https:\/\//i },
];

for (const dir of [join(pkgRoot, 'src'), join(pkgRoot, 'styles')]) {
  for (const file of walkFiles(dir)) {
    if (
      file.endsWith('.woff2') ||
      file.endsWith('.woff') ||
      file.endsWith('.ttf') ||
      file.endsWith('styles/fonts/OFL.txt')
    ) continue;
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, idx) => {
      // Allow standard W3C SVG namespace URI
      const sanitized = line.replaceAll('http://www.w3.org/2000/svg', '');
      for (const pat of NETWORK_PATTERNS) {
        if (pat.re.test(sanitized)) {
          failures.push(
            `[zero-network] ${relative(pkgRoot, file)}:${idx + 1} matches forbidden network token "${pat.name}"`
          );
        }
      }
    });
  }
}

// Gate 3: Zero em-dash (U+2014) gate across source, schemas, examples, tests, scripts, and docs
const emDashDirs = [
  join(pkgRoot, 'src'),
  join(pkgRoot, 'styles'),
  join(pkgRoot, 'schemas'),
  join(pkgRoot, 'examples'),
  join(pkgRoot, 'tests'),
  join(pkgRoot, 'scripts'),
  join(pkgRoot, 'docs'),
  join(pkgRoot, '.ai'),
];
const emDashFiles = [
  ...emDashDirs.flatMap((dir) => walkFiles(dir)),
  ...[join(pkgRoot, 'README.md'), join(pkgRoot, 'AGENTS.md')].filter((f) => existsSync(f)),
];

for (const file of emDashFiles) {
  if (
    file.endsWith('.png') ||
    file.endsWith('.jpg') ||
    file.endsWith('.webp') ||
    file.endsWith('.woff2') ||
    file.endsWith('.woff') ||
    file.endsWith('.ttf')
  ) continue;
  const text = readFileSync(file, 'utf8');
  if (text.includes('\u2014')) {
    const lines = text.split('\n');
    lines.forEach((line, idx) => {
      if (line.includes('\u2014')) {
        failures.push(
          `[zero-em-dash] ${relative(pkgRoot, file)}:${idx + 1} contains Unicode U+2014 em dash`
        );
      }
    });
  }
}

// Gate 4: Bundle size gate (<= 45 KB gzipped)
const bundlePath = join(pkgRoot, 'dist/embed.iife.js');
if (!existsSync(bundlePath)) {
  failures.push('[bundle-size] dist/embed.iife.js does not exist (run build first)');
} else {
  const gzBytes = gzipSync(readFileSync(bundlePath)).length;
  const maxBytes = 45 * 1024;
  if (gzBytes > maxBytes) {
    failures.push(
      `[bundle-size] dist/embed.iife.js is ${(gzBytes / 1024).toFixed(2)} KB gzipped (limit 45.00 KB)`
    );
  } else {
    console.log(`[bundle-size] OK: dist/embed.iife.js = ${(gzBytes / 1024).toFixed(2)} KB gzipped (<= 45 KB)`);
  }
}

if (failures.length > 0) {
  console.error('Verification FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}

console.log('All agnosticism, zero-network, zero-U+2014, and bundle-size gates PASSED (0 violations).');
