import { clampScale, zoomAboutPoint } from '../core/camera.ts';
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
  onFit: () => void;
  onSelect: (nodeId: string | null) => void;
  onActivateNode: (nodeId: string) => void;
  onEscape: () => void;
  onToggleIntersections: () => void;
  onToggleTrace: () => void;
  onLongPress?: (nodeId: string) => void;
}

export interface GestureController {
  setGuardedActive(active: boolean): void;
  isGuardedActive(): boolean;
  destroy(): void;
}

export function attachGestures(opts: GestureOptions): GestureController {
  const { viewport, stage } = opts;
  let guardedActive = opts.mode === 'full';
  let settleTimer: number | null = null;

  const markGesturing = () => {
    stage.setAttribute('data-gesturing', 'true');
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      stage.removeAttribute('data-gesturing');
      settleTimer = null;
    }, 120);
  };

  const syncGuardedAttr = () => {
    if (opts.mode === 'guarded') {
      viewport.setAttribute('data-guarded', 'true');
      viewport.setAttribute('data-active', guardedActive ? 'true' : 'false');
    } else {
      viewport.removeAttribute('data-guarded');
      viewport.removeAttribute('data-active');
    }
  };
  syncGuardedAttr();

  const isInteractive = () => opts.mode === 'full' || (opts.mode === 'guarded' && guardedActive);

  // Wheel zoom about pointer
  const onWheel = (e: WheelEvent) => {
    if (opts.mode === 'static') return;
    if (opts.mode === 'guarded' && !guardedActive && !e.ctrlKey && !e.metaKey) {
      // Allow host page to scroll normally without scroll trap
      return;
    }
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 400;
    const next = zoomAboutPoint(opts.getCamera(), pt, dy, opts.getBounds());
    markGesturing();
    opts.onCameraChange(next);
  };

  // Pointer drag pan + pinch zoom + long press
  const activePointers = new Map<number, { x: number; y: number }>();
  let dragStart: { x: number; y: number; tx: number; ty: number; moved: boolean } | null = null;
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

  const onPointerDown = (e: PointerEvent) => {
    if (opts.mode === 'static') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    // Ignore clicks on Inspector or toolbar controls inside viewport
    if (target?.closest('.wv-preview, .wv-inspector, .wv-example-bar, .wv-guard-badge')) return;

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

    if (opts.mode === 'guarded' && !guardedActive) {
      if (e.pointerType === 'mouse') {
        guardedActive = true;
        syncGuardedAttr();
      } else if (activePointers.size === 0) {
        // 1-finger touch on guarded canvas scrolls page; 2-finger pinch activates
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
    }

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      clearLongPress();
      guardedActive = true;
      syncGuardedAttr();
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

    if (activePointers.size === 1 && isInteractive()) {
      const cam = opts.getCamera();
      dragStart = { x: e.clientX, y: e.clientY, tx: cam.tx, ty: cam.ty, moved: false };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2 && pinchStart) {
      e.preventDefault();
      const [p1, p2] = Array.from(activePointers.values());
      const rect = viewport.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2 - rect.left;
      const midY = (p1.y + p2.y) / 2 - rect.top;

      const scaleFactor = dist / pinchStart.dist;
      const nextScale = clampScale(pinchStart.cam.scale * scaleFactor, opts.getBounds());
      const ratio = nextScale / pinchStart.cam.scale;
      const tx = midX - (pinchStart.midX - pinchStart.cam.tx) * ratio;
      const ty = midY - (pinchStart.midY - pinchStart.cam.ty) * ratio;
      markGesturing();
      opts.onCameraChange({ tx, ty, scale: nextScale });
      return;
    }

    if (dragStart && activePointers.size === 1 && isInteractive()) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (!dragStart.moved && Math.hypot(dx, dy) < 4) return;
      if (!dragStart.moved) {
        dragStart.moved = true;
        clearLongPress();
        viewport.setAttribute('data-dragging', 'true');
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
      }
      e.preventDefault();
      markGesturing();
      opts.onCameraChange({
        tx: dragStart.tx + dx,
        ty: dragStart.ty + dy,
        scale: opts.getCamera().scale,
      });
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    clearLongPress();
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchStart = null;
    if (dragStart) {
      const wasDrag = dragStart.moved;
      dragStart = null;
      viewport.removeAttribute('data-dragging');
      if (wasDrag) {
        // Suppress immediate click event fired after pan drag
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
    opts.onFit();
  };

  // Prevent Safari / iOS WebView page pinch zoom from fighting canvas pinch
  const onGestureStart = (e: Event) => {
    if (opts.mode !== 'static') e.preventDefault();
  };

  // Outside click releases guarded capture
  const onDocPointerDown = (e: PointerEvent) => {
    if (opts.mode === 'guarded' && guardedActive) {
      if (!viewport.contains(e.target as Node)) {
        guardedActive = false;
        syncGuardedAttr();
      }
    }
  };

  // Keyboard navigation
  const onKeyDown = (e: KeyboardEvent) => {
    if (opts.mode === 'static') return;
    const active = document.activeElement as HTMLElement | null;
    if (active?.closest('.wv-preview')) return;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

    if (e.key === 'Escape') {
      if (opts.mode === 'guarded' && guardedActive && !opts.getSelectedId()) {
        guardedActive = false;
        syncGuardedAttr();
        return;
      }
      opts.onEscape();
      return;
    }

    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const next = zoomAboutPoint(
        opts.getCamera(),
        { x: rect.width / 2, y: rect.height / 2 },
        -120,
        opts.getBounds()
      );
      opts.onCameraChange(next);
      return;
    }

    if (e.key === '-') {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const next = zoomAboutPoint(
        opts.getCamera(),
        { x: rect.width / 2, y: rect.height / 2 },
        120,
        opts.getBounds()
      );
      opts.onCameraChange(next);
      return;
    }

    if (e.key === '0') {
      e.preventDefault();
      opts.onFit();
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

      // Prefer connected neighbor in arrow direction, fallback to nearest spatial node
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
          const perp = Math.abs(dx * dirY - dy * dirX);
          const score = dot + perp * 2.2;
          if (score < bestScore) {
            bestScore = score;
            bestId = cand.id;
          }
        }
        return bestId;
      };

      const connectedNodes = scene.nodes.filter((n) => connectedIds.has(n.id));
      const nextId = pickBest(connectedNodes) ?? pickBest(scene.nodes);
      if (nextId) opts.onSelect(nextId);
    }
  };

  viewport.addEventListener('wheel', onWheel, { passive: false });
  viewport.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  viewport.addEventListener('dblclick', onDoubleClick);
  viewport.addEventListener('gesturestart', onGestureStart);
  viewport.addEventListener('keydown', onKeyDown);
  document.addEventListener('pointerdown', onDocPointerDown);

  return {
    setGuardedActive(active: boolean) {
      guardedActive = active;
      syncGuardedAttr();
    },
    isGuardedActive() {
      return guardedActive;
    },
    destroy() {
      clearLongPress();
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      viewport.removeEventListener('dblclick', onDoubleClick);
      viewport.removeEventListener('gesturestart', onGestureStart);
      viewport.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onDocPointerDown);
    },
  };
}
