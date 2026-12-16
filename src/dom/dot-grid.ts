import type { CameraState } from '../schema/types.ts';

export interface DotGridHandle {
  el: HTMLElement;
  update(camera: CameraState): void;
}

export function createDotGrid(): DotGridHandle {
  const wrap = document.createElement('div');
  wrap.className = 'wv-dot-grid';
  wrap.setAttribute('aria-hidden', 'true');

  const layer = (color: string) => {
    const el = document.createElement('div');
    el.className = 'wv-dot-layer';
    el.style.backgroundImage = `radial-gradient(circle, var(${color}) 0.92px, transparent 1.15px)`;
    wrap.appendChild(el);
    return el;
  };
  const minor = layer('--wv-dot-color');
  const major = layer('--wv-dot-major');

  const update = ({ scale, tx, ty }: CameraState) => {
    const step = 17 * Math.max(0.1, scale);
    // Keep the two octaves anchored to the same world origin while panning.
    const paint = (el: HTMLElement, pitch: number, alpha: number) => {
      el.style.backgroundSize = `${pitch}px ${pitch}px`;
      el.style.backgroundPosition = `${tx % pitch - pitch / 2}px ${ty % pitch - pitch / 2}px`;
      el.style.opacity = alpha.toFixed(3);
    };
    const fade = Math.max(0, Math.min(1, (step - 6) / 7));
    paint(minor, step, fade * Math.min(1, 28 / step));
    paint(major, step * 4, 1 - fade);
  };
  return { el: wrap, update };
}
