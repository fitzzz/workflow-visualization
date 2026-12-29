import { hasDrillTarget } from '../core/text.ts';
import type { LayoutScene, LiveState, MountOptions, WorkflowNodeV1 } from '../schema/types.ts';
import { element, renderDetails } from './painter.ts';

// A sibling of the transformed stage, so text and hit targets stay at native size.
export function attachPreview(
  viewport: HTMLElement,
  scene: () => LayoutScene | null,
  navigate: (node: WorkflowNodeV1) => void,
  id: string,
  options: MountOptions,
  getLive: () => LiveState | undefined,
  prepare: (id: string) => HTMLElement | null,
  select: (node: WorkflowNodeV1 | null) => void,
) {
  const tip = element('wv-preview');
  tip.id = id;
  tip.hidden = true;
  viewport.append(tip);
  let anchor: HTMLElement | null = null;
  let pinned = false;
  let timer = 0;
  const cancel = () => clearTimeout(timer);
  const close = (notify = true) => {
    cancel();
    if (!anchor) return;
    const wasPinned = pinned;
    if (pinned) {
      anchor.setAttribute('aria-pressed', 'false');
      anchor.removeAttribute('data-selected');
    }
    anchor.removeAttribute('aria-describedby');
    tip.hidden = true;
    tip.replaceChildren();
    viewport.classList.remove('wv-previewing');
    viewport.querySelectorAll('.wv-neighbor').forEach(el => el.classList.remove('wv-neighbor'));
    anchor = null;
    pinned = false;
    if (wasPinned && notify) select(null);
  };

  function position() {
    if (!anchor) return;
    const box = anchor.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    const left = box.left - v.left + (box.width - tip.offsetWidth) / 2;
    const above = Math.floor(box.top - v.top);
    const below = Math.floor(v.bottom - box.bottom);
    // On short split canvases scroll the details, keeping the anchor clear.
    tip.style.maxHeight = Math.min(v.height, Math.max(above, below)) + 'px';
    const y = above >= tip.offsetHeight ? above - tip.offsetHeight : box.bottom - v.top;
    tip.style.left = Math.max(8, Math.min(left, v.width - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(0, Math.min(y, v.height - tip.offsetHeight)) + 'px';
  }

  function show(id: string, pin = false, refresh = false) {
    close(!refresh);
    const el = prepare(id);
    const graph = scene();
    const n = graph?.nodes.find(p => p.id === id)?.node;
    if (!el || !graph || !n) return;
    anchor = el;
    pinned = pin;
    if (pin) {
      el.setAttribute('aria-pressed', 'true');
      el.setAttribute('data-selected', 'true');
    }
    el.setAttribute('aria-describedby', tip.id);
    const content = element('wv-preview-content');
    const body = n.detail?.summary || n.summary;
    if (n.presentation === 'incoming' && body) {
      content.append(element('wv-preview-body', body));
    } else {
      const schedule = n.presentation === 'schedule';
      const live = getLive()?.nodes?.[id];
      const status = live?.status === 'ok' && n.badges?.length ? undefined : live?.status;
      const meta = new Set([n.kind, graph.view.title, ...(n.badges ?? []), live?.badge || status,
        n.notify, n.standby && 'Standby', n.schedule].filter(Boolean));
      content.append(schedule ? element('wv-preview-time', '◷  ' + n.label) :
        element('wv-node-eyebrow', [...meta].join(' · ')));
      const title = schedule ? n.caption || n.schedule : n.label;
      if (title) content.append(element('wv-preview-title', title));
      renderDetails(content, n.summary, n.detail, options, n);
    }
    if (hasDrillTarget(n) && n.presentation !== 'incoming') {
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
    for (const item of viewport.querySelectorAll<HTMLElement>('[data-wv-node],[data-wv-edge],[data-wv-ball],[data-wv-pill]')) {
      if (near.has(item.dataset.wvNode || item.dataset.wvEdge || item.dataset.wvBall || item.dataset.wvPill!)) item.classList.add('wv-neighbor');
    }
    if (pin && !refresh) select(n);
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
    if (el !== anchor) timer = window.setTimeout(() => show(el.dataset.wvNode!), 140);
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
    if (el && el !== anchor && el.matches(':focus-visible')) show(el.dataset.wvNode!);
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
    pin: (id: string, toggle = true) => {
      if (pinned && id === anchor?.dataset.wvNode) {
        if (toggle) close();
      } else show(id, true);
    },
    restore: (id: string) => show(id, true, true),
    destroy() {
      close(false);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', outside);
    },
  };
}
