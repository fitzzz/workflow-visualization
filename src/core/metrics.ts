import type { WorkflowNodeV1 } from '../schema/types.ts';

// Deterministic average character widths in px at 13px Inter / 10.5px Geist Mono
const NARROW = new Set(['i', 'l', 'I', '!', '.', ',', ':', ';', '|', '\'', '`', '1', 'j', 't', 'f', 'r']);
const WIDE = new Set(['m', 'w', 'M', 'W', '@', '%', '&', 'Q', 'O', 'G', 'D', 'H', 'N', 'U']);

export function snap8(value: number): number {
  return Math.round(value / 8) * 8;
}

export function measureTextWidth(text: string, fontSize = 13, mono = false): number {
  if (!text) return 0;
  if (mono) {
    return Math.ceil(text.length * fontSize * 0.62);
  }
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') units += 0.3;
    else if (NARROW.has(ch)) units += 0.36;
    else if (WIDE.has(ch)) units += 0.78;
    else if (ch >= 'A' && ch <= 'Z') units += 0.66;
    else units += 0.54;
  }
  return Math.ceil(units * fontSize);
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize = 13,
  mono = false
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (measureTextWidth(candidate, fontSize, mono) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function estimateNodeSize(
  node: WorkflowNodeV1,
  opts?: { compact?: boolean; isHubCenter?: boolean; fixedWidth?: number }
): { w: number; h: number } {
  const compact = !!opts?.compact;
  const fixedW = opts?.fixedWidth ? snap8(opts.fixedWidth) : undefined;

  if (node.kind === 'decision') {
    const labelW = measureTextWidth(node.label, 12);
    const w = snap8(Math.max(152, Math.min(208, labelW + 76)));
    const lines = wrapTextLines(node.label, w - 64, 12);
    const badgeExtra = node.badges && node.badges.length > 0 ? 22 : 0;
    const h = snap8(Math.max(96, 56 + lines.length * 16 + badgeExtra));
    return { w, h };
  }

  if (node.kind === 'hub' || opts?.isHubCenter) {
    const w = compact ? 184 : 208;
    const labelLines = wrapTextLines(node.label, w - 28, 13);
    const sumLines = node.summary ? wrapTextLines(node.summary, w - 28, 11.5) : [];
    const badgeH = node.badges && node.badges.length > 0 ? 24 : 0;
    const visualH = node.visual_key ? 52 : 0;
    const h = snap8(Math.max(88, 28 + visualH + labelLines.length * 17 + sumLines.length * 15 + badgeH));
    return { w, h };
  }

  if (node.kind === 'portal') {
    const w = snap8(Math.max(152, Math.min(224, measureTextWidth(node.label, 11.5) + 40)));
    const h = node.summary ? 48 : 36;
    return { w, h: snap8(h) };
  }

  if (node.kind === 'trigger') {
    const w = compact ? 176 : 192;
    const labelLines = wrapTextLines(node.label, w - 32, 13);
    const sumLines = node.summary ? wrapTextLines(node.summary, w - 32, 11.5) : [];
    const badgeH = node.badges && node.badges.length > 0 ? 22 : 0;
    const h = snap8(Math.max(64, 24 + labelLines.length * 17 + sumLines.length * 15 + badgeH));
    return { w, h };
  }

  if (node.kind === 'terminal') {
    const w = compact ? 152 : 160;
    const labelLines = wrapTextLines(node.label, w - 28, 13);
    const sumLines = node.summary ? wrapTextLines(node.summary, w - 28, 11.5) : [];
    const h = snap8(Math.max(64, 24 + labelLines.length * 17 + sumLines.length * 15));
    return { w, h };
  }

  if (node.kind === 'ensemble') {
    const w = compact ? 200 : 224;
    const labelLines = wrapTextLines(node.label, w - 24, 13);
    const sumLines = node.summary ? wrapTextLines(node.summary, w - 24, 11.5) : [];
    const membersH = node.members && node.members.length > 0 ? 32 : 0;
    const badgeH = node.badges && node.badges.length > 0 ? 22 : 0;
    const h = snap8(Math.max(88, 26 + labelLines.length * 17 + sumLines.length * 15 + membersH + badgeH));
    return { w, h };
  }

  if (node.kind === 'routine' || node.schedule) {
    const labelW = measureTextWidth(node.label, 13);
    const schedW = node.schedule ? measureTextWidth(node.schedule, 10.5, true) + 20 : 0;
    const minW = compact ? 248 : 288;
    const maxW = compact ? 312 : 360;
    const w = fixedW ?? snap8(Math.max(minW, Math.min(maxW, labelW + schedW + 40)));
    const headMaxW = Math.max(96, w - 24 - schedW);
    const labelLines = wrapTextLines(node.label, headMaxW, 13);
    const sumLines = node.summary ? wrapTextLines(node.summary, Math.max(120, w - 24), 11.5) : [];
    const badgeH = node.badges && node.badges.length > 0 ? 22 : 0;
    const h = snap8(Math.max(58, 22 + labelLines.length * 17 + sumLines.length * 15 + badgeH));
    return { w, h };
  }

  // group, unit, step, outcome
  const baseW = node.kind === 'group' || node.kind === 'unit'
    ? (compact ? 160 : 192)
    : (compact ? 176 : 200);
  const labelW = measureTextWidth(node.label, 13) + (node.visual_key ? 52 : 28);
  const maxW = compact ? 184 : 232;
  const w = fixedW ?? snap8(Math.max(baseW, Math.min(maxW, labelW)));

  const innerW = w - 24 - (node.visual_key ? 48 : 0);
  const labelLines = wrapTextLines(node.label, Math.max(88, innerW), 13);
  const sumLines = node.summary ? wrapTextLines(node.summary, Math.max(88, innerW), 11.5) : [];
  const badgeCount =
    (node.badges?.length ?? 0) +
    (node.inline_fallback ? 1 : 0) +
    (node.notify ? 1 : 0) +
    (node.standby ? 1 : 0) +
    (node.drill_to ? 1 : 0);
  const badgeRows = badgeCount > 0 ? (badgeCount > 2 ? 2 : 1) : 0;
  const h = snap8(
    Math.max(
      node.visual_key ? 64 : 56,
      24 + labelLines.length * 17 + sumLines.length * 15 + badgeRows * 22
    )
  );
  return { w, h };
}

export function estimateGuardSize(label: string, items: string[], width: number): { w: number; h: number } {
  const innerW = Math.max(100, width - 24);
  let totalLines = 0;
  for (const item of items) {
    totalLines += wrapTextLines(item, innerW, 10.5).length;
  }
  const h = snap8(28 + totalLines * 14);
  return { w: snap8(width), h };
}
