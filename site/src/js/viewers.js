// Every diagram on the page is the package's own viewer, mounted from the inlined browser bundle.
import { ART } from './workflow.js';

export const WV = window.WorkflowViewer;
const viewers = [];
export const lightsOn = () => document.documentElement.dataset.lights !== 'off';
export const hasArt = node => Object.hasOwn(ART, node.visual_key || '');

export function mount(el, options) {
  const viewer = WV.mountWorkflowViewer(el, {
    theme: lightsOn() ? 'light' : 'dark',
    splitView: false,
    slots: { renderNodeVisual(node, slot) { if (hasArt(node)) slot.innerHTML = ART[node.visual_key]; } },
    ...options,
  });
  viewers.push(viewer);
  return viewer;
}

export const setViewerTheme = theme => viewers.forEach(viewer => viewer.setTheme(theme));

/** A card gives up touch capture when the viewer takes over a drag. Keep that from ending the drag. */
export function keepCardDrags() {
  document.addEventListener('lostpointercapture', event => {
    const viewport = event.target.closest?.('.wv-viewport');
    if (viewport && viewport !== event.target && viewport.hasPointerCapture(event.pointerId)) event.stopPropagation();
  }, true);
}
