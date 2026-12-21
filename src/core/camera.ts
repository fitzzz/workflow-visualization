import { SCENE_PADDING } from './metrics.ts';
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
  // Hubs fit symmetrically around the focal point, including asymmetric insets.
  const { bounds: b, centerOrigin: hub } = scene;
  const width = hub ? 2 * Math.max(Math.abs(b.minX - hub.x), Math.abs(b.maxX - hub.x), 80) : Math.max(160, b.width);
  const height = hub ? 2 * Math.max(Math.abs(b.minY - hub.y), Math.abs(b.maxY - hub.y), 60) : Math.max(120, b.height);
  const scale = Math.max(0.2, Math.min(getFitScaleCap(sizeClass), usableW / width, usableH / height));
  return centerCameraOnPoint(hub ?? { x: b.minX + width / 2, y: b.minY + height / 2 }, scale, viewport);
}

export const ZOOM_STOPS = [0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 1, 1.15, 1.25, 1.5, 1.75, 2, 2.5, 3];

export function stepZoomScale(
  currentScale: number,
  direction: 1 | -1,
  bounds: { minScale: number; maxScale: number }
): number {
  if (direction > 0) {
    const next = ZOOM_STOPS.find((s) => s > currentScale);
    return clampScale(next ?? bounds.maxScale, bounds);
  }
  for (let i = ZOOM_STOPS.length - 1; i >= 0; i--) {
    if (ZOOM_STOPS[i] < currentScale) return clampScale(ZOOM_STOPS[i], bounds);
  }
  return clampScale(bounds.minScale, bounds);
}

export function zoomToScaleAboutPoint(
  camera: CameraState,
  screenPoint: { x: number; y: number },
  targetScale: number,
  bounds: { minScale: number; maxScale: number }
): CameraState {
  const nextScale = clampScale(targetScale, bounds);
  const ratio = nextScale / camera.scale;
  return {
    tx: screenPoint.x - (screenPoint.x - camera.tx) * ratio,
    ty: screenPoint.y - (screenPoint.y - camera.ty) * ratio,
    scale: nextScale,
  };
}

export function computeCameraAtScale(
  scene: LayoutScene,
  viewport: { width: number; height: number; topInset?: number; bottomInset?: number },
  sizeClass: SizeClass,
  scale = 1
): CameraState {
  const { bounds, centerOrigin } = scene;
  if (centerOrigin) return centerCameraOnPoint(centerOrigin, scale, viewport);

  // The layout already includes all cards, headers, wires and labels.
  const margin = sizeClass === 'compact' ? 12 : 16;
  const frame = (min: number, span: number, available: number) =>
    (span - 2 * SCENE_PADDING) * scale <= available
      ? (available - span * scale) / 2 - min * scale
      : margin - (min + SCENE_PADDING) * scale;
  const top = viewport.topInset ?? 0;
  return {
    tx: frame(bounds.minX, bounds.width, viewport.width),
    ty: top + frame(bounds.minY, bounds.height, viewport.height - top - (viewport.bottomInset ?? 0)),
    scale,
  };
}

export function clampCameraPan(
  camera: CameraState,
  scene: LayoutScene,
  viewport: { width: number; height: number }
): CameraState {
  const marginX = Math.min(80, viewport.width * 0.25);
  const marginY = Math.min(80, viewport.height * 0.25);
  const minTx = marginX - scene.bounds.maxX * camera.scale;
  const maxTx = viewport.width - marginX - scene.bounds.minX * camera.scale;
  const minTy = marginY - scene.bounds.maxY * camera.scale;
  const maxTy = viewport.height - marginY - scene.bounds.minY * camera.scale;
  return {
    tx: minTx <= maxTx ? Math.max(minTx, Math.min(maxTx, camera.tx)) : camera.tx,
    ty: minTy <= maxTy ? Math.max(minTy, Math.min(maxTy, camera.ty)) : camera.ty,
    scale: camera.scale,
  };
}

export function zoomAboutPoint(
  camera: CameraState,
  screenPoint: { x: number; y: number },
  wheelDeltaPx: number,
  bounds: { minScale: number; maxScale: number }
): CameraState {
  return zoomToScaleAboutPoint(camera, screenPoint, camera.scale * Math.exp(-0.0015 * wheelDeltaPx), bounds);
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
