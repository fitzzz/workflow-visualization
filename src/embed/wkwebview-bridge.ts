import { mountWorkflowViewer } from '../dom/mount.ts';
import type {
  LiveState,
  WorkflowDocumentV1,
  WorkflowViewerController,
} from '../schema/types.ts';

interface NativeBridgeEnvelope {
  version: 1;
  generation: number;
  type: 'ready' | 'height' | 'navigate' | 'select' | 'longPress' | 'action' | 'openRef';
  payload: unknown;
}

export interface HostLoadPayload {
  generation?: number;
  catalog?: WorkflowDocumentV1[];
  document?: WorkflowDocumentV1;
  docId?: string;
  viewId?: string;
  live?: LiveState;
  theme?: 'light' | 'dark' | 'auto';
  interaction?: 'full' | 'guarded' | 'static';
}

export interface NativeHostBridge {
  load(payload: HostLoadPayload): void;
  setLive(live: LiveState): void;
  select(nodeId: string | null): void;
  fit(): void;
  destroy(): void;
}

function postToNative(envelope: NativeBridgeEnvelope): void {
  const w = window as unknown as {
    webkit?: {
      messageHandlers?: {
        workflowViewer?: {
          postMessage: (msg: unknown) => void;
        };
      };
    };
  };
  try {
    w.webkit?.messageHandlers?.workflowViewer?.postMessage(envelope);
  } catch {
    // Running outside native webview
  }
}

export function installWKWebViewBridge(container: HTMLElement): NativeHostBridge {
  let controller: WorkflowViewerController | null = null;
  let currentGeneration = 0;

  const emit = (type: NativeBridgeEnvelope['type'], payload: unknown, gen = currentGeneration) => {
    if (gen < currentGeneration) return;
    postToNative({ version: 1, generation: gen, type, payload });
  };

  const bridge: NativeHostBridge = {
    load(payload: HostLoadPayload) {
      const nextGen = payload.generation ?? currentGeneration + 1;
      if (nextGen < currentGeneration) return;
      currentGeneration = nextGen;
      const gen = currentGeneration;

      controller?.destroy();
      const docs = payload.catalog ?? (payload.document ? [payload.document] : []);
      if (docs.length === 0) return;

      controller = mountWorkflowViewer(container, {
        catalog: docs,
        initialDocId: payload.docId,
        initialViewId: payload.viewId,
        live: payload.live,
        theme: payload.theme ?? 'light',
        interaction: payload.interaction ?? 'full',
        onNavigate: (evt) => emit('navigate', evt, gen),
        onSelect: (evt) => emit('select', { nodeId: evt.nodeId }, gen),
        onNodeLongPress: (evt) => emit('longPress', evt, gen),
        onAction: (evt) => emit('action', evt, gen),
        onOpenRef: (evt) => emit('openRef', evt, gen),
      });

      const state = controller.getState();
      emit('height', { width: state.report.width, height: state.report.height }, gen);
    },

    setLive(live: LiveState) {
      controller?.setLive(live);
    },

    select(nodeId: string | null) {
      controller?.select(nodeId);
    },

    fit() {
      controller?.fit(false);
    },

    destroy() {
      controller?.destroy();
      controller = null;
    },
  };

  const w = window as unknown as { WorkflowViewerHost?: NativeHostBridge };
  w.WorkflowViewerHost = bridge;
  emit('ready', { version: 1 }, currentGeneration);

  return bridge;
}
