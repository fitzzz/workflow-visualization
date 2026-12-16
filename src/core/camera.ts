import type { CameraState, LayoutScene, SizeClass } from '../schema/types.ts';

export function getFitScaleCap(_sizeClass: SizeClass): number {
  // Never magnify cards past 1:1 native pixel scale on auto-fit so typography stays consistent with chrome.
  return 1.0;
}

export function getZoomBounds(fitScale: number): { minScale: number; maxScale: number } {
  return {
    minScale: Math.min(fitScale * 0.65, 0.25),
    maxScale: 3.0,
  };
}

export function clampScale(scale: number, bounds: { minScale: number; maxScale: number }): number {
  return Math.max(bounds.minScale, Math.min(bounds.maxScale, scale));
}

export function computeCameraFit(
  scene: LayoutScene,
  viewport: { width: number; height: number; topInset?: number; bottomInset?: number },
  sizeClass: SizeClass
): CameraState {
  const topInset = viewport.topInset ?? 0;
  const bottomInset = viewport.bottomInset ?? 0;
  const padX = sizeClass === 'compact' ? 16 : 32;
  const padY = sizeClass === 'compact' ? 16 : 28;

  const usableW = Math.max(120, viewport.width - padX * 2);
  const usableH = Math.max(120, viewport.height - topInset - bottomInset - padY * 2);
  const centerScreenX = viewport.width / 2;
  const centerScreenY = topInset + (viewport.height - topInset - bottomInset) / 2;

  const fitCap = getFitScaleCap(sizeClass);

  // Symmetric center invariant for hub layouts around world (0, 0)
  if (scene.centerOrigin) {
    const ox = scene.centerOrigin.x;
    const oy = scene.centerOrigin.y;
    const halfW = Math.max(
      Math.abs(scene.bounds.minX - ox),
      Math.abs(scene.bounds.maxX - ox),
      80
    );
    const halfH = Math.max(
      Math.abs(scene.bounds.minY - oy),
      Math.abs(scene.bounds.maxY - oy),
      60
    );
    const rawScale = Math.min(usableW / (halfW * 2), usableH / (halfH * 2));
    const scale = Math.max(0.2, Math.min(fitCap, rawScale));
    return {
      tx: centerScreenX - ox * scale,
      ty: centerScreenY - oy * scale,
      scale,
    };
  }

  const sceneW = Math.max(160, scene.bounds.width);
  const sceneH = Math.max(120, scene.bounds.height);
  const rawScale = Math.min(usableW / sceneW, usableH / sceneH);
  const scale = Math.max(0.2, Math.min(fitCap, rawScale));
  const worldCenterX = scene.bounds.minX + sceneW / 2;
  const worldCenterY = scene.bounds.minY + sceneH / 2;

  return {
    tx: centerScreenX - worldCenterX * scale,
    ty: centerScreenY - worldCenterY * scale,
    scale,
  };
}

export function zoomAboutPoint(
  camera: CameraState,
  screenPoint: { x: number; y: number },
  wheelDeltaPx: number,
  bounds: { minScale: number; maxScale: number }
): CameraState {
  const nextScale = clampScale(camera.scale * Math.exp(-0.0015 * wheelDeltaPx), bounds);
  const ratio = nextScale / camera.scale;
  return {
    tx: screenPoint.x - (screenPoint.x - camera.tx) * ratio,
    ty: screenPoint.y - (screenPoint.y - camera.ty) * ratio,
    scale: nextScale,
  };
}

export function centerCameraOnPoint(
  worldPoint: { x: number; y: number },
  scale: number,
  viewport: { width: number; height: number; topInset?: number; bottomInset?: number }
): CameraState {
  const topInset = viewport.topInset ?? 0;
  const bottomInset = viewport.bottomInset ?? 0;
  const cx = viewport.width / 2;
  const cy = topInset + (viewport.height - topInset - bottomInset) / 2;
  return {
    tx: cx - worldPoint.x * scale,
    ty: cy - worldPoint.y * scale,
    scale,
  };
}
