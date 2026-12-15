import type { CameraState } from '../schema/types.ts';

export interface DotGridHandle {
  el: HTMLElement;
  update(camera: CameraState): void;
}

export function createDotGrid(): DotGridHandle {
  const wrap = document.createElement('div');
  wrap.className = 'wv-dot-grid';
  wrap.setAttribute('aria-hidden', 'true');

  const minor = document.createElement('div');
  minor.className = 'wv-dot-layer';
  const major = document.createElement('div');
  major.className = 'wv-dot-layer';

  wrap.appendChild(minor);
  wrap.appendChild(major);

  const update = (camera: CameraState) => {
    const s = Math.max(0.1, camera.scale);
    const minorStep = 16 * s;
    const majorStep = 64 * s;

    // Cross-fade minor (16px) and major (64px) octaves so optical pitch stays calm across all zoom levels
    let minorAlpha = 1;
    let majorAlpha = 0.25;
    if (minorStep < 12) {
      minorAlpha = Math.max(0, (minorStep - 6) / 6);
      majorAlpha = Math.min(1, 0.35 + (1 - minorAlpha) * 0.65);
    } else if (minorStep > 28) {
      minorAlpha = Math.max(0.35, 1 - (minorStep - 28) / 48);
      majorAlpha = 0.45;
    }

    const oxMinor = ((camera.tx % minorStep) + minorStep) % minorStep;
    const oyMinor = ((camera.ty % minorStep) + minorStep) % minorStep;
    minor.style.backgroundImage = 'radial-gradient(circle, var(--wv-dot-color) 0.9px, transparent 1.1px)';
    minor.style.backgroundSize = `${minorStep.toFixed(2)}px ${minorStep.toFixed(2)}px`;
    minor.style.backgroundPosition = `${oxMinor.toFixed(2)}px ${oyMinor.toFixed(2)}px`;
    minor.style.opacity = minorAlpha.toFixed(3);

    const oxMajor = ((camera.tx % majorStep) + majorStep) % majorStep;
    const oyMajor = ((camera.ty % majorStep) + majorStep) % majorStep;
    major.style.backgroundImage = 'radial-gradient(circle, var(--wv-dot-major) 1.15px, transparent 1.35px)';
    major.style.backgroundSize = `${majorStep.toFixed(2)}px ${majorStep.toFixed(2)}px`;
    major.style.backgroundPosition = `${oxMajor.toFixed(2)}px ${oyMajor.toFixed(2)}px`;
    major.style.opacity = majorAlpha.toFixed(3);
  };

  return { el: wrap, update };
}
