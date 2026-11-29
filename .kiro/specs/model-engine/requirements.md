# Requirements Document

## Introduction

Model-engine is the statistical core of Necronomogram: a pure-TypeScript engine that loads a CSV, types its columns, builds a design matrix, and fits linear (OLS) or logistic (IRLS) regression, producing coefficients, standard errors, and model-quality metrics exactly as specified in `.kiro/steering/statistics.md` section 2. It also establishes the project scaffold (Vite + React 18 + TypeScript strict, vitest + fast-check, ESLint, Prettier, papaparse), the required npm scripts including the `hook:guard` protected-file gate, and one bundled demo dataset (UCI Heart Disease, Cleveland) fetched and converted by a Node script. This spec explicitly excludes nomogram geometry, the accuracy certificate, and all UI; those are separate specs.

## Glossary

- **Model_Engine**: the pure TypeScript code under `src/engine/` (data, fit layers and public API) that this spec covers.
- **Scaffold**: the npm project created at the workspace root (Vite, React 18, TypeScript, vitest, fast-check, ESLint, Prettier, papaparse) with the npm scripts required by `.kiro/steering/tech.md`.
- **Design Matrix**: the matrix `X` with an intercept column and one column per predictor encoding, built from the selected columns after complete-case filtering.
- **Complete-Case Analysis**: dropping every row that has a missing value in the outcome or any selected predictor, and reporting the number of dropped rows.
- **Binary Column**: a column with exactly 2 distinct non-missing values.
- **Categorical Column**: a column that is non-numeric, or numeric with ≤ 8 distinct integer values that the user marks as categorical.
- **Continuous Column**: a column that is neither binary-typed-as-outcome nor categorical; numeric values used directly.
- **Treatment Coding**: dummy coding of a categorical predictor with the most frequent level as the reference level (coefficient 0).
- **OLS**: ordinary least squares linear regression solved via Householder QR.
- **IRLS**: iteratively reweighted least squares (Newton–Raphson) for logistic regression, with Cholesky solves.
- **Standardized Scale**: the scale on which the separation check `|b_j| > 50` is evaluated, i.e. coefficients of the standardized (unit-variance) predictors.
- **Apparent Metric**: a metric computed on the training data itself; always labelled "apparent" in output.
- **CV AUC / CV RMSE**: 5-fold cross-validated metric, stratified for AUC, with a fixed seed.
- **EPV**: events per variable, the number of outcome events divided by the number of estimated predictor coefficients.
- **Protected File**: `.kiro/steering/statistics.md` or any file under `public/data/`.
- **Demo Dataset**: the UCI Heart Disease Cleveland processed file, converted to `public/data/heart-cleveland.csv` with a `disease` binary outcome.
- **expit / logit**: the numerically stable logistic inverse-link `expit(z) = 1/(1+e^{−z})` (for z ≥ 0; `e^{z}/(1+e^{z})` for z < 0) and its inverse.

## Requirements

### Requirement 1: Project Scaffold

**User Story:** As a developer, I want a fully configured Vite + React 18 + TypeScript project with the mandated tooling and npm scripts, so that all later specs build on a working, hook-compatible foundation.

#### Acceptance Criteria

1. THE Scaffold SHALL be a Vite project with React 18, TypeScript in strict mode with `noUncheckedIndexedAccess: true`, vitest, fast-check, ESLint with typescript-eslint, Prettier, and papaparse as dependencies.
2. THE Scaffold SHALL provide the npm scripts `dev`, `build`, `test`, `test:engine`, `verify`, `certificate`, `hook:log`, and `hook:guard` with the behaviours defined in `.kiro/steering/tech.md`.
3. WHEN `npm run build` is executed, THE Scaffold SHALL run the TypeScript type-check and then produce a production build.
4. WHEN `npm run test` is executed, THE Scaffold SHALL run all vitest tests once (no watch mode).
5. WHEN `npm run test:engine` is executed, THE Scaffold SHALL run only the tests of `src/engine` and `tests/properties`.
6. WHEN `npm run verify` is executed, THE Scaffold SHALL run `tsc --noEmit`, ESLint, and the full test suite, and succeed only if all three pass.
7. WHILE `certificate` and UI-related code are not yet implemented, THE Scaffold SHALL keep the `certificate` script runnable as a placeholder that exits 0 with a message stating that the certificate is provided by a later spec.
8. WHERE a script is run on Windows, THE Scaffold SHALL make every npm script and Node script work under PowerShell and cmd without bash-only syntax (no `&&` inside npm scripts, no `rm -rf`; use `rimraf` or Node scripts).
9. WHEN `npm run hook:log` is executed, THE Scaffold SHALL append a timestamp and the output of `git diff --stat` to `docs/kiro-log.md` via a Node script, and SHALL exit 0 even when git is unavailable or the repository has no commits yet (a logging hook must never disturb the agent).
10. WHEN `npm run hook:guard` receives a PreToolUse event JSON on stdin, THE Scaffold SHALL exit with code 2 if the event describes a write to a Protected File, and exit with code 0 otherwise.
11. THE `hook:guard` script SHALL NOT depend on one exact event field name: it SHALL treat the tool as a write if the tool name/category indicates a write, edit, create, delete, move or shell action, and it SHALL search every string value inside `tool_input` (recursively) for a Protected File path, after normalising backslashes to forward slashes and ignoring case.
12. IF stdin is empty, is not valid JSON, or the script itself throws, THEN `hook:guard` SHALL exit 0 and print a one-line warning to stderr (fail open), so that a broken guard can never block every tool call.
13. THE Scaffold SHALL configure vitest so property tests read the run count from env `FC_RUNS` (default 200) and the seed from env `FC_SEED`, and print the seed on failure.

