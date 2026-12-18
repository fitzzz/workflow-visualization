import type { LayoutScene, WorkflowNodeV1 } from '../schema/types.ts';
import { element } from './painter.ts';

// A sibling of the transformed stage, so text and hit targets stay at native size.
export function attachPreview(
  viewport: HTMLElement,
  scene: () => LayoutScene | null,
  navigate: (node: WorkflowNodeV1) => void,
  id: string
) {
  const tip = element('wv-preview');
  tip.id = id;
  tip.hidden = true;
  viewport.append(tip);
  let anchor: HTMLElement | null = null;
  let pinned = false;
  let timer = 0;
  const cancel = () => clearTimeout(timer);
  const close = () => {
    cancel();
    if (!anchor) return;
    if (pinned) anchor.setAttribute('aria-pressed', 'false');
    anchor.removeAttribute('aria-describedby');
    tip.hidden = true;
    tip.replaceChildren();
    viewport.classList.remove('wv-previewing');
    viewport.querySelectorAll('.wv-neighbor').forEach(el => el.classList.remove('wv-neighbor'));
    anchor = null;
    pinned = false;
  };

  function position() {
    if (!anchor) return;
    const box = anchor.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    const left = box.left - v.left + (box.width - tip.offsetWidth) / 2;
    const above = box.top - v.top - tip.offsetHeight;
    const y = above >= 8 ? above : box.bottom - v.top;
    tip.style.left = Math.max(8, Math.min(left, v.width - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(0, Math.min(y, v.height - tip.offsetHeight)) + 'px';
  }

  function show(el: HTMLElement, pin = false) {
    close();
    const graph = scene()!;
    const n = graph.nodes.find(p => p.id === el.dataset.wvNode)!.node;
    const body = n.detail?.summary || n.summary;
    if (!body && !n.drill_to && !pin && n.presentation !== 'schedule') return;
    anchor = el;
    pinned = pin;
    if (pin) el.setAttribute('aria-pressed', 'true');
    el.setAttribute('aria-describedby', id);
    const content = element('wv-preview-content');
    const schedule = n.presentation === 'schedule';
    if (n.presentation !== 'incoming' || !body) {
      if (schedule) content.append(element('wv-preview-time', '◷  ' + n.label));
      else content.append(element('wv-node-eyebrow', n.kind + ' · ' + graph.view.title));
      const title = schedule ? n.caption || n.schedule : n.label;
      if (title) content.append(element('wv-preview-title', title));
    }
    if (body) content.append(element('wv-preview-body', body));
    if (n.drill_to && n.presentation !== 'incoming') {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'wv-preview-link';
      const destination = element('wv-preview-destination', 'Open ' + n.label);
      if (n.caption && n.presentation === 'link') destination.append(element('wv-caption', n.caption));
      action.append(element('wv-preview-icon', '↗'), destination);
      action.onclick = () => {
        close();
        navigate(n);
      };
      content.append(action);
    }
    tip.setAttribute('role', content.querySelector('button') ? 'group' : 'tooltip');
    tip.replaceChildren(content);
    tip.hidden = false;
    position();
    const near = new Set([n.id]);
    for (const edge of graph.edges) {
      if (edge.from === n.id || edge.to === n.id) {
        near.add(edge.from).add(edge.to).add(edge.id);
      }
    }
    viewport.classList.add('wv-previewing');
    for (const item of viewport.querySelectorAll<HTMLElement>('[data-wv-node],[data-wv-edge],[data-wv-ball]')) {
      if (near.has(item.dataset.wvNode || item.dataset.wvEdge || item.dataset.wvBall!)) item.classList.add('wv-neighbor');
    }
  }

  const leave = () => {
    cancel();
    if (!pinned) timer = window.setTimeout(() => {
      if (!tip.contains(getSelection()?.anchorNode ?? null) || getSelection()?.isCollapsed) close();
    }, 180);
  };
  const node = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-wv-node]');
  viewport.onpointerover = e => {
    if (pinned || e.pointerType === 'touch' || e.buttons) return;
    const el = node(e);
    if (!el) return;
    cancel();
    if (el !== anchor) timer = window.setTimeout(() => show(el), 140);
  };
  viewport.onpointerout = e => {
    if (node(e)) leave();
  };
  tip.onpointerenter = cancel;
  tip.onpointerleave = leave;
  tip.onwheel = e => e.stopPropagation();
  tip.onclick = e => e.stopPropagation();
  viewport.addEventListener('focusin', e => {
    const el = node(e);
    if (el && el !== anchor && el.matches(':focus-visible')) show(el);
    if (tip.contains(e.target as Node)) cancel();
  });
  viewport.addEventListener('focusout', leave);
  const onKey = (e: KeyboardEvent) => {
    if (!anchor) return;
    if (e.key === 'Escape') {
      if (tip.contains(e.target as Node)) anchor.focus();
      close();
      e.stopPropagation();
    } else if (e.key === 'Tab' && !e.shiftKey && e.target === anchor && tip.querySelector('button')) {
      e.preventDefault();
      tip.querySelector('button')!.focus();
    }
  };
  document.addEventListener('keydown', onKey, true);
  const outside = (e: PointerEvent) => {
    if (tip.contains(e.target as Node)) cancel();
    else if (!anchor?.contains(e.target as Node)) close();
  };
  document.addEventListener('pointerdown', outside);
  return {
    close, position,
    pinnedId: () => pinned && anchor?.dataset.wvNode,
    pin: (el: HTMLElement) => pinned && el === anchor ? close() : show(el, true),
    destroy() {
      close();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', outside);
    },
  };
}
