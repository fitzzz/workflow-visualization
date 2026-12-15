import { mountWorkflowViewer } from '../dom/mount.ts';
import type {
  LiveState,
  WorkflowDocumentV1,
  WorkflowViewerController,
} from '../schema/types.ts';

export class WorkflowViewerElement extends HTMLElement {
  private controller: WorkflowViewerController | null = null;
  private mountRoot: HTMLDivElement | null = null;

  static get observedAttributes(): string[] {
    return ['theme', 'interaction', 'split-view', 'doc-id', 'view-id'];
  }

  connectedCallback(): void {
    if (!this.style.display) {
      this.style.display = 'block';
    }
    this.mountFromDom();
  }

  disconnectedCallback(): void {
    this.controller?.destroy();
    this.controller = null;
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (!this.controller) return;
    if (name === 'theme' && (newVal === 'light' || newVal === 'dark' || newVal === 'auto')) {
      this.controller.setTheme(newVal);
    } else if (name === 'doc-id' && newVal) {
      this.controller.setView(newVal, this.getAttribute('view-id') ?? undefined);
    } else if (name === 'view-id' && newVal) {
      const cur = this.controller.getState();
      this.controller.setView(cur.docId, newVal);
    }
  }

  getController(): WorkflowViewerController | null {
    return this.controller;
  }

  loadCatalog(
    docs: WorkflowDocumentV1[],
    opts?: { initialDocId?: string; initialViewId?: string; live?: LiveState }
  ): void {
    this.ensureHost();
    this.controller?.destroy();
    const themeAttr = this.getAttribute('theme');
    const interAttr = this.getAttribute('interaction');
    const splitAttr = this.getAttribute('split-view');

    this.controller = mountWorkflowViewer(this.mountRoot!, {
      catalog: docs,
      initialDocId: opts?.initialDocId ?? this.getAttribute('doc-id') ?? undefined,
      initialViewId: opts?.initialViewId ?? this.getAttribute('view-id') ?? undefined,
      live: opts?.live,
      theme: themeAttr === 'dark' || themeAttr === 'auto' ? themeAttr : 'light',
      interaction: interAttr === 'guarded' || interAttr === 'static' ? interAttr : 'full',
      splitView: splitAttr === 'false' ? false : true,
      onNavigate: (evt) => {
        this.dispatchEvent(new CustomEvent('wv-navigate', { detail: evt, bubbles: true }));
      },
      onSelect: (evt) => {
        this.dispatchEvent(new CustomEvent('wv-select', { detail: evt, bubbles: true }));
      },
      onAction: (evt) => {
        this.dispatchEvent(new CustomEvent('wv-action', { detail: evt, bubbles: true }));
      },
      onOpenRef: (evt) => {
        this.dispatchEvent(new CustomEvent('wv-open-ref', { detail: evt, bubbles: true }));
      },
    });
  }

  private ensureHost(): void {
    if (!this.mountRoot) {
      this.mountRoot = document.createElement('div');
      this.mountRoot.style.width = '100%';
      this.mountRoot.style.height = '100%';
      this.appendChild(this.mountRoot);
    }
  }

  private mountFromDom(): void {
    const scriptEl = this.querySelector<HTMLScriptElement>('script[type="application/json"]');
    if (!scriptEl || !scriptEl.textContent) return;
    try {
      const parsed = JSON.parse(scriptEl.textContent);
      const docs: WorkflowDocumentV1[] = Array.isArray(parsed) ? parsed : [parsed];
      this.loadCatalog(docs);
    } catch {
      // ignore malformed inline JSON until host pushes programmatically
    }
  }
}

export function registerWorkflowViewerElement(tagName = 'workflow-viewer'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, WorkflowViewerElement);
  }
}
