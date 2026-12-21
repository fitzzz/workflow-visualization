import { useEffect, useRef } from 'react';
import { mountWorkflowViewer } from '../dom/mount.ts';
import type { MountOptions, WorkflowViewerController } from '../schema/types.ts';

export interface WorkflowViewerProps extends MountOptions {
  className?: string;
  style?: Record<string, string | number>;
  id?: string;
  controllerRef?: (controller: WorkflowViewerController | null) => void;
}

export function WorkflowViewer(props: WorkflowViewerProps) {
  const {
    className,
    style,
    id,
    controllerRef,
    document: doc,
    catalog,
    initialDocId,
    initialViewId,
    live,
    interaction,
    wheelMode,
    theme,
    splitView,
    showToolbar,
    showBreadcrumbs,
    showLegend,
    resolveRef,
    getNodeAttributes,
    slots,
    onCameraChange,
    onNavigate,
    onSelect,
    onNodeLongPress,
    onAction,
    onOpenRef,
  } = props;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<WorkflowViewerController | null>(null);
  const cameraHandler = useRef(onCameraChange);

  // Updating a host zoom display must not remount the viewer and reset its camera.
  useEffect(() => {
    cameraHandler.current = onCameraChange;
  }, [onCameraChange]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ctrl = mountWorkflowViewer(el, {
      document: doc,
      catalog,
      initialDocId,
      initialViewId,
      live,
      interaction,
      wheelMode,
      theme,
      splitView,
      showToolbar,
      showBreadcrumbs,
      showLegend,
      resolveRef,
      getNodeAttributes,
      slots,
      onCameraChange: camera => cameraHandler.current?.(camera),
      onNavigate,
      onSelect,
      onNodeLongPress,
      onAction,
      onOpenRef,
    });
    ctrlRef.current = ctrl;
    controllerRef?.(ctrl);

    return () => {
      controllerRef?.(null);
      ctrl.destroy();
      ctrlRef.current = null;
    };
  }, [
    doc,
    catalog,
    initialDocId,
    initialViewId,
    interaction,
    wheelMode,
    splitView,
    showToolbar,
    showBreadcrumbs,
    showLegend,
  ]);

  useEffect(() => {
    if (live && ctrlRef.current) {
      ctrlRef.current.setLive(live);
    }
  }, [live]);

  useEffect(() => {
    if (theme && ctrlRef.current) {
      ctrlRef.current.setTheme(theme);
    }
  }, [theme]);

  return <div ref={hostRef} id={id} className={className} style={style} />;
}
