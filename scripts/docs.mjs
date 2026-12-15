#!/usr/bin/env node
// `node scripts/docs.mjs build` regenerates AGENTS.md and .ai/rules/index.md.
// `node scripts/docs.mjs check` verifies marker, front matter, check targets, links,
// symlinks, AGENTS.md cap, absence of CLAUDE.md, generated file freshness,
// zero U+2014 em dashes, and README.md freshness.
// Standard-library only (zero external dependencies).
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.DOCS_ROOT ? resolve(process.env.DOCS_ROOT) : resolve(SCRIPT_DIR, '..');
const MAIN = '.ai/guidelines/main.md';
const RESOLVER = '.ai/guidelines/resolver.md';
const AGENTS = 'AGENTS.md';
const RULES_INDEX = '.ai/rules/index.md';
const MARKER = '.ai/autonomously-agent-repo.json';
const MANIFEST = 'docs/manifest.json';
const README = 'README.md';
const PACKAGE_JSON = 'package.json';
const MAX_AGENTS_BYTES = 8000;
const MAX_AGENTS_LINES = 200;
const VALID_DOC_CLASSES = new Set(['guide', 'generated', 'record', 'frozen']);
const IGNORE_DIRS = new Set(['.git', 'vendor', 'node_modules', 'target', 'build', 'dist', 'spikes', '.venv']);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    const rel = relative(ROOT, full).replaceAll('\\', '/');
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walk(full, out);
    else out.push(rel);
  }
  return out.sort();
}

function parseFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const data = {};
  let currentKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listItem = line.match(/^\s+-\s+(.*)$/);
    if (listItem && currentKey) {
      data[currentKey].push(listItem[1].trim().replace(/^['"]|['"]$/g, ''));
      continue;
    }
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, valRaw] = kv;
    const val = valRaw.trim();
    if (val === '[]') {
      data[key] = [];
      currentKey = null;
    } else if (val === '') {
      data[key] = [];
      currentKey = key;
    } else if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
      currentKey = null;
    } else {
      data[key] = val.replace(/^['"]|['"]$/g, '');
      currentKey = null;
    }
  }
  return { data, body: m[2].trim() };
}

const files = walk(ROOT);
const failures = [];
const fail = (owner, msg) => failures.push({ owner, msg });

function loadManifest() {
  const full = join(ROOT, MANIFEST);
  const empty = { classes: {}, prefixes: [], allowedClaudeMd: new Set() };
  if (!existsSync(full)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(full, 'utf8'));
    const classes = parsed.classes || parsed;
    for (const [docPath, docClass] of Object.entries(classes)) {
      if (typeof docClass !== 'string' || !VALID_DOC_CLASSES.has(docClass)) {
        fail(MANIFEST, `${docPath}: invalid doc class "${docClass}" (expected guide|generated|record|frozen)`);
      }
    }
    const prefixes = [];
    for (const [prefix, docClass] of Object.entries(parsed.prefixes || {})) {
      if (!prefix.endsWith('/')) fail(MANIFEST, `prefix must end with "/": ${prefix}`);
      if (!VALID_DOC_CLASSES.has(docClass)) {
        fail(MANIFEST, `${prefix}: invalid doc class "${docClass}" (expected guide|generated|record|frozen)`);
      }
      prefixes.push([prefix, docClass]);
    }
    prefixes.sort((a, b) => b[0].length - a[0].length);
    const allowedClaudeMd = new Set();
    for (const entry of parsed.allowed_claude_md || []) {
      if (typeof entry !== 'string' || !entry.trim() || entry.trim() === 'CLAUDE.md' || entry.startsWith('/')) {
        fail(MANIFEST, `forbidden allowed_claude_md entry: ${entry}`);
      } else {
        allowedClaudeMd.add(entry.trim());
      }
    }
    return { classes, prefixes, allowedClaudeMd };
  } catch (err) {
    fail(MANIFEST, `invalid JSON: ${err.message}`);
    return empty;
  }
}

