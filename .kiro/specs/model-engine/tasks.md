# Implementation Plan: model-engine

## Overview

Convert the model-engine design into an incremental implementation sequence for a
code-generation LLM. The plan builds the project scaffold and its protective hooks
first (so steering files are guarded from the very first subsequent edit), then the
seeded PRNG, the demo data pipeline, the data layer, the linear algebra helpers,
the two fit layers, the metrics layer, the public API, and finally the full
property-based and unit test suites. Every step builds on the previous one and ends
wired into the project; nothing is left orphaned.

All code is TypeScript (strict mode, `noUncheckedIndexedAccess: true`) running on
Node 22 / npm 10 under Windows PowerShell and cmd. npm scripts use `&&` (fine under
cmd.exe), `cross-env` for env vars, and `rimraf` for deletion. Property tests use
vitest + fast-check with `FC_RUNS` / `FC_SEED` env wiring; engine code never imports
fast-check.

Key design decisions carried into the tasks:

- EPV = min(n₁, n₀) / p_predictors (the **smaller** outcome class, dummies counted
  individually, intercept excluded).
- Numeric binary predictors whose two values are exactly `0` and `1` stay a single
  0/1 column; any other binary predictor uses treatment coding.
- `src/engine/random.ts` provides a seeded PRNG (mulberry32); CV fold assignment is
  deterministic given the seed.
- CV skips failed folds and reports `cvFoldsUsed` (0–5); if fewer than 3 folds
  succeed, the CV metric is `null`.
- `verify` uses `cross-env FC_RUNS=1000 vitest run`.
- `hook:guard` write-tool substrings: write, edit, create, delete, remove, move,
  rename, replace, append, shell, bash, powershell, command, execute; fail-open on
  any parse/runtime error (exit 0 + one-line stderr warning).
- `hook:log` exits 0 even when git is unavailable or the repo has no commits.

## Tasks

