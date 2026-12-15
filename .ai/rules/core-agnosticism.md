---
paths:
  - "src/**"
  - "styles/**"
  - "schemas/**"
---

# Core Agnosticism and Bundle Hygiene Trap Rules

- Keep `src/schema`, `src/core`, `src/dom`, `src/react`, and `src/embed` completely free of domain-specific business jargon or example brand names (enforced by `scripts/verify-agnosticism.mjs`).
- Keep zero runtime dependencies (`react` is optional peer-only for the `./react` subpath).
- Never introduce Unicode `U+2014` em dashes anywhere in code, schemas, example data, tests, scripts, or docs.
- Keep `dist/embed.iife.js` at or below `45 KB` gzipped.
- Preserve deterministic layout (`wiresThroughNodes === 0`) and exact hub centering (`centerErrorPx <= 1.0`) at both regular (`1440px`) and compact (`390px`) viewports.