const manifest = loadManifest();
const docClassOf = (rel) => {
  if (manifest.classes[rel]) return manifest.classes[rel];
  const matched = manifest.prefixes.find(([prefix]) => rel.startsWith(prefix));
  return matched ? matched[1] : 'guide';
};

const readDoc = (rel, owner) => {
  const parsed = parseFrontMatter(readFileSync(join(ROOT, rel), 'utf8'));
  if (!parsed) {
    fail(owner, `${rel} is missing YAML front matter`);
    return null;
  }
  return { path: rel, ...parsed };
};

const pkg = existsSync(join(ROOT, PACKAGE_JSON))
  ? JSON.parse(readFileSync(join(ROOT, PACKAGE_JSON), 'utf8'))
  : {};

const main = readDoc(MAIN, MAIN);
const resolver = readFileSync(join(ROOT, RESOLVER), 'utf8').trim();
const docs = files
  .filter((f) => f.startsWith('docs/') && f.endsWith('.md') && docClassOf(f) === 'guide')
  .map((f) => readDoc(f, RESOLVER))
  .filter(Boolean);
const traps = files
  .filter((f) => /^\.ai\/rules\/[^/]+\.md$/.test(f) && f !== RULES_INDEX)
  .map((f) => readDoc(f, RESOLVER))
  .filter(Boolean);
const skills = files
  .filter((f) => /^\.ai\/skills\/[^/]+\/SKILL\.md$/.test(f))
  .map((f) => readDoc(f, MAIN))
  .filter(Boolean);

for (const d of docs) {
  if (!d.data.read_when) fail(RESOLVER, `${d.path}: missing read_when`);
  for (const k of ['paths', 'checks']) {
    if (!Array.isArray(d.data[k])) fail(RESOLVER, `${d.path}: missing ${k} list`);
  }
  for (const checkTarget of d.data.checks || []) {
    const npmRun = checkTarget.match(/^npm run ([a-zA-Z0-9:_-]+)$/);
    if (npmRun) {
      if (!pkg.scripts || !pkg.scripts[npmRun[1]]) {
        fail(d.path, `checks target "${checkTarget}" is not defined in package.json scripts`);
      }
    } else if (!existsSync(join(ROOT, checkTarget))) {
      fail(d.path, `checks target does not exist: ${checkTarget}`);
    }
  }
}
for (const t of traps) {
  if (!Array.isArray(t.data.paths) || t.data.paths.length === 0) {
    fail(RESOLVER, `${t.path}: trap rule needs non-empty paths`);
  }
}
for (const s of skills) {
  if (!s.data.name || !s.data.description) fail(MAIN, `${s.path}: skill needs name and description`);
}

function renderAgents() {
  const byTask = docs.map((d) => `| ${d.data.read_when} | [${d.path}](${d.path}) |`);
  const byPath = [...docs, ...traps]
    .flatMap((d) => (d.data.paths || []).map((p) => ({ p, doc: d.path })))
    .sort((a, b) => a.p.localeCompare(b.p) || a.doc.localeCompare(b.doc))
    .map(({ p, doc }) => `| \`${p}\` | [${doc}](${doc}) |`);
  const byCheck = docs
    .flatMap((d) => (d.data.checks || []).map((c) => ({ c, doc: d.path })))
    .sort((a, b) => a.c.localeCompare(b.c) || a.doc.localeCompare(b.doc))
    .map(({ c, doc }) => `| \`${c}\` | [${doc}](${doc}) |`);
  const skillRows = skills.map((s) => `| \`${s.data.name}\` | ${s.data.description} | [${s.path}](${s.path}) |`);

  return [
    main ? main.body : '',
    '',
    resolver,
    '',
    '### By what you are doing',
    '',
    '| You are | Read |',
    '| --- | --- |',
    ...byTask,
    '',
    '### By the path you are editing',
    '',
    '| Path | Read |',
    '| --- | --- |',
    ...(byPath.length ? byPath : ['| *(none yet)* | - |']),
    '',
    '### By the check that failed',
    '',
    '| Check | Read |',
    '| --- | --- |',
    ...(byCheck.length ? byCheck : ['| *(none yet)* | - |']),
    '',
    '### Repository Skills',
    '',
    '| Skill | Purpose | Path |',
    '| --- | --- | --- |',
    ...(skillRows.length ? skillRows : ['| *(none yet)* | - | - |']),
    '',
  ].join('\n');
}

