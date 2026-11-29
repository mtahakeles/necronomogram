---
inclusion: always
---

# Tech stack and constraints

## Stack
- **Vite + React 18 + TypeScript** (strict mode, `noUncheckedIndexedAccess: true`).
- **Rendering:** hand-written SVG in React components. No charting library for nomograms (we need exact control over geometry).
- **Numerics:** plain TypeScript in `src/engine/`. No heavy math libraries. Small, well-tested linear algebra helpers (Cholesky / QR) are written by us.
- **CSV parsing:** `papaparse`.
- **Tests:** `vitest` + `fast-check` for property-based tests. `@testing-library/react` for a few UI smoke tests.
- **Lint/format:** ESLint (typescript-eslint) + Prettier.
- **Hosting:** GitHub Pages via GitHub Actions. The app is fully static. Vite `base` must be set to the repository name for Pages.
- **License:** MIT.

## Environment
- Developer machine: Windows 10, PowerShell, Node.js 22, npm 10. Commands in docs, scripts and hooks must work in PowerShell and cmd. npm runs scripts through cmd.exe, so `&&` inside npm scripts is fine; but inline env vars (`FOO=1 cmd`) and `rm -rf` are bash-only: use `cross-env` and `rimraf` or Node scripts.
- Paths in code must use forward slashes or `path.join`.

## Required npm scripts (hooks depend on these names)
- `dev` – Vite dev server
- `build` – type-check and production build
- `test` – run all tests once (`vitest run`)
- `test:engine` – run only `src/engine` and `tests/properties` tests
- `verify` – `tsc --noEmit` + lint + `test` (used after every spec task)
- `certificate` – run the Monte Carlo reading-error audit and write `docs/accuracy.md`
- `hook:log` – append a short session entry to `docs/kiro-log.md`
- `hook:guard` – read a PreToolUse event from stdin and exit 2 if it would modify a protected file

## Constraints
- **No network calls at runtime.** Demo datasets are bundled as static files under `public/data/`.
- **Deterministic tests.** Property tests use a fixed seed in CI (`fc.configureGlobal({ seed })` from an env var), and print the seed on failure.
- **Bundle size:** keep the production bundle under 400 kB gzipped.
- **Accessibility:** keyboard-operable ruler (arrow keys move endpoints), visible focus, WCAG AA contrast on screen, `aria-label`s on SVG axes.
- Prefer small pure functions. Engine code must not import React or touch the DOM.
