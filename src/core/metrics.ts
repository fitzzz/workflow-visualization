import type { WorkflowNodeV1 } from '../schema/types.ts';
import { BODY_SIZE, EYEBROW_SIZE, HUB_SIZE, isHandoff, measureTextWidth, TITLE_SIZE } from './text.ts';

export { measureTextWidth };

const BODY_LINE_HEIGHT = BODY_SIZE * 1.38;

export function snap8(value: number): number {
  return Math.round(value / 8) * 8;
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize = TITLE_SIZE,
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

// The router and painter use the same dimensions even before an image decodes.
export function artworkSize(node: WorkflowNodeV1): number {
  if (node.kind === 'decision') return 0;
  if (node.presentation === 'schedule') return 28;
  if (node.presentation === 'link') return 56;
  return node.presentation === 'illustration' ? (node.kind === 'hub' ? 120 : 72) : 0;
}

export function estimateNodeSize(
  node: WorkflowNodeV1,
  opts?: { compact?: boolean; isHubCenter?: boolean; fixedWidth?: number }
): { w: number; h: number } {
  const compact = !!opts?.compact;
  const hub = node.kind === 'hub' || opts?.isHubCenter;
  const decision = node.kind === 'decision';
  const labelSize = node.kind === 'hub' ? HUB_SIZE : TITLE_SIZE;
  const tracking = node.kind === 'hub' ? -0.015 : -0.01;
  const labelLineHeight = labelSize * (node.kind === 'hub' ? 1.25 : decision ? 1.32 : 1.28);
  const labelW = measureTextWidth(node.label, labelSize, false, tracking);
  const art = artworkSize(node);
  if (art) {
    const plate = node.presentation === 'illustration';
    const caption = node.presentation === 'schedule' ? 0 : measureTextWidth(node.caption ?? '', BODY_SIZE);
    const text = plate ? labelW + (caption ? caption + 22 : 0) + 24 : Math.max(labelW, caption);
    const w = Math.max(art + 32, snap8(text + (compact ? 8 : 16)), opts?.fixedWidth ?? 0);
    return { w, h: art + (plate ? 36 : caption ? 44 : 28) };
  }
  if (!decision && node.presentation === 'description') {
    const w = opts?.fixedWidth ?? 256;
    const title = wrapTextLines(node.label, w - 32, labelSize).length;
    const body = wrapTextLines(node.summary ?? '', w - 32, BODY_SIZE).length;
    return { w, h: Math.ceil((20 + title * 20 + body * 17) / 8) * 8 };
  }
  // Each optional inline visual includes its flex gap.
  const visualW = (node.visual_key || node.artwork ? 26 : 0) + (isHandoff(node) ? 20 : 0);
  const scheduleW = node.schedule ? measureTextWidth(node.schedule, BODY_SIZE, true) : 0;
  let w: number;
  if (decision) {
    w = snap8(Math.max(compact ? 160 : 200, Math.min(224, labelW + 72)));
  } else if (opts?.fixedWidth) {
    w = snap8(opts.fixedWidth);
  } else if (hub) {
    w = compact ? 184 : 208;
  } else if (node.kind === 'portal') {
    w = snap8(Math.max(176, Math.min(272, labelW + visualW + 32)));
  } else if (node.kind === 'routine' || node.schedule) {
    w = snap8(Math.max(compact ? 248 : 288, Math.min(compact ? 312 : 360, labelW + visualW + scheduleW + 40)));
  } else if (node.kind === 'ensemble') {
    w = compact ? 200 : 224;
  } else {
    w = snap8(Math.max(compact ? 160 : 192, Math.min(compact ? 184 : 232, labelW + visualW + 32)));
  }

  // Only measure visible rows. Inspector content must never change the layout.
  const innerW = decision ? Math.floor(w * 0.66) : w - (compact ? 20 : 28);
  const headW = innerW - visualW;
  const schedule = Math.min(scheduleW, innerW * 0.48);
  const titleW = headW - (schedule ? schedule + 6 : 0);
  const labelLines = wrapTextLines(node.label, titleW, labelSize, false, tracking);
  const scheduleLines = node.schedule ? wrapTextLines(node.schedule, schedule, BODY_SIZE, true).length : 0;
  let contentH = Math.max(labelLines.length * labelLineHeight, scheduleLines * BODY_LINE_HEIGHT, node.visual_key || node.artwork ? 20 : 0);
  const gap = compact ? 2 : 4;
  if (node.kind === 'ensemble' && node.members?.length) {
    contentH += gap + wrapTextLines(node.members.join(' + '), innerW, BODY_SIZE).length * BODY_LINE_HEIGHT;
  }

  // Snap up after allowing for padding, eyebrow and the sloping sides of the diamond.
  const h = decision
    ? Math.max(compact ? 96 : 112, 3 * contentH)
    : Math.max((compact ? 56 : 64) + (hub ? 8 : 0), (compact ? 12 : 18) + EYEBROW_SIZE * 1.4 + gap + contentH);
  return { w, h: Math.ceil(h / 8) * 8 };
}

export function estimateGuardSize(label: string, items: string[], width: number): { w: number; h: number } {
  const title = wrapTextLines(`${label.toUpperCase()} (${items.length})`, width - 20, EYEBROW_SIZE, true, 0.06).length;
  const lines = items.reduce((n, item) => n + wrapTextLines(item, width - 33, BODY_SIZE).length, 0);
  return { w: snap8(width), h: Math.ceil((17 + title * EYEBROW_SIZE * 1.4 + lines * BODY_LINE_HEIGHT) / 8) * 8 };
}
