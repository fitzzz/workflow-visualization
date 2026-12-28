export const $ = (selector, from = document) => from.querySelector(selector);
export const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export const copyOf = value => JSON.parse(JSON.stringify(value));
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Run once, the first time this much of the element is on screen. */
export function onSeen(el, amount, run) {
  if (!('IntersectionObserver' in window)) return run();
  const watch = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    watch.disconnect();
    run();
  }, { threshold: amount });
  watch.observe(el);
}
