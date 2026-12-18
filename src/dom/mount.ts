import {
  centerCameraOnPoint,
  computeCameraFit,
  getZoomBounds,
  zoomAboutPoint,
} from '../core/camera.ts';
import { composeCatalog, computeTraceHighlight, layoutView } from '../core/layout.ts';
import { reportScene } from '../core/router.ts';
import type {
  CameraState,
  LayoutScene,
  LiveState,
  MountOptions,
  NavCrumb,
  PanelSlotHandle,
  PlacedNode,
  SizeClass,
  WorkflowCatalog,
  WorkflowDocumentV1,
  WorkflowStripItemV1,
  WorkflowStripV1,
  WorkflowViewerController,
} from '../schema/types.ts';
import { attachPreview } from './preview.ts';
import { attachGestures } from './gestures.ts';
import {
  type InspectorPayload,
  paintWorld,
  renderBottomRail,
  renderInspector,
  renderToolbar,
} from './painter.ts';
import {
  createFallbackPanelSlot,
  createSplitDivider,
  type SplitDividerHandle,
} from './split-view.ts';

let mountCounter = 0;

function computeSizeClass(width: number): SizeClass {
  if (width < 640) return 'compact';
  if (width >= 1600) return 'wide';
  return 'regular';
}

export function mountWorkflowViewer(
  container: HTMLElement,
  options: MountOptions
): WorkflowViewerController {
  const markerPrefix = `wv-${++mountCounter}`;
  const interaction = options.interaction ?? 'full';
  const wheelMode = options.wheelMode ?? 'zoom';
  const showToolbar = options.showToolbar !== false;
  const showBreadcrumbs = options.showBreadcrumbs !== false;
  const allowSplit = options.splitView !== false;

  let catalog: WorkflowCatalog = composeCatalog(
    options.catalog ?? (options.document ? [options.document] : [])
  );
  let activeDocId = options.initialDocId ?? catalog.order[0] ?? '';
  let activeDoc = catalog.docs.get(activeDocId);
  let activeViewId = options.initialViewId ?? activeDoc?.root_view ?? '';
  let liveState: LiveState | undefined = options.live;
  let theme: 'light' | 'dark' | 'auto' = options.theme ?? 'light';

  let sizeClass: SizeClass = computeSizeClass(container.clientWidth || 1024);
  let scene: LayoutScene | null = null;
  let camera: CameraState = { tx: 0, ty: 0, scale: 1 };
  let fitScale = 1;
  let showIntersections = true;
  let traceMode = false;
  let tracedNodeId: string | null = null;
  let selectedNodeId: string | null = null;
  let inspectorPayload: InspectorPayload | null = null;
  let activeSafetyItemId: string | null = null;
  let externalHighlightIds: Set<string> | null = null;
  let activeExampleId: string | null = null;
  let exampleStepIdx = 0;
  let panelExpanded = true;
  const visualCleanups: Array<() => void> = [];

  let navStack: NavCrumb[] = [];
  const initStack = () => {
    if (!activeDoc) return;
    const view = activeDoc.views[activeViewId];
    navStack = [{ docId: activeDoc.id, viewId: activeViewId, label: view?.title ?? activeDoc.title }];
  };
  initStack();

  // Build root DOM shell
  container.textContent = '';
  const root = document.createElement('div');
  root.className = 'wv-root';
  root.setAttribute('data-size', sizeClass);

  const applyTheme = () => {
    let resolved = theme;
    if (theme === 'auto') {
      resolved =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    }
    root.setAttribute('data-wv-theme', resolved);
  };
  applyTheme();

  const splitEl = document.createElement('div');
  splitEl.className = 'wv-split';

  const canvasPane = document.createElement('div');
  canvasPane.className = 'wv-canvas-pane';

  const toolbarEl = document.createElement('div');
  toolbarEl.className = 'wv-toolbar';
  if (!showToolbar) toolbarEl.style.display = 'none';
  canvasPane.appendChild(toolbarEl);

  const viewportEl = document.createElement('div');
  viewportEl.className = 'wv-viewport';
  viewportEl.setAttribute('tabindex', '0');
  viewportEl.setAttribute('role', 'region');

  const stageEl = document.createElement('div');
  stageEl.className = 'wv-stage';

  const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgLayer.setAttribute('class', 'wv-svg-layer');
  svgLayer.setAttribute('aria-hidden', 'true');
  stageEl.appendChild(svgLayer);

  const nodesLayer = document.createElement('div');
  nodesLayer.className = 'wv-nodes-layer';
  stageEl.appendChild(nodesLayer);

  const pillsLayer = document.createElement('div');
  pillsLayer.className = 'wv-pills-layer';
  stageEl.appendChild(pillsLayer);

  viewportEl.appendChild(stageEl);

  const exampleBarEl = document.createElement('div');
  exampleBarEl.className = 'wv-example-bar';
  exampleBarEl.style.display = 'none';
  viewportEl.appendChild(exampleBarEl);

  const inspectorEl = document.createElement('div');
  inspectorEl.className = 'wv-inspector';
  inspectorEl.style.display = 'none';
  inspectorEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  viewportEl.appendChild(inspectorEl);

  let guardBadgeEl: HTMLButtonElement | null = null;
  if (interaction === 'guarded') {
    guardBadgeEl = document.createElement('button');
    guardBadgeEl.type = 'button';
    guardBadgeEl.className = 'wv-guard-badge';
    guardBadgeEl.textContent = 'Explore canvas';
    viewportEl.appendChild(guardBadgeEl);
  }

  canvasPane.appendChild(viewportEl);

  const bottomRailEl = document.createElement('div');
  bottomRailEl.className = 'wv-bottom-rail';
  canvasPane.appendChild(bottomRailEl);

  splitEl.appendChild(canvasPane);

  const panelPane = document.createElement('div');
  panelPane.className = 'wv-panel-pane';
  panelPane.style.display = 'none';

  root.appendChild(splitEl);
  container.appendChild(root);

  let splitDivider: SplitDividerHandle | null = null;
  let panelHandle: PanelSlotHandle | null = null;

  const getActiveView = () => activeDoc?.views[activeViewId];

  const getEffectiveHighlight = (): { nodes: Set<string> | null; edges: Set<string> | null } => {
    if (activeExampleId && scene) {
      const ex = scene.view.examples?.find((e) => e.id === activeExampleId);
      if (ex && ex.batches.length > 0) {
        const activeNodes = new Set<string>();
        for (let i = 0; i <= Math.min(exampleStepIdx, ex.batches.length - 1); i++) {
          for (const id of ex.batches[i]) activeNodes.add(id);
        }
        return { nodes: activeNodes, edges: null };
      }
    }
    if (tracedNodeId && scene) {
      const tr = computeTraceHighlight(scene.view, tracedNodeId, 'both');
      return { nodes: tr.nodeIds, edges: tr.edgeIds };
    }
    if (externalHighlightIds && externalHighlightIds.size > 0) {
      return { nodes: externalHighlightIds, edges: null };
    }
    return { nodes: null, edges: null };
  };

  const applyCameraTransform = () => {
    stageEl.style.transform = `translate3d(${camera.tx.toFixed(2)}px, ${camera.ty.toFixed(2)}px, 0) scale(${camera.scale.toFixed(4)})`;
    // Keep the moving markers legible at the same screen size as the wire strokes.
    svgLayer.style.setProperty('--wv-ball-radius', `${3 / camera.scale}px`);
    preview.position();
    const readout = root.querySelector<HTMLElement>('[data-wv-zoom-readout]');
    if (readout) readout.textContent = `${Math.round(camera.scale * 100)}%`;
  };

  const fitCamera = () => {
    if (!scene) return;
    const rect = viewportEl.getBoundingClientRect();
    const w = rect.width || container.clientWidth || 960;
    const h = rect.height || container.clientHeight || 520;
    const fitted = computeCameraFit(scene, { width: w, height: h, topInset: 0, bottomInset: 0 }, sizeClass);
    fitScale = fitted.scale;
    camera = fitted;
    applyCameraTransform();
  };

  const updateExampleBar = () => {
    exampleBarEl.textContent = '';
    if (!activeExampleId || !scene) {
      exampleBarEl.style.display = 'none';
      return;
    }
    const ex = scene.view.examples?.find((e) => e.id === activeExampleId);
    if (!ex) {
      exampleBarEl.style.display = 'none';
      return;
    }
    exampleBarEl.style.display = 'inline-flex';

    const lbl = document.createElement('span');
    lbl.textContent = ex.label;
    const step = document.createElement('span');
    step.className = 'wv-example-step';
    step.textContent = `Step ${exampleStepIdx + 1}/${ex.batches.length}`;
    exampleBarEl.append(lbl, step);

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'wv-btn';
    prevBtn.textContent = 'Prev';
    prevBtn.disabled = exampleStepIdx <= 0;
    prevBtn.addEventListener('click', () => {
      if (exampleStepIdx > 0) {
        exampleStepIdx--;
        repaintOverlays();
      }
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'wv-btn wv-btn-primary';
    nextBtn.textContent = 'Next';
    nextBtn.disabled = exampleStepIdx >= ex.batches.length - 1;
    nextBtn.addEventListener('click', () => {
      if (exampleStepIdx < ex.batches.length - 1) {
        exampleStepIdx++;
        repaintOverlays();
      }
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'wv-btn';
    closeBtn.textContent = 'Done';
    closeBtn.addEventListener('click', () => {
      activeExampleId = null;
      exampleStepIdx = 0;
      repaintOverlays();
    });

    exampleBarEl.appendChild(prevBtn);
    exampleBarEl.appendChild(nextBtn);
    exampleBarEl.appendChild(closeBtn);
  };

  const syncPanelSlot = () => {
    const view = getActiveView();
    const shouldShow = !!(allowSplit && activeDoc && view?.panel && panelExpanded);

    if (!shouldShow) {
      splitEl.classList.remove('wv-split-active');
      canvasPane.style.height = '';
      if (splitDivider) {
        splitDivider.destroy();
        splitDivider.el.remove();
        splitDivider = null;
      }
      if (panelHandle) {
        panelHandle.destroy();
        panelHandle = null;
      }
      panelPane.style.display = 'none';
      if (panelPane.parentElement === splitEl) panelPane.remove();
      return;
    }

    const panel = view!.panel!;
    splitEl.classList.add('wv-split-active');
    panelPane.style.display = 'flex';
    if (!splitDivider) {
      const ratio = panel.default_canvas_ratio ?? (sizeClass === 'compact' ? 0.58 : 0.56);
      splitDivider = createSplitDivider(splitEl, canvasPane, ratio, () => {
        fitCamera();
      });
      splitEl.appendChild(splitDivider.el);
      splitEl.appendChild(panelPane);
    }

    if (!panelHandle) {
      const factory = options.slots?.renderPanel ?? createFallbackPanelSlot;
      panelHandle = factory({
        container: panelPane,
        doc: activeDoc!,
        view: view!,
        panel,
        live: liveState,
        selectedNodeId,
        onHighlight: (ids) => {
          externalHighlightIds = ids && ids.length > 0 ? new Set(ids) : null;
          repaintOverlays();
        },
        onAction: (evt) => {
          options.onAction?.(evt);
        },
      });
    } else {
      panelHandle.update({
        doc: activeDoc!,
        view: view!,
        panel,
        live: liveState,
        selectedNodeId,
      });
    }
  };

  const navigate = (node: PlacedNode['node']) => {
    const { target, view_id, focus_node_id } = node.drill_to!;
    const dest = catalog.resolveTarget(target, activeDocId);
    if (dest) {
      controller.setView(dest.docId, view_id ?? dest.viewId, {
        focusNodeId: focus_node_id ?? dest.focusNodeId, pushHistory: true,
      });
    } else options.onOpenRef?.({ ref: target, nodeId: node.id });
  };
  const preview = attachPreview(viewportEl, () => scene, navigate, markerPrefix + '-preview');

  const inspectNode = (pn: PlacedNode, el: HTMLElement | null) => {
    const { node } = pn;
    selectedNodeId = node.id;
    activeSafetyItemId = null;
    options.onSelect?.({ nodeId: node.id, node });
    inspectorPayload = {
      kind: 'node',
      title: node.label,
      subtitle: node.summary,
      node,
      placedNode: pn,
      anchorRect: el?.getBoundingClientRect(),
    };
    repaintOverlays();
    syncPanelSlot();
  };

  const handleNodeClick = (pn: PlacedNode, el: HTMLElement, inspectOnly = false) => {
    const node = pn.node;

    if (node.presentation === 'schedule') return preview.pin(el);
    preview.close();
    if (!inspectOnly && node.drill_to &&
        (node.presentation === 'link' || (scene?.view.layout === 'hub' && pn.id !== scene.view.center_node_id)) &&
        (options.onOpenRef || catalog.resolveTarget(node.drill_to.target, activeDocId))) {
      return navigate(node);
    }

    if (traceMode && !pn.isPortal) {
      tracedNodeId = tracedNodeId === node.id ? null : node.id;
      selectedNodeId = node.id;
      inspectorPayload = null;
      repaintOverlays();
      return;
    }

    inspectNode(pn, el);
  };

  const handleSafetyItemClick = (strip: WorkflowStripV1, item: WorkflowStripItemV1) => {
    if (activeSafetyItemId === item.id) {
      activeSafetyItemId = null;
      externalHighlightIds = null;
      inspectorPayload = null;
    } else {
      activeSafetyItemId = item.id;
      selectedNodeId = null;
      externalHighlightIds = item.targets?.length ? new Set(item.targets) : null;
      inspectorPayload = {
        kind: 'safety',
        title: item.label,
        subtitle: item.summary,
        badges: ['Safety Net'],
        safetyItem: item,
        strip,
      };
    }
    repaintOverlays();
  };

  const handleStripClick = (strip: WorkflowStripV1) => {
    selectedNodeId = null;
    activeSafetyItemId = null;
    inspectorPayload = {
      kind: 'strip',
      title: strip.label,
      subtitle: strip.summary,
      badges: [strip.kind, ...(strip.cadence ? [strip.cadence] : [])],
      strip,
    };
    repaintOverlays();
  };

  const repaintOverlays = () => {
    if (!scene || !activeDoc) return;
    preview.close();
    const eff = getEffectiveHighlight();

    paintWorld({
      tracing: !!(activeExampleId || tracedNodeId),
      scene,
      svgLayer,
      nodesLayer,
      pillsLayer,
      markerPrefix,
      live: liveState,
      selectedNodeId,
      highlightedNodeIds: eff.nodes,
      highlightedEdgeIds: eff.edges,
      getNodeAttributes: options.getNodeAttributes,
      renderNodeVisual: options.slots?.renderNodeVisual,
      onNodeClick: handleNodeClick,
      onStripClick: handleStripClick,
      visualCleanups,
    });

    if (showToolbar) {
      renderToolbar({
        toolbar: toolbarEl,
        doc: activeDoc,
        scene,
        stack: navStack,
        camera,
        showBreadcrumbs,
        showIntersections,
        traceActive: traceMode || tracedNodeId !== null,
        activeExampleId,
        hasSplitPanel: !!(allowSplit && scene.view.panel),
        panelExpanded,
        onCrumbClick: (idx) => {
          const crumb = navStack[idx];
          if (!crumb) return;
          navStack = navStack.slice(0, idx + 1);
          controller.setView(crumb.docId, crumb.viewId, { pushHistory: false });
        },
        onTabClick: (viewId) => {
          controller.setView(activeDocId, viewId, { pushHistory: false });
        },
        onZoomIn: () => controller.zoomBy(1.22),
        onZoomOut: () => controller.zoomBy(1 / 1.22),
        onFit: () => controller.fit(false),
        onToggleIntersections: () => {
          showIntersections = !showIntersections;
          rebuildScene(true);
        },
        onToggleTrace: () => {
          traceMode = !traceMode;
          if (!traceMode) tracedNodeId = null;
          repaintOverlays();
        },
        onPlayExample: (exId) => controller.playExample(exId),
        onTogglePanel: () => {
          panelExpanded = !panelExpanded;
          syncPanelSlot();
          fitCamera();
          repaintOverlays();
        },
        onPrint: () => {
          if (typeof window !== 'undefined' && window.print) window.print();
        },
      });
    }

    renderBottomRail({
      container: bottomRailEl,
      scene,
      showLegend: options.showLegend ?? !scene.nodes.some(({ node }) => node.presentation),
      activeSafetyItemId,
      onSafetyItemClick: handleSafetyItemClick,
    });

    renderInspector({
      container: inspectorEl,
      viewport: viewportEl,
      payload: inspectorPayload,
      live: liveState,
      doc: activeDoc,
      resolveRef: options.resolveRef,
      renderDetailExtras: options.slots?.renderDetailExtras,
      onClose: () => {
        selectedNodeId = null;
        activeSafetyItemId = null;
        inspectorPayload = null;
        externalHighlightIds = null;
        options.onSelect?.({ nodeId: null, node: null });
        repaintOverlays();
        syncPanelSlot();
      },
      onDrill: navigate,
      onTrace: (nId) => {
        controller.traceOutcome(tracedNodeId === nId ? null : nId);
      },
      onOpenRef: (ref, nId) => {
        options.onOpenRef?.({ ref, nodeId: nId });
      },
    });

    updateExampleBar();
  };

  const rebuildScene = (shouldFit: boolean, focusNodeId?: string) => {
    const view = getActiveView();
    if (!activeDoc || !view) return;

    viewportEl.setAttribute('aria-label', view.summary ?? activeDoc.subtitle ?? view.title);
    const width = container.clientWidth || 1024;
    sizeClass = computeSizeClass(width);
    root.setAttribute('data-size', sizeClass);

    // Replay the entrance on navigation only. Pan, resize and live updates stay still.
    if (scene && scene.view !== view) {
      for (const animation of stageEl.getAnimations?.() ?? []) {
        if (animation instanceof CSSAnimation && animation.animationName === 'wv-arrive') {
          animation.currentTime = 0;
          animation.play();
        }
      }
    }

    scene = layoutView(view, {
      sizeClass,
      containerWidth: width,
      showIntersections,
    });

    // Destroy and recreate panel handle when view changes so panel state resets cleanly
    if (panelHandle) {
      panelHandle.destroy();
      panelHandle = null;
    }
    if (splitDivider) {
      splitDivider.destroy();
      splitDivider.el.remove();
      splitDivider = null;
    }
    syncPanelSlot();

    repaintOverlays();

    if (focusNodeId) {
      fitCamera();
      controller.centerOn(focusNodeId, false);
    } else if (shouldFit) {
      fitCamera();
    } else {
      applyCameraTransform();
    }
  };

  // Click empty viewport background closes Inspector
  viewportEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-wv-node], .wv-guard-box, .wv-world-strip, .wv-inspector, .wv-example-bar, .wv-guard-badge')) {
      return;
    }
    if (inspectorPayload || selectedNodeId || tracedNodeId) {
      selectedNodeId = null;
      activeSafetyItemId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      externalHighlightIds = null;
      options.onSelect?.({ nodeId: null, node: null });
      repaintOverlays();
      syncPanelSlot();
    }
  });

  const gestures = attachGestures({
    viewport: viewportEl,
    stage: stageEl,
    mode: interaction,
    wheelMode,
    getCamera: () => camera,
    getBounds: () => getZoomBounds(fitScale),
    getScene: () => scene,
    getSelectedId: () => selectedNodeId,
    onCameraChange: (next) => {
      camera = next;
      applyCameraTransform();
    },
    onFit: () => fitCamera(),
    onSelect: (nodeId) => controller.select(nodeId),
    onActivateNode: (nodeId) => {
      const pn = scene?.nodes.find((n) => n.id === nodeId);
      if (!pn) return;
      if (pn.node.drill_to) {
        navigate(pn.node);
      } else {
        const el = nodesLayer.querySelector<HTMLElement>(`[data-wv-node="${CSS.escape(nodeId)}"]`);
        if (el) handleNodeClick(pn, el);
      }
    },
    onEscape: () => {
      if (inspectorPayload || selectedNodeId || activeExampleId || tracedNodeId) {
        selectedNodeId = null;
        activeSafetyItemId = null;
        inspectorPayload = null;
        activeExampleId = null;
        tracedNodeId = null;
        externalHighlightIds = null;
        repaintOverlays();
        syncPanelSlot();
        return;
      }
      controller.goBack();
    },
    onToggleIntersections: () => {
      if (scene?.view.intersections?.length) {
        showIntersections = !showIntersections;
        rebuildScene(true);
      }
    },
    onToggleTrace: () => {
      if (scene?.view.layout === 'flow') {
        traceMode = !traceMode;
        if (!traceMode) tracedNodeId = null;
        repaintOverlays();
      }
    },
    onLongPress: options.onNodeLongPress
      ? (nodeId) => {
          const pn = scene?.nodes.find((n) => n.id === nodeId);
          if (!pn) return;
          const attrs = options.getNodeAttributes?.(pn.node) ?? {};
          options.onNodeLongPress?.({
            nodeId,
            anchor: attrs['data-note-anchor'] ?? `diagram:${nodeId}`,
            label: attrs['data-note-label'] ?? pn.node.label,
          });
        }
      : undefined,
  });

  if (guardBadgeEl) {
    guardBadgeEl.addEventListener('click', () => {
      const next = !gestures.isGuardedActive();
      gestures.setGuardedActive(next);
      guardBadgeEl!.textContent = next ? 'Interactive (Esc to release)' : 'Explore canvas';
    });
  }

  let resizeTimer: number | null = null;
  let lastWidth = container.clientWidth || 0;
  let lastHeight = container.clientHeight || 0;
  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const w = container.clientWidth;
          const h = container.clientHeight;
          if (Math.abs(w - lastWidth) < 2 && Math.abs(h - lastHeight) < 2) return;
          const nextClass = computeSizeClass(w || 1024);
          lastWidth = w;
          lastHeight = h;
          if (resizeTimer !== null) window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => {
            if (nextClass !== sizeClass) {
              rebuildScene(true);
            } else {
              fitCamera();
            }
          }, 40);
        })
      : null;
  resizeObserver?.observe(container);

  const controller: WorkflowViewerController = {
    setDocument(doc, viewId) {
      catalog = composeCatalog([doc]);
      activeDocId = doc.id;
      activeDoc = doc;
      activeViewId = viewId ?? doc.root_view;
      selectedNodeId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      activeExampleId = null;
      externalHighlightIds = null;
      initStack();
      rebuildScene(true);
    },

    setCatalog(docs, initialDocId, initialViewId) {
      catalog = composeCatalog(docs);
      activeDocId = initialDocId ?? catalog.order[0] ?? '';
      activeDoc = catalog.docs.get(activeDocId);
      activeViewId = initialViewId ?? activeDoc?.root_view ?? '';
      selectedNodeId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      activeExampleId = null;
      externalHighlightIds = null;
      initStack();
      rebuildScene(true);
    },

    setView(docId, viewId, opts) {
      const nextDoc = catalog.docs.get(docId);
      if (!nextDoc) return;
      const nextViewId = viewId ?? nextDoc.root_view;
      const nextView = nextDoc.views[nextViewId];
      if (!nextView) return;

      activeDocId = nextDoc.id;
      activeDoc = nextDoc;
      activeViewId = nextViewId;
      selectedNodeId = null;
      inspectorPayload = null;
      activeSafetyItemId = null;
      tracedNodeId = null;
      traceMode = false;
      activeExampleId = null;
      exampleStepIdx = 0;
      externalHighlightIds = null;
      panelExpanded = true;

      if (opts?.pushHistory !== false) {
        const existingIdx = navStack.findIndex((c) => c.docId === docId && c.viewId === nextViewId);
        if (existingIdx >= 0) {
          navStack = navStack.slice(0, existingIdx + 1);
        } else {
          navStack = [...navStack, { docId: nextDoc.id, viewId: nextViewId, label: nextView.title }];
        }
      } else if (navStack.length === 0) {
        initStack();
      } else {
        navStack[navStack.length - 1] = {
          docId: nextDoc.id,
          viewId: nextViewId,
          label: nextView.title,
        };
      }

      rebuildScene(true, opts?.focusNodeId);
      options.onNavigate?.({
        docId: nextDoc.id,
        viewId: nextViewId,
        focusNodeId: opts?.focusNodeId,
        stack: [...navStack],
      });
    },

    goBack() {
      if (navStack.length <= 1) return false;
      navStack = navStack.slice(0, -1);
      const prev = navStack[navStack.length - 1];
      controller.setView(prev.docId, prev.viewId, { pushHistory: false });
      return true;
    },

    setLive(nextLive) {
      liveState = nextLive;
      // The live repaint replaces the button, but a pinned schedule stays open.
      const id = preview.pinnedId();
      repaintOverlays();
      if (id) preview.pin(nodesLayer.querySelector<HTMLElement>(`[data-wv-node="${CSS.escape(id)}"]`)!);
      syncPanelSlot();
    },

    setTheme(nextTheme) {
      theme = nextTheme;
      applyTheme();
    },

    select(nodeId) {
      if (!nodeId || !scene) {
        selectedNodeId = null;
        inspectorPayload = null;
        options.onSelect?.({ nodeId: null, node: null });
        repaintOverlays();
        syncPanelSlot();
        return;
      }
      const pn = scene.nodes.find((n) => n.id === nodeId);
      if (!pn) return;
      const el = nodesLayer.querySelector<HTMLElement>(`[data-wv-node="${CSS.escape(nodeId)}"]`);
      inspectNode(pn, el);
    },

    centerOn(nodeId) {
      if (!scene) return;
      const pn = scene.nodes.find((n) => n.id === nodeId);
      if (!pn) return;
      const rect = viewportEl.getBoundingClientRect();
      camera = centerCameraOnPoint(
        { x: pn.cx, y: pn.cy },
        camera.scale,
        { width: rect.width || 960, height: rect.height || 520 }
      );
      applyCameraTransform();
    },

    fit() {
      fitCamera();
    },

    zoomBy(factor) {
      const rect = viewportEl.getBoundingClientRect();
      const delta = -Math.log(Math.max(0.1, factor)) / 0.0015;
      camera = zoomAboutPoint(
        camera,
        { x: (rect.width || 960) / 2, y: (rect.height || 520) / 2 },
        delta,
        getZoomBounds(fitScale)
      );
      applyCameraTransform();
    },

    highlight(ids) {
      externalHighlightIds = ids && ids.length > 0 ? new Set(ids) : null;
      repaintOverlays();
    },

    traceOutcome(nodeId) {
      tracedNodeId = nodeId;
      traceMode = nodeId !== null;
      repaintOverlays();
    },

    playExample(exampleId) {
      activeExampleId = exampleId;
      exampleStepIdx = 0;
      repaintOverlays();
    },

    getState() {
      const curScene =
        scene ??
        layoutView(getActiveView()!, {
          sizeClass,
          containerWidth: container.clientWidth || 1024,
          showIntersections,
        });
      return {
        docId: activeDocId,
        viewId: activeViewId,
        camera: { ...camera },
        scene: curScene,
        report: reportScene(curScene),
      };
    },

    destroy() {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      gestures.destroy();
      preview.destroy();
      splitDivider?.destroy();
      panelHandle?.destroy();
      for (const fn of visualCleanups) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
      container.textContent = '';
    },
  };

  if (activeDoc && getActiveView()) {
    rebuildScene(true);
  }

  return controller;
}
