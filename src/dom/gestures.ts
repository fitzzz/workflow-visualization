import {
  clampCameraPan,
  clampScale,
  stepZoomScale,
  zoomAboutPoint,
  zoomToScaleAboutPoint,
} from '../core/camera.ts';
import type { CameraState, LayoutScene } from '../schema/types.ts';

export interface GestureOptions {
  viewport: HTMLElement;
  stage: HTMLElement;
  mode: 'full' | 'guarded' | 'static';
  wheelMode: 'zoom' | 'auto';
  getCamera: () => CameraState;
  getBounds: () => { minScale: number; maxScale: number };
  getScene: () => LayoutScene | null;
  getSelectedId: () => string | null;
  onCameraChange: (next: CameraState) => void;
  onDragStart?: () => void;
  onFit: () => void;
  onResetZoom: () => void;
  onSelect: (nodeId: string | null) => void;
  onActivateNode: (nodeId: string) => void;
  onEscape: () => void;
  onToggleIntersections: () => void;
  onToggleTrace: () => void;
  onLongPress?: (nodeId: string) => void;
}

export interface GestureController {
  destroy(): void;
}

export function attachGestures(opts: GestureOptions): GestureController {
  const { viewport, stage } = opts;
  let settleTimer: number | null = null;

  const markGesturing = () => {
    stage.setAttribute('data-gesturing', 'true');
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      stage.removeAttribute('data-gesturing');
      settleTimer = null;
    }, 120);
  };

  const normDelta = (v: number, mode: number) => (mode === 1 ? v * 16 : mode === 2 ? v * 400 : v);

  // Wheel: pinch/Ctrl+wheel zooms, horizontal/Shift+wheel pans overflow, plain vertical wheel
  // zooms in full mode or pans vertical overflow in guarded/auto mode without trapping page scroll.
  const onWheel = (e: WheelEvent) => {
    if (opts.mode === 'static') return;
    const rect = viewport.getBoundingClientRect();
    const dx = normDelta(e.deltaX, e.deltaMode);
    const dy = normDelta(e.deltaY, e.deltaMode);

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      markGesturing();
      opts.onCameraChange(zoomAboutPoint(opts.getCamera(), pt, dy, opts.getBounds()));
      return;
    }

    const scene = opts.getScene();
    const horizontalIntent = e.shiftKey || (Math.abs(dx) > 0 && Math.abs(dx) >= Math.abs(dy) * 0.5);
    if (horizontalIntent && scene) {
      const panX = e.shiftKey && dx === 0 ? dy : dx;
      const panY = e.shiftKey ? 0 : dy;
      const cur = opts.getCamera();
      const next = clampCameraPan({ tx: cur.tx - panX, ty: cur.ty - panY, scale: cur.scale }, scene, rect);
      if (Math.abs(next.tx - cur.tx) > 0.25 || Math.abs(next.ty - cur.ty) > 0.25) {
        e.preventDefault();
        markGesturing();
        opts.onCameraChange(next);
      }
      return;
    }

    if (opts.mode === 'full' && opts.wheelMode === 'zoom') {
      e.preventDefault();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      markGesturing();
      opts.onCameraChange(zoomAboutPoint(opts.getCamera(), pt, dy, opts.getBounds()));
      return;
    }

    // Embedded/auto vertical wheel: pan only when the diagram itself overflows vertically and can still scroll.
    if (scene && scene.bounds.height * opts.getCamera().scale > rect.height - 24) {
      const cur = opts.getCamera();
      const pad = 24;
      const minTy = rect.height - pad - scene.bounds.maxY * cur.scale;
      const maxTy = pad - scene.bounds.minY * cur.scale;
      const nextTy = Math.max(minTy, Math.min(maxTy, cur.ty - dy));
      if (Math.abs(nextTy - cur.ty) > 0.25) {
        e.preventDefault();
        markGesturing();
        opts.onCameraChange({ tx: cur.tx, ty: nextTy, scale: cur.scale });
      }
    }
  };

  // Direct pointer drag pan + 2-finger pinch zoom + long press (zero Explore gate)
  const activePointers = new Map<number, { x: number; y: number; type: string }>();
  let dragStart: { id: number; x: number; y: number; tx: number; ty: number; moved: boolean } | null = null;
  let pinchStart: { dist: number; midX: number; midY: number; cam: CameraState } | null = null;
  let longPressTimer: number | null = null;
  let longPressNodeId: string | null = null;

  const clearLongPress = () => {
    if (longPressTimer !== null) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressNodeId = null;
  };

  const resetPointers = () => {
    clearLongPress();
    activePointers.clear();
    dragStart = null;
    pinchStart = null;
    viewport.removeAttribute('data-dragging');
  };

  const clearSelection = () => {
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
    if (sel && !sel.isCollapsed) sel.removeAllRanges();
  };

  const onSelectStart = (e: Event) => {
    // Chromium starts text selection on the text node inside the description.
    const target = e.target as Node;
    const el = target instanceof Element ? target : target.parentElement;
    if (!el?.closest('.wv-preview, .wv-inspector')) e.preventDefault();
  };

  const onDragStart = (e: Event) => {
    e.preventDefault();
  };

  const onPointerDown = (e: PointerEvent) => {
    if (opts.mode === 'static') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest('.wv-preview, .wv-inspector, .wv-example-bar')) return;

    // Prevent browser text selection and document comment popups while dragging the canvas or cards.
    if (e.pointerType === 'mouse') {
      e.preventDefault();
      // Drop any stale mouse pointer entries if a previous pointerup was missed off-window.
      for (const [id, p] of activePointers) {
        if (p.type === 'mouse') activePointers.delete(id);
      }
    }

    const nodeEl = target?.closest<HTMLElement>('[data-wv-node]');
    if (nodeEl && opts.onLongPress) {
      const nId = nodeEl.getAttribute('data-wv-node');
      if (nId) {
        longPressNodeId = nId;
        longPressTimer = window.setTimeout(() => {
          if (longPressNodeId) opts.onLongPress?.(longPressNodeId);
          longPressTimer = null;
        }, 520);
      }
    }

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });

    if (activePointers.size === 2) {
      clearLongPress();
      const [p1, p2] = Array.from(activePointers.values());
      const rect = viewport.getBoundingClientRect();
      pinchStart = {
        dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        midX: (p1.x + p2.x) / 2 - rect.left,
        midY: (p1.y + p2.y) / 2 - rect.top,
        cam: { ...opts.getCamera() },
      };
      dragStart = null;
      return;
    }

    if (activePointers.size === 1) {
      const cam = opts.getCamera();
      dragStart = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: cam.tx, ty: cam.ty, moved: false };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!activePointers.has(e.pointerId)) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      resetPointers();
      return;
    }
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });

    if (activePointers.size === 2 && pinchStart) {
      e.preventDefault();
      const [p1, p2] = Array.from(activePointers.values());
      const rect = viewport.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2 - rect.left;
      const midY = (p1.y + p2.y) / 2 - rect.top;

      const nextScale = clampScale(pinchStart.cam.scale * (dist / pinchStart.dist), opts.getBounds());
      const ratio = nextScale / pinchStart.cam.scale;
      markGesturing();
      opts.onCameraChange({
        tx: midX - (pinchStart.midX - pinchStart.cam.tx) * ratio,
        ty: midY - (pinchStart.midY - pinchStart.cam.ty) * ratio,
        scale: nextScale,
      });
      return;
    }

    if (dragStart && dragStart.id === e.pointerId && activePointers.size === 1) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (!dragStart.moved && Math.hypot(dx, dy) < 4) return;
      if (!dragStart.moved) {
        dragStart.moved = true;
        clearLongPress();
        clearSelection();
        opts.onDragStart?.();
        viewport.setAttribute('data-dragging', 'true');
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
      }
      e.preventDefault();
      markGesturing();
      const next = { tx: dragStart.tx + dx, ty: dragStart.ty + dy, scale: opts.getCamera().scale };
      const scene = opts.getScene();
      opts.onCameraChange(scene ? clampCameraPan(next, scene, viewport.getBoundingClientRect()) : next);
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    clearLongPress();
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchStart = null;
    if (dragStart && dragStart.id === e.pointerId) {
      const wasDrag = dragStart.moved;
      dragStart = null;
      viewport.removeAttribute('data-dragging');
      if (wasDrag) {
        clearSelection();
        const suppress = (ce: MouseEvent) => {
          ce.stopPropagation();
          ce.preventDefault();
        };
        viewport.addEventListener('click', suppress, { capture: true, once: true });
        window.setTimeout(() => viewport.removeEventListener('click', suppress, { capture: true }), 40);
      }
    }
  };

  const onDoubleClick = (e: MouseEvent) => {
    if (opts.mode === 'static') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-wv-node], .wv-preview, .wv-inspector, .wv-example-bar, button')) return;
    opts.onResetZoom();
  };

  const onGestureStart = (e: Event) => {
    if (opts.mode !== 'static') e.preventDefault();
  };

  // Keyboard navigation
  const onKeyDown = (e: KeyboardEvent) => {
    if (opts.mode === 'static') return;
    const active = document.activeElement as HTMLElement | null;
    if (active?.closest('.wv-preview')) return;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

    if (e.key === 'Escape') {
      opts.onEscape();
      return;
    }

    if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const bounds = opts.getBounds();
      const cam = opts.getCamera();
      const nextScale = stepZoomScale(cam.scale, e.key === '-' ? -1 : 1, bounds);
      opts.onCameraChange(zoomToScaleAboutPoint(cam, { x: rect.width / 2, y: rect.height / 2 }, nextScale, bounds));
      return;
    }

    if (e.key === '0') {
      e.preventDefault();
      opts.onResetZoom();
      return;
    }

    if (e.key === 'i' || e.key === 'I') {
      opts.onToggleIntersections();
      return;
    }

    if (e.key === 't' || e.key === 'T') {
      opts.onToggleTrace();
      return;
    }

    if (e.key === 'Enter') {
      const sel = opts.getSelectedId();
      if (sel) {
        e.preventDefault();
        opts.onActivateNode(sel);
      }
      return;
    }

    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      const scene = opts.getScene();
      if (!scene || scene.nodes.length === 0) return;
      e.preventDefault();
      const curId = opts.getSelectedId();
      if (!curId) {
        opts.onSelect(scene.nodes[0].id);
        return;
      }
      const cur = scene.nodes.find((n) => n.id === curId);
      if (!cur) return;

      const dirX = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const dirY = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      const connectedIds = new Set<string>();
      for (const edge of scene.edges) {
        if (edge.from === cur.id) connectedIds.add(edge.to);
        if (edge.to === cur.id) connectedIds.add(edge.from);
      }
      const pickBest = (candidates: typeof scene.nodes) => {
        let bestId: string | null = null;
        let bestScore = Infinity;
        for (const cand of candidates) {
          if (cand.id === cur.id) continue;
          const dx = cand.cx - cur.cx;
          const dy = cand.cy - cur.cy;
          const dot = dx * dirX + dy * dirY;
          if (dot <= 8) continue;
          const score = dot + Math.abs(dx * dirY - dy * dirX) * 2.2;
          if (score < bestScore) {
            bestScore = score;
            bestId = cand.id;
          }
        }
        return bestId;
      };
      const nextId = pickBest(scene.nodes.filter((n) => connectedIds.has(n.id))) ?? pickBest(scene.nodes);
      if (nextId) opts.onSelect(nextId);
    }
  };

  viewport.addEventListener('wheel', onWheel, { passive: false });
  viewport.addEventListener('pointerdown', onPointerDown);
  viewport.addEventListener('selectstart', onSelectStart);
  viewport.addEventListener('dragstart', onDragStart);
  viewport.addEventListener('lostpointercapture', resetPointers);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', resetPointers);
  window.addEventListener('blur', resetPointers);
  viewport.addEventListener('dblclick', onDoubleClick);
  viewport.addEventListener('gesturestart', onGestureStart);
  viewport.addEventListener('keydown', onKeyDown);

  return {
    destroy() {
      resetPointers();
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('selectstart', onSelectStart);
      viewport.removeEventListener('dragstart', onDragStart);
      viewport.removeEventListener('lostpointercapture', resetPointers);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', resetPointers);
      window.removeEventListener('blur', resetPointers);
      viewport.removeEventListener('dblclick', onDoubleClick);
      viewport.removeEventListener('gesturestart', onGestureStart);
      viewport.removeEventListener('keydown', onKeyDown);
    },
  };
}