### Requirement 2: Demo Data Pipeline

**User Story:** As a clinical researcher, I want a bundled, correctly licensed demo dataset, so that I can try the engine without my own data and see the provenance of the demo data.

#### Acceptance Criteria

1. WHEN `node scripts/fetch-data.mjs` is executed with network access, THE Script SHALL download the processed Cleveland file of the UCI Heart Disease dataset (CC BY 4.0) and convert it to CSV with readable column names.
2. THE Script SHALL add a binary outcome column `disease` defined as `num > 0` and SHALL treat the character `?` as a missing value in the output CSV.
3. THE Script SHALL write `public/data/heart-cleveland.csv` and `public/data/CITATION.md` containing the full dataset citation and the CC BY 4.0 license text.
4. WHEN `npm run build` or any runtime code executes, THE Demo Dataset SHALL be served as a static bundled file under `public/data/` with no runtime network calls.
5. IF the download fails, THEN THE Script SHALL exit with a non-zero code and a descriptive error, and SHALL NOT delete or overwrite a previously fetched `public/data/heart-cleveland.csv`.

### Requirement 3: CSV Parsing and Column Typing

**User Story:** As a researcher, I want robust CSV parsing and column typing, so that any reasonable CSV produces a correctly typed design matrix without silent NaNs.

#### Acceptance Criteria

1. WHEN a CSV is provided by the user or bundled as demo data, THE Model_Engine SHALL parse it with papaparse into rows of values keyed by column name.
2. THE Model_Engine SHALL type each selected column as Binary, Categorical, or Continuous according to the Glossary rules (binary: exactly 2 distinct non-missing values; categorical: non-numeric or ≤ 8 distinct integer values marked categorical by the user; otherwise continuous).
3. WHEN a column has any missing value, THE Model_Engine SHALL treat the missing entries as missing and count them toward the complete-case filter.
4. THE Model_Engine SHALL apply Complete-Case Analysis on the selected columns (outcome plus chosen predictors) and report the number of dropped rows to the caller.
5. IF the outcome column chosen for logistic regression has more or fewer than 2 distinct non-missing values, THEN THE Model_Engine SHALL return a descriptive error refusing the fit.
6. WHEN a binary outcome is used for logistic regression, THE Model_Engine SHALL map it to {0, 1} and report which original value maps to 1.
7. THE Model_Engine SHALL apply Treatment Coding to each Categorical predictor, using the most frequent level (ties broken deterministically, e.g. by first occurrence order) as the reference level.
8. THE Model_Engine SHALL build the Design Matrix with an intercept column of 1s followed by one column per predictor encoding (raw value for Continuous, dummy columns for Categorical).
9. FOR ALL parsed inputs, THE Design Matrix produced by the Model_Engine SHALL contain only finite numbers: no NaN or ±Infinity entry ever appears in any matrix cell or outcome vector (correctness property: CSV robustness).
10. WHEN a row is dropped by complete-case filtering, THE Model_Engine SHALL drop the entire row (outcome and all predictors) so that `X` and `y` always have equal, consistent lengths.

### Requirement 4: OLS Linear Regression

**User Story:** As a researcher, I want a numerically stable linear regression fit, so that I get trustworthy coefficients and standard errors.

#### Acceptance Criteria

1. WHEN a numeric outcome and 1 to 6 selected predictors are provided, THE Model_Engine SHALL solve OLS via Householder QR on the Design Matrix, never forming or inverting `XᵀX` directly.
2. THE Model_Engine SHALL report for each coefficient: estimate, standard error computed as `sqrt(σ² · diag((XᵀX)⁻¹))` with `σ² = RSS/(n−p)`, where `p` is the number of columns of the Design Matrix.
3. THE Model_Engine SHALL report apparent R², adjusted R², and RMSE.
4. THE Model_Engine SHALL report 5-fold cross-validated RMSE computed with a fixed seed.
5. THE Model_Engine SHALL label every in-sample metric with the word "apparent" in the returned metric object.
6. FOR ALL datasets and designs fitted, the residual vector `e = y − Xβ` produced by the Model_Engine SHALL be orthogonal to every column of `X`: `|Xᵀe|∞ < 1e-8 · scale`, where scale is a suitable norm of `X` (correctness property: OLS normal equations).
7. IF the Design Matrix is rank-deficient or `n ≤ p`, THEN THE Model_Engine SHALL return a descriptive error instead of a degenerate fit.

