import type {
  LiveState,
  PanelSlotContext,
  PanelSlotHandle,
  WorkflowDocumentV1,
  WorkflowPanelV1,
  WorkflowViewV1,
} from '../schema/types.ts';

function formatKpiValue(
  kpi: WorkflowPanelV1['kpis'][number],
  live?: LiveState
): { text: string; tag: string; statusClass: string } {
  const liveItem = live?.kpis?.[kpi.id];
  if (liveItem?.unavailable) {
    return { text: 'Unavailable', tag: 'Telemetry offline', statusClass: '' };
  }
  if (liveItem && liveItem.value !== undefined) {
    let valStr = String(liveItem.value);
    if (typeof liveItem.value === 'number') {
      if (kpi.unit === 'percent') valStr = `${liveItem.value}%`;
      else if (kpi.unit === 'currency') valStr = `$${liveItem.value.toLocaleString('en-US')}`;
      else if (kpi.unit === 'count') valStr = liveItem.value.toLocaleString('en-US');
    }
    const statusClass =
      liveItem.status === 'ok'
        ? 'wv-kpi-status-ok'
        : liveItem.status === 'warn'
          ? 'wv-kpi-status-warn'
          : liveItem.status === 'bad'
            ? 'wv-kpi-status-bad'
            : '';
    return { text: valStr, tag: liveItem.delta ?? 'Live', statusClass };
  }
  if (kpi.default_display) {
    return { text: kpi.default_display, tag: 'Example', statusClass: '' };
  }
  return { text: 'Unavailable', tag: 'No live feed', statusClass: '' };
}