- [x] 1. Project scaffold, npm scripts, and Kiro hooks
  - Create the Vite + React 18 + TypeScript project at the workspace root with
    `tsconfig.json` (strict, `noUncheckedIndexedAccess: true`), `vite.config.ts`,
    `.eslintrc.cjs`, `.prettierrc`, and a minimal `src/main.tsx` entry so the build
    produces output
  - Install dependencies: `react`, `react-dom`, `papaparse`,
    `@types/react`, `@types/react-dom`, `@types/papaparse`; devDependencies:
    `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `fast-check`,
    `@testing-library/react`, `eslint`, `@typescript-eslint/parser`,
    `@typescript-eslint/eslint-plugin`, `prettier`, `rimraf`, `cross-env`
  - Add all 8 npm scripts (Req 1.2): `dev`, `build` (`tsc --noEmit && vite build`,
    Req 1.3), `test` (`vitest run`, Req 1.4), `test:engine` (runs only
    `src/engine` and `tests/properties` tests via `--config
    vitest.engine.config.ts`, Req 1.5), `verify` (`tsc --noEmit && eslint src
    tests && cross-env FC_RUNS=1000 vitest run`, Req 1.6, key design decision on
    cross-env), `certificate` (placeholder exiting 0 with a message that the
    certificate is provided by a later spec, Req 1.7), `hook:log`,
    `hook:guard`
  - Create `scripts/certificate-placeholder.mjs` so the `certificate` script runs
    (Req 1.7)
  - Create `vitest.config.ts` and `vitest.engine.config.ts` (narrowed include for
    `test:engine`) plus `tests/setup.ts` reading `FC_RUNS` (default 200) and
    `FC_SEED` from env, calling `fc.configureGlobal({ numRuns, seed, verbose })`
    so the seed prints on failure (Req 1.13)
  - Create `scripts/hook-log.mjs`: append an ISO timestamp and the output of
    `git diff --stat` to `docs/kiro-log.md` via `fs.appendFileSync`; wrap all git
    interaction in try/catch and always `exit(0)` even when git is unavailable or
    the repo has no commits (Req 1.9); create the `docs/kiro-log.md` placeholder
  - Create `scripts/hook-guard.mjs`: read a PreToolUse JSON event from stdin;
    treat the tool as a write action if its name/category contains (case
    insensitively) any of write, edit, create, delete, remove, move, rename,
    replace, append, shell, bash, powershell, command, execute; recursively
    collect every string value in `tool_input`, normalise backslashes to forward
    slashes and lowercase; match against normalised protected paths
    `.kiro/steering/statistics.md` and the `public/data/` prefix; exit 2 on a
    write to a protected file, exit 0 otherwise (Req 1.10, Req 1.11); fail-open —
    empty stdin, invalid JSON, or any thrown error exits 0 with a one-line stderr
    warning (Req 1.12)
  - The hook files already exist and must NOT be recreated or rewritten:
    `.kiro/hooks/guard-protected-files.json` (PreToolUse → `npm run hook:guard`)
    and `.kiro/hooks/session-log.json` (Stop → `npm run hook:log`) are present with
    `"enabled": false`. After both scripts work, change only `"enabled": false` to
    `"enabled": true` in those two files. Do not touch the other three hook files.
  - Create `tests/properties/arbitraries.ts` now (the shared fast-check generators
    listed in task 9.2), because the property tests in tasks 4.5, 6.2 and 7.3 import it
  - Verify Windows compatibility: no bash-only syntax, no inline env vars, no
    `rm -rf` (use `rimraf` or Node scripts) (Req 1.8)
  - _Requirements: 1.1–1.13_

- [ ] 2. Seeded PRNG — src/engine/random.ts
  - [ ] 2.1 Implement mulberry32 seeded PRNG
    - Export `mulberry32(seed: number): () => number` and a
      `shuffleInPlace<T>(arr: T[], rand: () => number): T[]` Fisher–Yates helper
      (used by CV fold assignment and, later, the Monte Carlo certificate)
    - Pure module: no React, no DOM, no network, no fast-check import (engine
      never imports dev dependencies — key design decision)
    - One-line JSDoc per export stating determinism guarantee (same seed → same
      sequence) (Req 7.3)
    - _Requirements: 7.2, 7.3, 7.5_
  - [ ] 2.2 Write unit tests for the PRNG
    - Test in `tests/unit/random.test.ts`: identical seeds produce identical
      sequences; different seeds diverge; shuffle is a permutation; distribution
      sanity (values in [0, 1))
    - _Requirements: 7.5_

- [ ] 3. Demo data pipeline — scripts/fetch-data.mjs
  - [ ] 3.1 Implement the UCI Heart Disease fetch-and-convert script
    - Download the processed Cleveland file of the UCI Heart Disease dataset
      (CC BY 4.0) using `node:https` (no curl, no bash redirection — Windows-safe)
      (Req 2.1)
    - Parse with papaparse in Node, rename columns to human-readable names per
      the UCI feature description (Req 2.1)
    - Add the binary outcome column `disease` defined as `num > 0`; treat the
      character `?` as a missing value in the output CSV (Req 2.2)
    - Write `public/data/heart-cleveland.csv` and `public/data/CITATION.md`
      containing the full dataset citation and the CC BY 4.0 license text
      (Req 2.3); the file is served statically with no runtime network calls
      (Req 2.4)
    - On download failure: exit non-zero with a descriptive error and never
      delete or overwrite a previously fetched
      `public/data/heart-cleveland.csv` (Req 2.5)
    - _Requirements: 2.1–2.5_
  - [ ] 3.2 Run the script and commit the bundled outputs
    - Execute `node scripts/fetch-data.mjs`; verify `public/data/heart-cleveland.csv`
      (header + 303 data rows; 6 rows contain a missing value in `ca` or `thal`,
      so 297 complete cases) and `public/data/CITATION.md`
      exist; if the download is not possible in this environment, verify the
      failure path exits non-zero and leaves any existing file intact
    - _Requirements: 2.3, 2.5_

- [ ] 4. Data layer — parse, typing, filter, design matrix
  - [ ] 4.1 Implement src/engine/data/parse.ts
    - `parseCSV(csv: string): ParsedDataset` — papaparse wrapper with
      `header: true, skipEmptyLines: true, dynamicTyping: false`; all values stay
      strings, numeric interpretation deferred to matrix.ts (Req 3.1)
    - _Requirements: 3.1_
  - [ ] 4.2 Implement src/engine/data/typing.ts
    - `inferColumnType(values, userHint?)` and `typeColumns(dataset,
      selectedCols, hints)` classifying columns: binary = exactly 2 distinct
      non-missing values; categorical = non-numeric OR ≤ 8 distinct integer
      values marked categorical by the user; otherwise continuous (Req 3.2)
    - Categorical levels sorted by descending frequency, ties broken by
      first-occurrence order; `levels[0]` is the treatment-coding reference level
      (Req 3.7)
    - _Requirements: 3.2, 3.7_
  - [ ] 4.3 Implement src/engine/data/filter.ts
    - `completeCaseFilter(rows, selectedCols)` dropping any row with
      `undefined`, empty string, or `"?"` in any selected column; return filtered
      rows and the dropped count (Req 3.3, Req 3.4, Req 3.10)
    - _Requirements: 3.3, 3.4, 3.10_
  - [ ] 4.4 Implement src/engine/data/matrix.ts
    - `buildDesignMatrix(rows, typedCols, outcomeName): DesignMatrix` — column 0
      intercept of 1s; raw `parseFloat` value for continuous predictors; numeric
      binary predictors whose two values are exactly `0` and `1` kept as a single
      0/1 column (key design decision); any other binary or categorical
      predictor treatment-coded with k−1 dummies (Req 3.8)
    - Binary outcome for logistic mapped to `{0, 1}` with the mapping recorded
      (design: `LogisticResult.positiveClass`); reject non-binary logistic
      outcomes with a `BAD_OUTCOME` EngineError (Req 3.5, Req 3.6)
    - Throw `EngineError` code `PARSE_ERROR` with a message naming the column and
      offending value if any post-filter value cannot convert to a finite float;
      guarantee no NaN or ±Infinity in any cell of `X` or element of `y`
      (Req 3.9)
    - Guarantee `X.length === y.length` — dropped rows remove outcome and all
      predictors together (Req 3.10)
    - _Requirements: 3.5, 3.6, 3.8, 3.9, 3.10_
  - [ ] 4.5 Write property test for CSV robustness
    - **Property 4: CSV robustness — no NaN in design matrix** (design
      Correctness Properties §4)
    - Test file: `tests/properties/csv-robustness.test.ts` — generate arbitrary
      string values, `"?"`, `undefined`, empty strings; run the full
      parse→filter→matrix pipeline; assert all cells finite and
      `X.length === y.length`
    - **Validates: Requirements 3.4, 3.9, 3.10**
  - [ ] 4.6 Write unit tests for the data layer
    - `tests/unit/parse-csv.test.ts` — known CSV strings, row count, column
      names; `tests/unit/column-typing.test.ts` — known distinct-value counts;
      `tests/unit/complete-case.test.ts` — controlled missing-value scenarios
      with dropped-row counts; matrix edge cases: 0/1 binary stays single
      column, non-numeric binary gets dummies, `?`/empty/undefined dropped
    - _Requirements: 3.1–3.10_

- [ ] 5. Linear algebra helpers — fit/qr.ts, fit/cholesky.ts
  - [ ] 5.1 Implement Householder QR (src/engine/fit/qr.ts)
    - `householderQR(X, y)` computing the reduced QR factorization without ever
      forming or inverting `XᵀX` (Req 4.1); back-solve `β = R⁻¹Qᵀy` by
      triangular back-substitution (`solveTriangular`)
    - Rank-deficiency detection: any `|R[j][j]| < 1e-10 · ‖X‖_F` returns an
      `EngineError` with code `RANK_DEFICIENT` (Req 4.7); `n ≤ p` returns
      `INSUFFICIENT_DATA`
    - Matrices as `Float64Array[]` row-major; pure functions, one-line JSDoc
    - _Requirements: 4.1, 4.7_
  - [ ] 5.2 Implement Cholesky (src/engine/fit/cholesky.ts)
    - `cholesky(A)` — Cholesky-Banachiewicz, returns `null` when not positive
      definite (any diagonal `L[j][j] ≤ 0`); `choleskyForwardBack(L, b)`
      solving via forward/back substitution
    - Callers treat `null` as near-separation and bail gracefully — no NaN
      propagation (Req 5.8)
    - _Requirements: 5.1, 5.8_
  - [ ] 5.3 Write unit tests for the linear algebra helpers
    - `tests/unit/qr-cholesky.test.ts`: QR on known matrices (β recovered
      exactly for well-conditioned X); rank-deficient input → `RANK_DEFICIENT`;
      non-PD matrix → `cholesky` returns `null`; `n ≤ p` → `INSUFFICIENT_DATA`
    - _Requirements: 4.1, 4.7, 5.1_

- [ ] 6. OLS fit and linear metrics — fit/ols.ts
  - [ ] 6.1 Implement the OLS orchestrator
    - Call `householderQR` → β, R; residuals `e = y − Xβ`;
      `σ² = RSS/(n−p)` with p = number of design-matrix columns (Req 4.2)
    - Recover `diag((XᵀX)⁻¹)` via back-solving identity columns against R
      (never inverting XᵀX directly), then `se_j = sqrt(σ² · (XᵀX)⁻¹[j][j])`
      (Req 4.2)
    - Apparent R², adjusted R², RMSE — every in-sample metric key contains
      `apparent` (Req 4.3, Req 4.5)
    - 5-fold CV RMSE with a fixed seed via `src/engine/random.ts` (Req 4.4);
      `cvSeed` stored in the result for later certificate reproduction
    - Return `OlsResult | EngineError` following the design interfaces
    - _Requirements: 4.1–4.7_
  - [ ] 6.2 Write property test for OLS normal equations
    - **Property 2: OLS normal equations** (design Correctness Properties §2)
    - Test file: `tests/properties/ols-normal-equations.test.ts` — `datasetArb`
      with full-rank X (checked during generation); call `fitOLS`; compute
      `‖Xᵀe‖∞ / ‖X‖_F` and assert < 1e-8
    - **Validates: Requirements 4.1, 4.6**
  - [ ] 6.3 Write property tests for apparent labelling and determinism
    - **Property 5: Apparent metric labelling invariant** — test file
      `tests/properties/apparent-metric-labels.test.ts` (OLS half): every
      in-sample metric key contains `apparent`
    - **Property 6: Deterministic fit reproducibility** — test file
      `tests/properties/deterministic-fit.test.ts` (OLS half): run `fitOLS`
      twice with the same seed, assert deep-equal
      `coefficients`, `metrics`, `droppedRows`
    - **Validates: Requirements 4.5, 7.5**
  - [ ] 6.4 Write unit tests for OLS
    - `tests/unit/ols-known-values.test.ts` — simple 2-variable OLS with
      analytically known β, SE, R²; rank-deficient → `RANK_DEFICIENT`;
      `n ≤ p` → `INSUFFICIENT_DATA`
    - _Requirements: 4.2, 4.3, 4.7_

- [ ] 7. Logistic fit and separation check — fit/logistic.ts, fit/separation.ts
  - [ ] 7.1 Implement IRLS / Newton–Raphson (src/engine/fit/logistic.ts)
    - Start at β = 0; iterate `β ← β + (XᵀWX)⁻¹ Xᵀ(y − μ)` with
      `W = diag(μ(1−μ))`, solving each step via Cholesky (Req 5.1)
    - Convergence: `max|Δβ| < 1e-8` or relative deviance change `< 1e-10`;
      give up after 50 iterations with a clear `NOT_CONVERGED` error (Req 5.2,
      Req 5.3)
    - Numerically stable `expit(z)` (z ≥ 0 branch and z < 0 branch) and `logit`
      exactly as defined in the Glossary / statistics.md §2 (Req 5.6)
    - Non-finite guard: if any entry of β is not finite, return `NOT_CONVERGED`;
      NaN/Infinity never propagate into returned coefficients (Req 5.8)
    - Cholesky `null` (non-PD information matrix) treated as near-separation:
      flag rather than emit NaN (design Error Handling)
    - Standard errors from `(XᵀWX)⁻¹` at convergence (Req 5.5)
    - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 5.8, 5.9_
  - [ ] 7.2 Implement the separation check (src/engine/fit/separation.ts)
    - `checkSeparation(beta, X)`: standardize each predictor column (excluding
      intercept) to unit variance; flag if any `|b_j_standardized| > 50` (Req
      5.4, Standardized Scale)
    - Flag if fitted μ is within 1e-10 of 0 or 1 for more than 5% of rows (Req
      5.4)
    - On flag: `separationFlag = true`, `safeForNomogram = false`, message
      `"complete or quasi-complete separation: estimates are unreliable"` (Req
      5.4)
    - _Requirements: 5.4_
  - [ ] 7.3 Write property test for the logistic 2×2 closed form
    - **Property 1: Logistic 2×2 closed form** (design Correctness
      Properties §1)
    - Test file: `tests/properties/logistic-closed-form.test.ts` — `table2x2Arb`
      (all cells > 0) → build design matrix (single 0/1 predictor, key design
      decision), call `fitLogistic`, assert intercept = `log(n₀₁/n₀₀)` and
      slope = `log((n₁₁·n₀₀)/(n₁₀·n₀₁))` within absolute tolerance 1e-7
    - **Validates: Requirements 5.1, 5.7**
  - [ ] 7.4 Write property test for expit/logit round trip
    - **Property 3: expit/logit round trip** (design Correctness Properties §3)
    - Test file: `tests/properties/expit-logit-roundtrip.test.ts` — `zArb`
      draws z in [−30, 30]; assert `logit(expit(z))` within 1e-9 of z and
      `expit(z)` strictly inside (0, 1)
    - **Validates: Requirements 5.6**
  - [ ] 7.5 Write unit tests for logistic convergence and separation
    - `tests/unit/logistic-convergence.test.ts` — convergence on well-behaved
      data; error on 50-iteration timeout; `tests/unit/separation-check.test.ts`
      — large standardized coefficients and extreme fitted μ trigger the flag;
      `safeForNomogram` false when flagged
    - _Requirements: 5.3, 5.4, 5.9_

- [ ] 8. Model quality metrics — fit/metrics.ts
  - [ ] 8.1 Implement AUC, Brier, EPV
    - `computeAUC(probs, labels)` by the Mann–Whitney formulation, O(n log n)
      via sort with tie handling `0.5 · I(p_i = p_j)` (Req 6.1)
    - `computeBrier(probs, labels) = Σ(pᵢ − yᵢ)²/n`, labelled apparent (Req 6.3)
    - `computeEPV(dm)`: **EPV = min(n₁, n₀) / p_predictors** — the smaller
      outcome class (key design decision), dummies counted individually,
      intercept excluded; `lowEpvWarning: true` when EPV < 10 (Req 6.4)
    - Every in-sample metric key contains `apparent`; every number is computed
      from data and fit, no hard-coded values (Req 6.5, Req 6.6)
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6_
  - [ ] 8.2 Implement 5-fold cross-validation
    - `computeCV_OLS(dm, seed)`: shuffle once with the seeded PRNG (not
      stratified), 5 folds, fit on 4 / predict on 1, accumulate RMSE (Req 4.4)
    - `computeCV_Logistic(dm, seed)`: stratified folds — separate positive and
      negative indices, shuffle each with the fixed seed, interleave into 5
      folds; AUC per fold, averaged (Req 6.2)
    - Failed folds (rank deficiency, non-convergence, separation within the
      fold) are skipped; report `cvFoldsUsed` (0–5); if fewer than 3 folds
      succeed the CV metric is `null` (key design decision)
    - Deterministic: same seed → same folds (Req 7.5)
    - _Requirements: 4.4, 6.2, 7.5_
  - [ ] 8.3 Wire metrics into the fit results
    - `fitOLS` and `fitLogistic` populate their metric objects from
      `metrics.ts`; apparent keys carry `apparent`; logistic results carry EPV
      and `lowEpvWarning`; both carry `cvSeed`
    - _Requirements: 4.3, 4.4, 4.5, 6.1–6.6_
  - [ ] 8.4 Write property tests for metrics
    - **Property 5: Apparent metric labelling invariant** — test file
      `tests/properties/apparent-metric-labels.test.ts` (logistic half): every
      in-sample metric key contains `apparent`
    - **Property 6: Deterministic fit reproducibility** — test file
      `tests/properties/deterministic-fit.test.ts` (logistic half): run
      `fitLogistic` twice with the same seed, assert deep-equal
    - **Validates: Requirements 4.5, 6.5, 7.5**
  - [ ] 8.5 Write unit tests for metrics
    - `tests/unit/auc-brute-force.test.ts` — small dataset, AUC verified by
      brute-force O(n²) comparison; Brier on hand-computed example; EPV with
      290 events / 10 non-events gives 10 as the effective class size (key
      design decision); stratified CV determinism
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [ ] 9. Public API and shared arbitraries
  - [ ] 9.1 Implement src/engine/index.ts
    - Re-export `parseCSV`, `typeColumns`, `completeCaseFilter`,
      `buildDesignMatrix`, `fitOLS`, `fitLogistic` plus all public types
      (`ParsedDataset`, `TypedColumn`, `ColumnType`, `DesignMatrix`,
      `OlsResult`, `OlsMetrics`, `LogisticResult`, `LogisticMetrics`,
      `FitResult`, `FitOutcome`, `EngineError`, `ModelMetrics`,
      `CoefficientEstimate`); no default exports (Req 7.1)
    - One-line JSDoc per exported symbol stating units/conventions (Req 7.3)
    - Every module under `src/engine/` contains no React imports, no DOM
      access, no network calls; all functions pure (Req 7.2)
    - Fit and parse failures return descriptive typed errors — no silent
      fallbacks (Req 7.4)
    - _Requirements: 7.1–7.4_
  - [ ] 9.2 Review and complete tests/properties/arbitraries.ts (created in task 1)
    - Shared fast-check generators per the design: `finiteDouble(lo, hi)`,
      `coeffArb` (|b| ≥ 1e-6 in [−5, 5]), `kArb` (1–6), `predictorRangeArb`
      (width ≥ 1e-3), `datasetArb` (n 50–400, k 1–6, X full-rank checked in
      generation), `table2x2Arb` (all cells 1–100), `zArb` (−30 to 30)
    - _Requirements: 4.6, 5.7, 5.6 (test infrastructure supporting those
      properties)_
  - [ ] 9.3 Write API-level unit tests
    - `tests/unit/engine-api.test.ts`: public API exports exist and are typed;
      error paths (`BAD_OUTCOME`, `RANK_DEFICIENT`, `NOT_CONVERGED`,
      `INSUFFICIENT_DATA`, `PARSE_ERROR`) all reachable with descriptive
      messages; purity smoke check — importing `src/engine/index.ts` does not
      touch `window`/`document`
    - _Requirements: 7.1, 7.2, 7.4_

- [ ] 10. Full property and unit test suite wired
  - [ ] 10.1 Complete all seven property test files
    - Ensure all of `tests/properties/` exists and passes:
      `logistic-closed-form.test.ts` (Property 1, Req 5.1/5.7),
      `ols-normal-equations.test.ts` (Property 2, Req 4.1/4.6),
      `expit-logit-roundtrip.test.ts` (Property 3, Req 5.6),
      `csv-robustness.test.ts` (Property 4, Req 3.4/3.9/3.10),
      `apparent-metric-labels.test.ts` (Property 5, Req 4.5/6.5),
      `deterministic-fit.test.ts` (Property 6, Req 7.5),
      `hook-guard-property.test.ts` (Property 7, Req 1.10/1.11)
    - Each file starts with a `// Validates: model-engine Requirement X.Y`
      comment per structure.md
    - `hook-guard-property.test.ts`: generate arbitrary nested `tool_input`
      events, spawn `scripts/hook-guard.mjs` as a child process, assert exit
      code 2 on protected writes and 0 otherwise (fail-open cases: empty stdin,
      invalid JSON → 0)
    - _Requirements: 1.10, 1.11, 3.9, 4.6, 5.6, 5.7, 6.5, 7.5_
  - [ ] 10.2 Complete all unit test files
    - Ensure `tests/unit/` covers: `parse-csv`, `column-typing`,
      `complete-case`, `ols-known-values`, `logistic-convergence`,
      `separation-check`, `auc-brute-force`, `hook-guard-examples` (empty stdin
      → 0; protected path → 2; unprotected path → 0), plus the files from
      tasks 2.2, 5.3, 6.4, 7.5, 8.5, 9.3
    - `hook-guard-examples.test.ts` spawns the script as a child process on
      Windows (PowerShell/cmd compatible)
    - _Requirements: 1.10, 1.12, 3.x, 4.x, 5.x, 6.x, 7.x (error and edge
      paths)_
  - [ ] 10.3 Wire the demo dataset into an engine integration test
    - `tests/unit/heart-cleveland.test.ts` (optional if the dataset was
      fetched in task 3.2): load `public/data/heart-cleveland.csv` through the
      public API, type columns, run `fitLogistic` with `disease` as outcome and
      3–6 predictors, assert convergence, finite coefficients, apparent AUC in
      [0.5, 1], and EPV reported; skip gracefully when the CSV is absent
    - _Requirements: 2.4, 3.1–3.10, 5.1–5.9, 6.1–6.6_
  - [ ] 10.4 Final wiring and full verification
    - Run `npm run build`, `npm run test:engine`, and `npm run verify`
      (`cross-env FC_RUNS=1000 vitest run`); all must pass with zero TypeScript
      errors, zero lint errors, and all property + unit tests green
    - Run `node scripts/hook-guard.mjs` with a synthetic protected-write event
      piped to stdin and confirm exit 2; with an unprotected event confirm
      exit 0; with garbage confirm exit 0
    - Confirm `npm run certificate` placeholder exits 0 with its message
    - Ensure all tests pass, ask the user if questions arise.

