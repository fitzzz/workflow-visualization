---
paths:
  - "src/**"
  - "styles/**"
  - "schemas/**"
  - "examples/**"
  - "scripts/**"
  - "docs/**"
---

# Security, Privacy, and Secrets Trap Rules

- Never commit API keys, tokens, credentials, private emails, or internal company/person identifiers anywhere in source, example fixtures, tests, scripts, or docs.
- Keep `src/` and `styles/` strictly offline-safe: never add `fetch()`, `XMLHttpRequest`, external font imports, CDN links, or `http://`/`https://` URLs (only the W3C SVG namespace URI is permitted).
- Preserve strict DOM/HTML escaping in `src/dom/export-html.ts` and `src/dom/painter.ts`; never inject unescaped user-supplied labels or detail prose into `innerHTML`.
- Keep secret-prefix hygiene checks active in `src/schema/validate.ts` and verified in `tests/schema.test.ts`.
