import { fromPlanDiagramV1, toPlanDiagramV1 } from '../adapters/plan-v1.ts';
import { computeCameraFit, zoomAboutPoint } from '../core/camera.ts';
import { composeCatalog, computeTraceHighlight, layoutView } from '../core/layout.ts';
import { reportScene } from '../core/router.ts';
import { renderStandaloneHtml } from '../dom/export-html.ts';
import { mountWorkflowViewer } from '../dom/mount.ts';
import { diffDocuments } from '../schema/diff.ts';
import { validateDocument } from '../schema/validate.ts';
import { registerWorkflowViewerElement, WorkflowViewerElement } from './custom-element.ts';
import { installWKWebViewBridge } from './wkwebview-bridge.ts';

registerWorkflowViewerElement();

export const WorkflowViewerGlobal = {
  mountWorkflowViewer,
  renderStandaloneHtml,
  validateDocument,
  diffDocuments,
  composeCatalog,
  layoutView,
  reportScene,
  computeTraceHighlight,
  computeCameraFit,
  zoomAboutPoint,
  fromPlanDiagramV1,
  toPlanDiagramV1,
  registerWorkflowViewerElement,
  installWKWebViewBridge,
  WorkflowViewerElement,
};

if (typeof window !== 'undefined') {
  (window as unknown as { WorkflowViewer?: typeof WorkflowViewerGlobal }).WorkflowViewer =
    WorkflowViewerGlobal;
}

export {
  composeCatalog,
  computeCameraFit,
  computeTraceHighlight,
  diffDocuments,
  fromPlanDiagramV1,
  installWKWebViewBridge,
  layoutView,
  mountWorkflowViewer,
  registerWorkflowViewerElement,
  renderStandaloneHtml,
  reportScene,
  toPlanDiagramV1,
  validateDocument,
  WorkflowViewerElement,
  zoomAboutPoint,
};