export function createFallbackPanelSlot(ctx: PanelSlotContext): PanelSlotHandle {
  let state: Parameters<PanelSlotHandle['update']>[0] = {
    doc: ctx.doc,
    view: ctx.view,
    panel: ctx.panel,
    live: ctx.live,
    selectedNodeId: ctx.selectedNodeId,
  };
  let activeConfirmId: string | null = null;
  let activeKpiId: string | null = null;
  let activeTabId: string | null = ctx.panel.tabs?.[0]?.id ?? null;

  const render = () => {
    const { container } = ctx;
    container.textContent = '';

    const { panel, live, selectedNodeId } = state;

    // Header
    const head = document.createElement('div');
    head.className = 'wv-panel-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'wv-panel-title-wrap';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'wv-panel-eyebrow';
    eyebrow.textContent = `Panel · ${panel.entity_ref}`;
    titleWrap.appendChild(eyebrow);

    if (panel.rule_scope) {
      const scopeBadge = document.createElement('span');
      scopeBadge.className = 'wv-badge';
      scopeBadge.textContent = `Rules: ${panel.rule_scope}`;
      titleWrap.appendChild(scopeBadge);
    }

    if (live?.trust) {
      const trust = document.createElement('span');
      trust.className = 'wv-badge';
      trust.textContent = `Sync: ${live.trust.state}`;
      titleWrap.appendChild(trust);
    }

    head.appendChild(titleWrap);

    if (panel.tabs && panel.tabs.length > 0) {
      const tabs = document.createElement('div');
      tabs.className = 'wv-tabs';
      tabs.setAttribute('role', 'tablist');
      for (const tab of panel.tabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wv-tab-btn';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', tab.id === activeTabId ? 'true' : 'false');
        btn.textContent = tab.label;
        btn.addEventListener('click', () => {
          activeTabId = tab.id;
          render();
        });
        tabs.appendChild(btn);
      }
      head.appendChild(tabs);
    }

    container.appendChild(head);

    // KPI Grid
    const grid = document.createElement('div');
    grid.className = 'wv-kpi-grid';
    grid.setAttribute('data-wv-kpi-grid', '');

    for (const kpi of panel.kpis) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'wv-kpi-card';
      card.setAttribute('data-wv-kpi', kpi.id);

      const isLinked =
        activeKpiId === kpi.id ||
        (!!selectedNodeId && !!kpi.targets && kpi.targets.includes(selectedNodeId));
      card.setAttribute('aria-pressed', String(kpi.id === activeKpiId));
      if (isLinked) card.setAttribute('data-linked', 'true');

      const lbl = document.createElement('div');
      lbl.className = 'wv-kpi-label';
      lbl.textContent = kpi.label;
      card.appendChild(lbl);

      const formatted = formatKpiValue(kpi, live);
      const val = document.createElement('div');
      val.className = 'wv-kpi-value';
      val.textContent = formatted.text;
      card.appendChild(val);

      const meta = document.createElement('div');
      meta.className = 'wv-kpi-meta';
      const leftMeta = document.createElement('span');
      const rangeParts: string[] = [];
      if (kpi.window) rangeParts.push(kpi.window);
      if (kpi.floor !== undefined) rangeParts.push(`min ${kpi.floor}`);
      if (kpi.ceiling !== undefined) rangeParts.push(`max ${kpi.ceiling}`);
      leftMeta.textContent = rangeParts.join(' · ') || kpi.unit;
      const rightMeta = document.createElement('span');
      rightMeta.className = formatted.statusClass;
      rightMeta.textContent = formatted.tag;
      meta.appendChild(leftMeta);
      meta.appendChild(rightMeta);
      card.appendChild(meta);

      const targets = kpi.targets ?? [];
      card.addEventListener('mouseenter', () => {
        if (targets.length > 0 && !activeKpiId) ctx.onHighlight(targets);
      });
      card.addEventListener('mouseleave', () => {
        if (!activeKpiId) ctx.onHighlight(null);
      });
      card.addEventListener('click', () => {
        if (activeKpiId === kpi.id) {
          activeKpiId = null;
          ctx.onHighlight(null);
        } else {
          activeKpiId = kpi.id;
          ctx.onHighlight(targets.length > 0 ? targets : null);
        }
        render();
      });

      grid.appendChild(card);
    }
    container.appendChild(grid);

    // Controls + Limits row
    const hasControls = panel.controls && panel.controls.length > 0;
    const hasLimits = panel.limits && panel.limits.length > 0;

    if (hasControls || hasLimits) {
      const sectionRow = document.createElement('div');
      sectionRow.className = 'wv-panel-section-row';

      if (hasControls && panel.controls) {
        const block = document.createElement('div');
        block.className = 'wv-panel-block';
        const title = document.createElement('div');
        title.className = 'wv-panel-block-title';
        title.textContent = 'Localized Controls';
        block.appendChild(title);

        const list = document.createElement('div');
        list.className = 'wv-controls-list';

        for (const ctrl of panel.controls) {
          const row = document.createElement('div');
          row.className = 'wv-control-row';
          row.setAttribute('data-wv-control', ctrl.id);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = ctrl.kind === 'stop-resume' ? 'wv-btn wv-btn-danger' : 'wv-btn';
          btn.textContent = ctrl.label;
          btn.setAttribute('aria-expanded', String(activeConfirmId === ctrl.id));
          btn.addEventListener('mouseenter', () => {
            if (ctrl.targets?.length) ctx.onHighlight(ctrl.targets);
          });
          btn.addEventListener('mouseleave', () => {
            if (!activeKpiId) ctx.onHighlight(null);
          });
          btn.addEventListener('click', () => {
            activeConfirmId = activeConfirmId === ctrl.id ? null : ctrl.id;
            render();
          });
          row.appendChild(btn);

          if (activeConfirmId === ctrl.id) {
            const confirmBox = document.createElement('div');
            confirmBox.className = 'wv-confirm-box';
            const promptEl = document.createElement('div');
            promptEl.textContent = ctrl.confirm_prompt;
            confirmBox.appendChild(promptEl);

            const actions = document.createElement('div');
            actions.className = 'wv-confirm-actions';

            const yesBtn = document.createElement('button');
            yesBtn.type = 'button';
            yesBtn.className = ctrl.kind === 'stop-resume' ? 'wv-btn wv-btn-danger' : 'wv-btn wv-btn-primary';
            yesBtn.textContent = 'Confirm';
            yesBtn.addEventListener('click', () => {
              activeConfirmId = null;
              ctx.onAction({
                controlId: ctrl.id,
                kind: ctrl.kind,
                entityRef: panel.entity_ref,
                confirmed: true,
              });
              render();
            });

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'wv-btn';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', () => {
              activeConfirmId = null;
              render();
            });

            actions.appendChild(yesBtn);
            actions.appendChild(cancelBtn);
            confirmBox.appendChild(actions);
            row.appendChild(confirmBox);
          }

          list.appendChild(row);
        }
        block.appendChild(list);
        sectionRow.appendChild(block);
      }

      if (hasLimits && panel.limits) {
        const block = document.createElement('div');
        block.className = 'wv-panel-block';
        const title = document.createElement('div');
        title.className = 'wv-panel-block-title';
        title.textContent = 'Guardrail Limits';
        block.appendChild(title);

        const table = document.createElement('table');
        table.className = 'wv-limits-table';
        const tbody = document.createElement('tbody');
        for (const lim of panel.limits) {
          const tr = document.createElement('tr');
          const td1 = document.createElement('td');
          td1.textContent = lim.label;
          const td2 = document.createElement('td');
          td2.className = 'wv-limits-val';
          td2.textContent = lim.default_value ? `${lim.default_value} (${lim.unit})` : lim.unit;
          tr.appendChild(td1);
          tr.appendChild(td2);
          if (lim.targets?.length) {
            tr.style.cursor = 'pointer';
            tr.addEventListener('mouseenter', () => ctx.onHighlight(lim.targets!));
            tr.addEventListener('mouseleave', () => {
              if (!activeKpiId) ctx.onHighlight(null);
            });
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        block.appendChild(table);
        sectionRow.appendChild(block);
      }

      container.appendChild(sectionRow);
    }
  };

  render();

  return {
    update(next: {
      doc: WorkflowDocumentV1;
      view: WorkflowViewV1;
      panel: WorkflowPanelV1;
      live?: LiveState;
      selectedNodeId: string | null;
    }) {
      state = next;
      render();
    },
    destroy() {
      ctx.container.textContent = '';
    },
  };
}

export interface SplitDividerHandle {
  el: HTMLElement;
  setRatio(ratio: number): void;
  getRatio(): number;
  destroy(): void;
}

export function createSplitDivider(
  splitContainer: HTMLElement,
  canvasPane: HTMLElement,
  initialRatio: number,
  onResize: () => void
): SplitDividerHandle {
  const divider = document.createElement('div');
  divider.className = 'wv-split-divider';
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'horizontal');
  divider.setAttribute('aria-label', 'Resize workflow and panel split');

  let ratio = Math.max(0.35, Math.min(0.75, initialRatio));

  const applyRatio = () => {
    canvasPane.style.height = `${(ratio * 100).toFixed(1)}%`;
    onResize();
  };

  let dragging = false;
  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    try {
      divider.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const box = splitContainer.getBoundingClientRect();
    if (box.height <= 0) return;
    const next = (e.clientY - box.top) / box.height;
    ratio = Math.max(0.35, Math.min(0.75, next));
    applyRatio();
  };

  const onPointerUp = () => {
    dragging = false;
  };

  divider.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  applyRatio();

  return {
    el: divider,
    setRatio(next: number) {
      ratio = Math.max(0.35, Math.min(0.75, next));
      applyRatio();
    },
    getRatio() {
      return ratio;
    },
    destroy() {
      divider.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}
