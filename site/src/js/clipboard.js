import { $, $$ } from './dom.js';

/** Swap a button's words for a moment, and say them to screen readers. */
export function flash(button, words) {
  if (button.dataset.words) return;
  button.dataset.words = button.textContent;
  button.style.minWidth = button.offsetWidth + 'px';
  button.textContent = words;
  $('#toast').textContent = words;
  setTimeout(() => {
    button.textContent = button.dataset.words;
    delete button.dataset.words;
    button.style.minWidth = '';
    $('#toast').textContent = '';
  }, 1500);
}

function copyWithSelection(text) {
  const area = Object.assign(document.createElement('textarea'), { value: text });
  area.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(area);
  area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  area.remove();
  return copied;
}

export function startCopyButtons() {
  for (const button of $$('[data-copy]')) button.addEventListener('click', async () => {
    const source = $(button.dataset.copy), text = source.value ?? source.textContent;
    let copied = true;
    try { await navigator.clipboard.writeText(text); } catch { copied = copyWithSelection(text); }
    if (!copied) source.select ? source.select() : getSelection().selectAllChildren(source);
    flash(button, copied ? 'Copied' : 'Selected. Press copy.');
  });
}
