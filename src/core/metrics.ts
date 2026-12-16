import type { WorkflowNodeV1 } from '../schema/types.ts';

// Deterministic character widths in em for the offline sans and mono stacks.
const NARROW = new Set(['i', 'l', 'I', '!', '.', ',', ':', ';', '|', '\'', '`', 'j', 't', 'f', 'r']);
const WIDE = new Set(['m', 'w', 'M', '@', '%', '&', 'Q', 'O', 'G', 'D', 'H', 'N', 'U']);

// Mirror the body and schedule line boxes in styles/tokens.css.
const BODY_SIZE = 11.5;
const BODY_LINE_HEIGHT = BODY_SIZE * 1.38;

export function snap8(value: number): number {
  return Math.round(value / 8) * 8;
}

export function measureTextWidth(text: string, fontSize = 13, mono = false, trackingEm = 0): number {
  if (!text) return 0;
  let units = 0;
  for (const ch of text) {
    units += trackingEm;
    if (ch >= '\u2e80') units += 1;
    else if (mono) units += 0.6;
    else if (ch === 'W') units += 1;
    else if (ch === ' ') units += 0.3;
    else if (NARROW.has(ch)) units += 0.36;
    else if (WIDE.has(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.7;
    else units += 0.56;
  }
  return Math.ceil(units * fontSize);
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize = 13,
  mono = false,
  trackingEm = 0
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTextWidth(candidate, fontSize, mono, trackingEm) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    // Match overflow-wrap: anywhere for long tokens without whitespace.
    for (const ch of word) {
      if (current && measureTextWidth(current + ch, fontSize, mono, trackingEm) > maxWidth) {
        lines.push(current);
        current = '';
      }
      current += ch;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Chips wrap as whole items, then wrap their own text if wider than a row.
function chipHeight(labels: string[], width: number, members = false): number {
  let height = 0;
  let used = 0;
  let rowH = 0;
  for (const label of labels) {
    const text = label.toUpperCase();
    const w = measureTextWidth(text, 10, true, 0.06) + 12;
    const gap = used ? (members ? 16 : 4) : 0;
    if (used && used + gap + w > width) {
      height += rowH + 4;
      used = 0;
      rowH = 0;
    }
    used += (used ? gap : 0) + w;
    rowH = Math.max(rowH, 4 + 13 * wrapTextLines(text, width - 12, 10, true, 0.06).length);
  }
  return height + rowH;
}

export function estimateNodeSize(
  node: WorkflowNodeV1,
  opts?: { compact?: boolean; isHubCenter?: boolean; fixedWidth?: number }
): { w: number; h: number } {
  const compact = !!opts?.compact;
  const hub = node.kind === 'hub' || opts?.isHubCenter;
  const decision = node.kind === 'decision';
  const labelSize = node.kind === 'hub' ? 15 : 13.5;
  const labelLineHeight = labelSize * (node.kind === 'hub' ? 1.25 : decision ? 1.32 : 1.28);
  const labelW = measureTextWidth(node.label, labelSize);
  const visualW = node.visual_key ? 28 : 0;
  const scheduleW = node.schedule ? measureTextWidth(node.schedule, BODY_SIZE, true) : 0;
  let w: number;
  if (decision) {
    w = snap8(Math.max(compact ? 152 : 176, Math.min(224, labelW + 72)));
  } else if (opts?.fixedWidth) {
    w = snap8(opts.fixedWidth);
  } else if (hub) {
    w = compact ? 184 : 208;
  } else if (node.kind === 'portal') {
    w = snap8(Math.max(176, Math.min(248, labelW + 32)));
  } else if (node.kind === 'routine' || node.schedule) {
    w = snap8(Math.max(compact ? 248 : 288, Math.min(compact ? 312 : 360, labelW + scheduleW + 40)));
  } else if (node.kind === 'ensemble') {
    w = compact ? 200 : 224;
  } else {
    const satellite = node.kind === 'unit' || node.kind === 'group';
    const base = compact ? 160 : satellite ? 192 : node.summary ? 200 : 176;
    w = snap8(Math.max(base, Math.min(compact ? 184 : 232, labelW + visualW + 30)));
  }

  // Reserve the regular card's padding, border, eyebrow and row gaps.
  const innerW = decision ? Math.floor(w * 0.66) : w - 28;
  const headW = innerW - visualW;
  const schedule = Math.min(scheduleW, headW * 0.48);
  const labelLines = wrapTextLines(node.label, headW - (schedule ? schedule + 8 : 0), labelSize);
  const scheduleLines = node.schedule ? wrapTextLines(node.schedule, schedule, BODY_SIZE, true).length : 0;
  let contentH = Math.max(labelLines.length * labelLineHeight, scheduleLines * BODY_LINE_HEIGHT, visualW ? 20 : 0);
  if (node.summary && !decision) {
    contentH += 3 + wrapTextLines(node.summary, innerW, BODY_SIZE).length * BODY_LINE_HEIGHT;
  }
  if (node.kind === 'ensemble' && node.members?.length) {
    contentH += 5 + chipHeight(node.members, innerW, true);
  }
  const badges = node.badges?.slice(0, 2) ?? [];
  if (node.inline_fallback) badges.push(`Fallback: ${node.inline_fallback.label}`);
  if (node.notify) badges.push(node.notify);
  if (node.drill_to && node.kind !== 'portal') badges.push('Open →');
  if (badges.length) contentH += 5 + chipHeight(badges, innerW);

  // Round up so snapping never consumes a line of text or the diamond's inset.
  const h = decision
    ? Math.max(compact ? 96 : 120, 2 * contentH + 24)
    : Math.max(hub ? 88 : compact ? 64 : 76, 18 + 14.5 + 5 + contentH);
  return { w, h: Math.ceil(h / 8) * 8 };
}

export function estimateGuardSize(label: string, items: string[], width: number): { w: number; h: number } {
  const title = wrapTextLines(`${label.toUpperCase()} (${items.length})`, width - 20, 10, true, 0.06).length;
  const lines = items.reduce((n, item) => n + wrapTextLines(item, width - 33, BODY_SIZE).length, 0);
  return { w: snap8(width), h: Math.ceil((17 + title * 14 + lines * BODY_LINE_HEIGHT) / 8) * 8 };
}
