import {
  centerCameraOnPoint,
  clampCameraPan,
  computeCameraAtScale,
  computeCameraFit,
  getZoomBounds,
  stepZoomScale,
  zoomToScaleAboutPoint,
} from '../core/camera.ts';
import { composeCatalog, computeTraceHighlight, layoutView } from '../core/layout.ts';
import { reportScene } from '../core/router.ts';
import { hasDrillTarget } from '../core/text.ts';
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
  element,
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
  const root = element('wv-root');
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

  const splitEl = element('wv-split');
  const canvasPane = element('wv-canvas-pane');
  const toolbarEl = showToolbar ? element('wv-toolbar') : null;
  if (toolbarEl) canvasPane.appendChild(toolbarEl);

  const viewportEl = element('wv-viewport');
  viewportEl.setAttribute('tabindex', '0');
  viewportEl.setAttribute('role', 'region');

  const stageEl = element('wv-stage');

  const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgLayer.setAttribute('class', 'wv-svg-layer');
  svgLayer.setAttribute('aria-hidden', 'true');
  stageEl.appendChild(svgLayer);

  const nodesLayer = element('wv-nodes-layer');
  stageEl.appendChild(nodesLayer);

  const pillsLayer = element('wv-pills-layer');
  stageEl.appendChild(pillsLayer);

  viewportEl.appendChild(stageEl);

  const exampleBarEl = element('wv-example-bar');
  exampleBarEl.style.display = 'none';
  viewportEl.appendChild(exampleBarEl);

  const inspectorEl = element('wv-inspector');
  inspectorEl.style.display = 'none';
  inspectorEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  viewportEl.appendChild(inspectorEl);

  canvasPane.appendChild(viewportEl);

  const bottomRailEl = element('wv-bottom-rail');
  canvasPane.appendChild(bottomRailEl);

  splitEl.appendChild(canvasPane);

  const panelPane = element('wv-panel-pane');
  panelPane.style.display = 'none';

  root.appendChild(splitEl);
  container.appendChild(root);

  let splitDivider: SplitDividerHandle | null = null;
  let panelHandle: PanelSlotHandle | null = null;

  const getActiveView = () => activeDoc?.views[activeViewId];

  const layout = () => layoutView(getActiveView()!, {
    sizeClass, containerWidth: container.clientWidth || 1024, showIntersections, signals: liveState?.signals,
  });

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
    const readout = toolbarEl?.querySelector<HTMLElement>('[data-wv-zoom-readout]');
    if (readout) readout.textContent = `${Math.round(camera.scale * 100)}%`;
    options.onCameraChange?.({ ...camera });
  };

  const viewportBox = () => {
    const rect = viewportEl.getBoundingClientRect();
    return { width: rect.width || container.clientWidth || 960, height: rect.height || container.clientHeight || 520 };
  };

  const resizeCamera = () => {
    if (!scene) return;
    const box = viewportBox();
    fitScale = computeCameraFit(scene, box, sizeClass).scale;
    camera = scene.centerOrigin
      ? computeCameraAtScale(scene, box, sizeClass, camera.scale)
      : clampCameraPan(camera, scene, box);
    applyCameraTransform();
  };

  const resetCamera100 = () => {
    if (!scene) return;
    const box = viewportBox();
    fitScale = computeCameraFit(scene, box, sizeClass).scale;
    camera = computeCameraAtScale(scene, box, sizeClass, 1);
    applyCameraTransform();
  };

  const fitCamera = () => {
    if (!scene) return;
    const box = viewportBox();
    const fitted = computeCameraFit(scene, box, sizeClass);
    fitScale = fitted.scale;
    camera = fitted;
    applyCameraTransform();
  };

  const updateExampleBar = () => {
    exampleBarEl.textContent = '';
    const ex = scene?.view.examples?.find(e => e.id === activeExampleId);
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

    const addButton = (label: string, next: number | null) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wv-btn';
      button.textContent = label;
      if (next !== null) {
        button.disabled = next < 0 || next >= ex.batches.length;
        if (next > exampleStepIdx) button.classList.add('wv-btn-primary');
      }
      button.onclick = () => {
        if (next === null) activeExampleId = null;
        exampleStepIdx = next ?? 0;
        repaintOverlays();
      };
      exampleBarEl.append(button);
    };
    addButton('Prev', exampleStepIdx - 1);
    addButton('Next', exampleStepIdx + 1);
    addButton('Done', null);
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
      splitDivider = createSplitDivider(splitEl, canvasPane, ratio, resizeCamera);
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
  const clearInspector = () => {
    activeSafetyItemId = null;
    inspectorPayload = null;
    externalHighlightIds = null;
    repaintOverlays();
  };

  const preview = attachPreview(
    viewportEl, () => scene, navigate, markerPrefix + '-preview', options, () => liveState,
    id => {
      // A strip may have dimmed the world. Resolve the anchor after restoring it.
      if (inspectorPayload) clearInspector();
      return nodesLayer.querySelector<HTMLElement>(`[data-wv-node="${CSS.escape(id)}"]`);
    },
    node => {
      selectedNodeId = node?.id ?? null;
      options.onSelect?.({ nodeId: selectedNodeId, node });
      syncPanelSlot();
    }
  );

  const handleNodeClick = (pn: PlacedNode, previewOnly = false) => {
    const { node } = pn;
    if (traceMode && !pn.isPortal && !previewOnly) {
      preview.close();
      tracedNodeId = tracedNodeId === node.id ? null : node.id;
      selectedNodeId = tracedNodeId;
      clearInspector();
      return;
    }
    if (!previewOnly && hasDrillTarget(node) &&
        (options.onOpenRef || catalog.resolveTarget(node.drill_to.target, activeDocId))) {
      preview.close();
      if (inspectorPayload) clearInspector();
      return navigate(node);
    }
    preview.pin(node.id);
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
      title: strip.label,
      subtitle: strip.summary,
      badges: [strip.kind, ...(strip.cadence ? [strip.cadence] : [])],
      strip,
    };
    repaintOverlays();
  };

  const repaintOverlays = () => {
    if (!scene || !activeDoc) return;
    const pinned = preview.pinnedId();
    const restore = pinned && pinned === selectedNodeId && !inspectorPayload;
    preview.close(!restore);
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

    if (toolbarEl) {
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
        onResetZoom: () => resetCamera100(),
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

    renderInspector(inspectorEl, inspectorPayload, options, clearInspector);
    if (restore) preview.restore(pinned);
    updateExampleBar();
  };

  const rebuildScene = (resetToDefault: boolean, focusNodeId?: string, animateNav = false) => {
    const view = getActiveView();
    if (!activeDoc || !view) return;

    viewportEl.setAttribute('aria-label', view.summary ?? activeDoc.subtitle ?? view.title);
    const width = container.clientWidth || 1024;
    sizeClass = computeSizeClass(width);
    root.setAttribute('data-size', sizeClass);

    // Animate stage only on explicit view-to-view navigation, never on initial mount or resize.
    if (animateNav && scene && scene.view !== view) {
      stageEl.classList.remove('wv-navigating');
      void stageEl.offsetWidth;
      stageEl.classList.add('wv-navigating');
    } else {
      stageEl.classList.remove('wv-navigating');
    }

    scene = layout();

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
      resetCamera100();
      controller.centerOn(focusNodeId, false);
    } else if (resetToDefault) {
      resetCamera100();
    } else {
      resizeCamera();
    }
  };

  // A background click also clears independent strip and trace state.
  viewportEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-wv-node], .wv-guard-box, .wv-world-strip, .wv-inspector, .wv-example-bar')) {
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
    onDragStart: () => {
      if (!preview.pinnedId()) preview.close();
    },
    onFit: () => fitCamera(),
    onResetZoom: () => resetCamera100(),
    onSelect: (nodeId) => controller.select(nodeId),
    onActivateNode: (nodeId) => {
      const pn = scene?.nodes.find((n) => n.id === nodeId);
      if (pn) handleNodeClick(pn);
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

  let resizeRaf: number | null = null;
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
          if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
          resizeRaf = window.requestAnimationFrame(() => {
            resizeRaf = null;
            if (!scene) return;
            if (nextClass !== sizeClass) rebuildScene(false);
            else resizeCamera();
          });
        })
      : null;
  resizeObserver?.observe(container);

  const controller: WorkflowViewerController = {
    setDocument(doc, viewId) {
      controller.setCatalog([doc], doc.id, viewId);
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

      rebuildScene(true, opts?.focusNodeId, true);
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
      const prevSig = JSON.stringify(liveState?.signals);
      liveState = nextLive;
      if (scene && JSON.stringify(nextLive.signals) !== prevSig && getActiveView()) {
        scene = { ...scene, edges: layout().edges };
      }
      repaintOverlays();
      syncPanelSlot();
    },

    setTheme(nextTheme) {
      theme = nextTheme;
      applyTheme();
    },

    select(nodeId) {
      if (nodeId && scene) {
        if (scene.nodes.some(n => n.id === nodeId)) preview.pin(nodeId, false);
      } else {
        preview.close();
        if (inspectorPayload) clearInspector();
      }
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
      const box = viewportBox();
      const bounds = getZoomBounds(fitScale);
      const nextScale = stepZoomScale(camera.scale, factor >= 1 ? 1 : -1, bounds);
      camera = zoomToScaleAboutPoint(camera, { x: box.width / 2, y: box.height / 2 }, nextScale, bounds);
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
      const curScene = scene ?? layout();
      return {
        docId: activeDocId,
        viewId: activeViewId,
        camera: { ...camera },
        scene: curScene,
        report: reportScene(curScene),
      };
    },

    destroy() {
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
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