## Notes

- Test sub-tasks are NOT optional in this project: properties are the product's
  confidence layer (see testing.md) and the accuracy certificate depends on them.
- Each task references specific requirements for traceability.
- Property test sub-tasks are placed directly after the implementation they
  test so failures surface early (tasks 4.5, 6.2, 7.3, 7.4, 8.4).
- Engine code never imports `fast-check` or React; all randomized behaviour
  flows through `src/engine/random.ts` with explicit seeds.
- CV determinism: the same `cvSeed` always reproduces the same folds on the
  same dataset — required by the later accuracy-certificate spec.
- `public/data/` and `.kiro/steering/statistics.md` are protected files; the
  guard hook wired in task 1 blocks writes to them from agent tool calls.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2"] },
    { "id": 3, "tasks": ["4.1", "4.2", "4.3", "4.4"] },
    { "id": 4, "tasks": ["4.5", "4.6", "5.1", "5.2"] },
    { "id": 5, "tasks": ["5.3"] },
    { "id": 6, "tasks": ["6.1"] },
    { "id": 7, "tasks": ["6.2", "6.3", "6.4", "7.1"] },
    { "id": 8, "tasks": ["7.2"] },
    { "id": 9, "tasks": ["7.3", "7.4", "7.5", "8.1"] },
    { "id": 10, "tasks": ["8.2"] },
    { "id": 11, "tasks": ["8.3"] },
    { "id": 12, "tasks": ["8.4", "8.5", "9.1", "9.2"] },
    { "id": 13, "tasks": ["9.3"] },
    { "id": 14, "tasks": ["10.1", "10.2", "10.3"] },
    { "id": 15, "tasks": ["10.4"] }
  ]
}
```
