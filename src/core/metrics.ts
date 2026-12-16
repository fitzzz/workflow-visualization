import type { WorkflowNodeV1 } from '../schema/types.ts';

// Deterministic character widths in em for the offline sans and mono stacks.
const NARROW = new Set(['i', 'l', 'I', '!', '.', ',', ':', ';', '|', '\'', '`', 'j', 't', 'f', 'r']);
const WIDE = new Set(['m', 'w', 'M', '@', '%', '&', 'Q', 'O', 'G', 'D', 'H', 'N', 'U']);

export function snap8(value: number): number {
  return Math.round(value / 8) * 8;
}

export function measureTextWidth(text: string, fontSize = 13, mono = false): number {
  if (!text) return 0;
  let units = 0;
  for (const ch of text) {
    if (ch >= '\u2e80') units += 1;
    else if (mono) units += 0.62;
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
  mono = false
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTextWidth(candidate, fontSize, mono) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    // Match overflow-wrap: anywhere for long tokens without whitespace.
    for (const ch of word) {
      if (current && measureTextWidth(current + ch, fontSize, mono) > maxWidth) {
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
    const w = measureTextWidth(label, 10, true) + 12;
    const gap = used ? (members ? 16 : 4) : 0;
    if (used && used + gap + w > width) {
      height += rowH + 4;
      used = 0;
      rowH = 0;
    }
    used += (used ? gap : 0) + w;
    rowH = Math.max(rowH, 4 + 13 * wrapTextLines(label, width - 12, 10, true).length);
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
  const labelW = measureTextWidth(node.label, 13.5);
  const visualW = node.visual_key ? 28 : 0;
  const scheduleW = node.schedule ? measureTextWidth(node.schedule, 10.5, true) : 0;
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

  // Match the card's 12px side padding, border, 14px eyebrow and 5px row gaps.
  const innerW = decision ? Math.floor(w * 0.66) : w - 28;
  const headW = innerW - visualW;
  const schedule = Math.min(scheduleW, headW * 0.48);
  const labelLines = wrapTextLines(node.label, headW - (schedule ? schedule + 8 : 0), 13.5);
  const scheduleLines = node.schedule ? wrapTextLines(node.schedule, schedule, 10.5, true).length : 0;
  let contentH = Math.max(labelLines.length * 17.28, scheduleLines * 15, visualW ? 20 : 0);
  if (node.summary && !decision) {
    contentH += 3 + wrapTextLines(node.summary, innerW, 11.5).length * 15;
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
    : Math.max(hub ? 88 : compact ? 64 : 76, 18 + 14 + 5 + contentH);
  return { w, h: Math.ceil(h / 8) * 8 };
}

export function estimateGuardSize(label: string, items: string[], width: number): { w: number; h: number } {
  const title = wrapTextLines(`${label} (${items.length})`, width - 20, 10, true).length;
  const lines = items.reduce((n, item) => n + wrapTextLines(item, width - 33, 10.5).length, 0);
  return { w: snap8(width), h: Math.ceil((17 + title * 14 + lines * 14.2) / 8) * 8 };
}