function renderRulesIndex() {
  const rows = traps.map(
    (t) => `- [${t.path}](${relative('.ai/rules', t.path)}) (paths: ${(t.data.paths || []).map((p) => `\`${p}\``).join(', ')})`
  );
  return [
    '<!-- Generated by `npm run docs:build`. Do not edit directly. -->',
    '# Path Rules Index',
    '',
    ...(rows.length ? rows : ['- *(no path trap rules yet)*']),
    '',
  ].join('\n');
}

const cmd = process.argv[2] || 'check';
const expectedAgents = renderAgents();
const expectedRulesIndex = renderRulesIndex();

const agentsBytes = Buffer.byteLength(expectedAgents, 'utf8');
const agentsLines = expectedAgents.split('\n').length;
if (agentsBytes > MAX_AGENTS_BYTES) {
  fail(AGENTS, `${AGENTS} exceeds ${MAX_AGENTS_BYTES} UTF-8 bytes (${agentsBytes} bytes); group entries into subindexes`);
}
if (agentsLines > MAX_AGENTS_LINES) {
  fail(AGENTS, `${AGENTS} exceeds ${MAX_AGENTS_LINES} lines (${agentsLines} lines); group entries into subindexes`);
}

if (cmd === 'build') {
  if (failures.length) {
    for (const f of failures) console.error(`[${f.owner}] ${f.msg}`);
    process.exit(1);
  }
  writeFileSync(join(ROOT, AGENTS), expectedAgents);
  writeFileSync(join(ROOT, RULES_INDEX), expectedRulesIndex);
  console.log(
    `Built ${AGENTS} (${agentsBytes} bytes, ${agentsLines} lines) and ${RULES_INDEX} (${docs.length} docs, ${traps.length} traps, ${skills.length} skills).`
  );
  process.exit(0);
}

// Check mode
const markerFull = join(ROOT, MARKER);
if (!existsSync(markerFull)) {
  fail(
    MARKER,
    `missing ${MARKER}; stamp {"schema_version":1,"skill":"autonomously-agent-repo","adopted_at":"YYYY-MM-DD","skill_version":"2026-12-10"}`
  );
} else {
  try {
    const marker = JSON.parse(readFileSync(markerFull, 'utf8'));
    if (marker?.schema_version !== 1) fail(MARKER, 'schema_version must be 1');
    if (marker?.skill !== 'autonomously-agent-repo') fail(MARKER, 'skill must be "autonomously-agent-repo"');
    if (typeof marker?.adopted_at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(marker.adopted_at)) {
      fail(MARKER, 'adopted_at must be YYYY-MM-DD');
    }
    if (typeof marker?.skill_version !== 'string' || !marker.skill_version.trim()) {
      fail(MARKER, 'skill_version must be a non-empty string');
    }
  } catch (err) {
    fail(MARKER, `invalid JSON: ${err.message}`);
  }
}

if (existsSync(join(ROOT, 'CLAUDE.md')) && lstatSync(join(ROOT, 'CLAUDE.md')).isSymbolicLink()) {
  fail(MAIN, 'CLAUDE.md symlink found at repo root: remove it');
}
for (const f of files) {
  if ((f === 'CLAUDE.md' || f.endsWith('/CLAUDE.md')) && !manifest.allowedClaudeMd.has(f)) {
    fail(
      MAIN,
      `forbidden CLAUDE.md found: ${f} (Claude Code auto-reads AGENTS.md; remove it or allowlist tracked Stow payloads in docs/manifest.json)`
    );
  }
}

for (const [linkPath, target] of [
  ['.claude/skills', '../.ai/skills'],
  ['.claude/rules', '../.ai/rules'],
  ['.agents/skills', '../.ai/skills'],
]) {
  const full = join(ROOT, linkPath);
  if (!existsSync(full) || !lstatSync(full).isSymbolicLink() || readlinkSync(full) !== target) {
    fail(MAIN, `${linkPath} must be a symlink to ${target}`);
  }
}

if (!existsSync(join(ROOT, AGENTS)) || readFileSync(join(ROOT, AGENTS), 'utf8') !== expectedAgents) {
  fail(MAIN, `${AGENTS} is stale; run \`npm run docs:build\``);
}
if (!existsSync(join(ROOT, RULES_INDEX)) || readFileSync(join(ROOT, RULES_INDEX), 'utf8') !== expectedRulesIndex) {
  fail(RESOLVER, `${RULES_INDEX} is stale; run \`npm run docs:build\``);
}