### Requirement 5: Logistic Regression (IRLS)

**User Story:** As a clinical researcher, I want a logistic fit with reliable convergence and an explicit separation check, so that unreliable estimates are never silently presented.

#### Acceptance Criteria

1. WHEN a binary outcome and 1 to 6 selected predictors are provided, THE Model_Engine SHALL fit logistic regression by IRLS / Newton–Raphson starting at β = 0, iterating `β ← β + (XᵀWX)⁻¹ Xᵀ(y − μ)` with `W = diag(μ(1−μ))` and solving each step via Cholesky.
2. THE Model_Engine SHALL declare convergence when `max|Δβ| < 1e-8` or the relative deviance change is `< 1e-10`.
3. IF 50 iterations pass without convergence, THEN THE Model_Engine SHALL stop and return a clear error stating that the fit did not converge.
4. AFTER convergence, the Model_Engine SHALL run the separation check: if any `|b_j| > 50` on the Standardized Scale, or any fitted μ is within 1e-10 of 0 or 1 for more than 5% of rows, THEN THE Model_Engine SHALL flag the fit with "complete or quasi-complete separation: estimates are unreliable" and SHALL mark the fit as unusable for nomogram drawing by downstream consumers.
5. THE Model_Engine SHALL compute standard errors from `(XᵀWX)⁻¹` at convergence.
6. THE Model_Engine SHALL compute `expit` and `logit` in the numerically stable form defined in the Glossary, and FOR ALL z in [−30, 30], `logit(expit(z))` SHALL equal z within 1e-9 and `expit(z)` SHALL lie strictly inside (0, 1) (correctness property: expit/logit round trip).
7. WHEN one single binary predictor x ∈ {0,1} is fitted and all four cells of the 2×2 table are non-zero, writing `n_xy` for the number of rows with predictor value x and outcome y, THE Model_Engine's IRLS intercept SHALL equal `log(n_01 / n_00)` and its slope SHALL equal `log((n_11 · n_00) / (n_10 · n_01))`, each within an absolute tolerance of 1e-7 (the IRLS stopping rule is 1e-8 on the coefficients, so 1e-9 would make the property flaky) (correctness property: Logistic 2×2 closed form).
8. THE Model_Engine SHALL return for each iteration the deviance only when needed for the convergence test, and never let non-finite intermediate values (NaN, ±Infinity) propagate into the returned coefficients.
9. THE engine-level predictor count is 1 to 6; the 2-to-6 limit in product.md applies to drawing nomograms (a later spec), not to fitting.

### Requirement 6: Logistic Model Quality Metrics

**User Story:** As a researcher, I want honest, computed model-quality numbers, so that I can judge the model before charting it.

#### Acceptance Criteria

1. THE Model_Engine SHALL report the apparent AUC computed by the Mann–Whitney formulation on the fitted in-sample probabilities.
2. THE Model_Engine SHALL report a 5-fold cross-validated AUC using stratified folds and a fixed seed.
3. THE Model_Engine SHALL report the Brier score on the training data, labelled apparent.
4. THE Model_Engine SHALL compute EPV (events per variable) and IF EPV < 10, THE Model_Engine SHALL include a low-EPV warning in the returned metrics.
5. THE Model_Engine SHALL label every in-sample metric with the word "apparent" in the returned metric object.
6. THE Model_Engine SHALL compute every reported number from the data and the fit; hard-coded metric values are excluded.

### Requirement 7: Public Engine API and Purity

**User Story:** As the developer of later specs (nomogram, certificate, UI), I want a small, pure, documented public API, so that consumers can fit models without depending on internals or the DOM.

#### Acceptance Criteria

1. THE Model_Engine SHALL expose from `src/engine/index.ts` a small public API covering: dataset loading (parse + type + filter), fit selection (OLS or logistic), fit results (coefficients, standard errors, separation flag), and metrics.
2. WHERE any module under `src/engine/` is compiled, THE Model_Engine SHALL contain no React imports, no DOM access, and no network calls; all functions SHALL be pure.
3. THE Model_Engine SHALL document each exported function with a one-line JSDoc stating the units or conventions of its inputs and outputs.
4. WHEN a fit or parse fails, THE Model_Engine SHALL return descriptive errors (typed error results or thrown `Error`s with explanatory messages), never silent fallbacks.
5. THE Model_Engine SHALL produce identical results for identical inputs, using fixed seeds for every randomized step (CV fold assignment, any resampling), so that repeated runs are reproducible.

## Out of Scope

- Nomogram geometry: `src/engine/nomogram/` (points layout, alignment layout, ticks, scales) is a separate spec.
- Accuracy certificate and Monte Carlo reading-error audit: `src/engine/verify/` and the `certificate` script's real implementation are a separate spec.
- All UI code: `src/ui/`, pages, ruler interaction, print/SVG export are a separate spec.
- Model types beyond linear and logistic regression with main effects (no interactions, no splines).
