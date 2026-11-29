---
inclusion: always
---

# Project structure

```
/.kiro/                 Kiro specs, steering, hooks, agents, settings (committed, never gitignored)
/src/
  engine/               Pure TypeScript, no React, no DOM
    data/               CSV loading, column typing, missing-value handling, design matrix
    fit/                OLS, logistic IRLS, standard errors, model metrics
    nomogram/           points layout, alignment layout, tick generation, scales
    verify/             geometric read-back, Monte Carlo reading-error certificate
    index.ts            public engine API
  ui/
    components/         React components (one component per file)
    pages/              Studio, About
    styles/             CSS (design tokens in tokens.css)
  main.tsx
/tests/
  properties/           fast-check property tests, one file per spec requirement group
  unit/                 example-based tests
/public/data/           bundled demo datasets + their LICENSE/CITATION notes
/scripts/               Node scripts (certificate, hooks helpers, data fetch)
/powers/nomography/     our Kiro power (Agent Plugins format)
/docs/                  accuracy.md, kiro-log.md, screenshots for the write-up
```

## Conventions
- File names: `kebab-case.ts`; React components `PascalCase.tsx`.
- Engine functions are pure and documented with a one-line JSDoc that states units (e.g. "returns millimetres from the top of the axis").
- Every property test file starts with a comment naming the spec and requirement it validates, e.g. `// Validates: nomogram-engine Requirement 3.2`.
- Geometry units: **millimetres** inside the engine (paper is the source of truth); the UI converts to pixels.
- No `any`. No default exports except React page components.