// README freshness check against package.json name, license, exports, and scripts
const readmeFull = join(ROOT, README);
if (!existsSync(readmeFull)) {
  fail(README, 'missing README.md');
} else {
  const readmeText = readFileSync(readmeFull, 'utf8');
  if (pkg.name && !readmeText.includes(`# ${pkg.name}`)) {
    fail(README, `README.md title must match package.json name ("# ${pkg.name}")`);
  }
  if (pkg.license && !readmeText.includes(pkg.license)) {
    fail(README, `README.md must mention package.json license ("${pkg.license}")`);
  }
  if (pkg.exports && typeof pkg.exports === 'object') {
    for (const exportKey of Object.keys(pkg.exports)) {
      const importSpec = exportKey === '.' ? pkg.name : `${pkg.name}${exportKey.slice(1)}`;
      if (!readmeText.includes(`\`${importSpec}\``)) {
        fail(README, `README.md is missing documented package export \`${importSpec}\` from package.json`);
      }
    }
  }
  if (pkg.scripts && typeof pkg.scripts === 'object') {
    for (const scriptName of Object.keys(pkg.scripts)) {
      const expectedCmd = scriptName === 'test' ? 'npm test' : `npm run ${scriptName}`;
      if (!readmeText.includes(expectedCmd)) {
        fail(README, `README.md is missing documented script "${expectedCmd}" from package.json`);
      }
    }
    for (const m of readmeText.matchAll(/`npm run ([a-zA-Z0-9:_-]+)`/g)) {
      if (!pkg.scripts[m[1]]) {
        fail(README, `README.md references unknown npm script "npm run ${m[1]}"`);
      }
    }
  }
}

const stripCodeSpans = (text) =>
  text
    .replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1[ \t]*(?=\n|$)/g, '')
    .replace(/`[^`\n]+`/g, '');

const linkCheckedDocs = [AGENTS, README, ...docs.map((d) => d.path), ...traps.map((t) => t.path)];
for (const rel of linkCheckedDocs) {
  if (!existsSync(join(ROOT, rel))) continue;
  const raw = readFileSync(join(ROOT, rel), 'utf8');
  if (raw.includes('\u2014')) {
    fail(rel, 'contains forbidden Unicode U+2014 em dash');
  }
  const text = stripCodeSpans(raw);
  for (const m of text.matchAll(/\[[^\]]+\]\(([^)#\s]+)(?:#[^)]+)?\)/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|file:)/.test(href)) continue;
    const target = resolve(dirname(join(ROOT, rel)), href);
    if (!existsSync(target)) fail(rel, `broken link: ${href}`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL [${f.owner}]: ${f.msg}`);
  process.exit(1);
}
console.log(
  `docs:check OK (${docs.length} docs, ${traps.length} traps, ${skills.length} skills, README fresh, AGENTS.md ${agentsBytes} bytes / ${agentsLines} lines).`
);
