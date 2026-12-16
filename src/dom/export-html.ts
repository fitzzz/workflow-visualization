import type { WorkflowDocumentV1 } from '../schema/types.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function renderStandaloneHtml(
  doc: WorkflowDocumentV1,
  opts?: { embedScript?: string; cssText?: string; theme?: 'light' | 'dark' }
): string {
  const theme = opts?.theme ?? 'light';
  const title = escapeHtml(doc.title);
  const css = opts?.cssText ?? '';
  // The bundled viewer includes this HTML template. Keep its closing tags
  // inside the JavaScript string when embedding it in another document.
  const script = (opts?.embedScript ?? '').replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${title}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: ${theme === 'dark' ? '#0b1120' : '#ffffff'}; }
    #wv-app { width: 100%; height: 100%; }
    ${css}
  </style>
</head>
<body>
  <div id="wv-app"></div>
  <script id="wv-data" type="application/json">${safeJsonForScript(doc)}</script>
  <script>${script}</script>
  <script>
    (function () {
      var raw = document.getElementById('wv-data');
      var el = document.getElementById('wv-app');
      if (!raw || !el || !window.WorkflowViewer) return;
      var doc = JSON.parse(raw.textContent || '{}');
      window.WorkflowViewer.mountWorkflowViewer(el, {
        document: doc,
        theme: ${JSON.stringify(theme)},
        interaction: 'full'
      });
    })();
  </script>
</body>
</html>`;
}
