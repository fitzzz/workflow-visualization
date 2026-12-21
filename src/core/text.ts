import type { NodeDrillToV1, WorkflowNodeV1 } from '../schema/types.ts';

// Font sizes mirror styles/tokens.css. Only KPI text changes size in compact mode.
export const EYEBROW_SIZE = 10;
export const BODY_SIZE = 12;
export const TITLE_SIZE = 14;
export const HUB_SIZE = 16;

// Deterministic character widths in em for the offline sans and mono stacks.
const NARROW = new Set(['i', 'l', 'I', '!', '.', ',', ':', ';', '|', '\'', '`', 'j', 't', 'f', 'r']);
const WIDE = new Set(['m', 'w', 'M', '@', '%', '&', 'Q', 'O', 'G', 'D', 'H', 'N', 'U']);

export function measureTextWidth(text: string, fontSize = TITLE_SIZE, mono = false, trackingEm = 0): number {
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

// Include the edge label's 4px padding on each side in both placement and routing.
export function edgeLabelWidth(text: string): number {
  return measureTextWidth(text.toUpperCase(), EYEBROW_SIZE, true, 0.05) + 8;
}

export function zoneHeaderWidth(text: string): number {
  return measureTextWidth(text.toUpperCase(), BODY_SIZE, true, 0.06);
}

export function hasDrillTarget(node: WorkflowNodeV1): node is WorkflowNodeV1 & { drill_to: NodeDrillToV1 } {
  return !!node.drill_to?.target;
}

// A handoff can describe an external step without linking to another view.
export function isHandoff(node: WorkflowNodeV1): boolean {
  return node.kind !== 'decision' && (hasDrillTarget(node) || node.kind === 'portal' || node.tone === 'external');
}
