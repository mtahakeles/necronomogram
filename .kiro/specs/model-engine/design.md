# Design Document

## Overview

The `model-engine` spec delivers the statistical core of the Necronomogram application:
a **pure TypeScript library** (zero React, zero DOM, zero network at runtime) that
takes a CSV, infers column types, constructs a design matrix, and fits either an OLS
linear regression (Householder QR) or a logistic regression (IRLS / Newton–Raphson with
Cholesky solves).  It also establishes the entire project scaffold (Vite + React 18 +
TypeScript strict, vitest + fast-check, ESLint, Prettier, papaparse), the required npm
scripts, the two Kiro hooks (`hook:log`, `hook:guard`), and the bundled UCI Heart Disease
demo dataset.

Nomogram geometry, the accuracy certificate, and all UI are **explicitly out of scope**
for this spec.

---

## Architecture

```mermaid
graph TD
    subgraph "src/engine/"
        PARSE["data/parse.ts<br/>papaparse wrapper"]
        TYPE["data/typing.ts<br/>column type inference"]
        FILTER["data/filter.ts<br/>complete-case filter"]
        MATRIX["data/matrix.ts<br/>design matrix builder"]
        QR["fit/qr.ts<br/>Householder QR"]
        CHOL["fit/cholesky.ts<br/>Cholesky solve"]
        OLS["fit/ols.ts<br/>OLS fit + metrics"]
        LOGISTIC["fit/logistic.ts<br/>IRLS fit"]
        SEP["fit/separation.ts<br/>separation check"]
        METRICS["fit/metrics.ts<br/>AUC, CV, Brier, EPV"]
        INDEX["index.ts<br/>public API"]
    end

    subgraph "scripts/"
        FETCH["fetch-data.mjs<br/>UCI dataset download"]
        HOOKLOG["hook-log.mjs<br/>kiro-log append"]
        HOOKGUARD["hook-guard.mjs<br/>protected-file gate"]
    end

    subgraph "tests/"
        PROPS["properties/<br/>fast-check suites"]
        UNITS["unit/<br/>example-based tests"]
        ARB["properties/arbitraries.ts<br/>shared generators"]
    end

    PARSE --> TYPE
    TYPE --> FILTER
    FILTER --> MATRIX
    MATRIX --> OLS
    MATRIX --> LOGISTIC
    QR --> OLS
    CHOL --> LOGISTIC
    LOGISTIC --> SEP
    LOGISTIC --> METRICS
    OLS --> METRICS
    OLS --> INDEX
    LOGISTIC --> INDEX
    METRICS --> INDEX

    ARB --> PROPS
    PROPS -.->|"test"| INDEX
    UNITS -.->|"test"| INDEX
```

### Data-flow summary

1. **Parse** — papaparse turns a raw CSV string into `RawRow[]`.
2. **Type** — each selected column is classified as `Binary`, `Categorical`, or `Continuous`.
3. **Filter** — rows with any missing value in the selected columns are dropped; the count is returned.
4. **Matrix** — the design matrix `X` (intercept + encodings) and outcome vector `y` are assembled.
5. **Fit** — OLS uses `fit/qr.ts`; logistic uses `fit/logistic.ts` (which calls `fit/cholesky.ts`).
6. **Post-fit** — `fit/separation.ts` runs the separation check; `fit/metrics.ts` computes quality numbers.
7. **API** — `index.ts` re-exports the three entry points: `parseCSV`, `fitOLS`, `fitLogistic`.

---

## Components and Interfaces

### Key TypeScript interfaces

```typescript
// ------------------------------------------------------------------ column typing
export type ColumnType = "binary" | "categorical" | "continuous";

export interface TypedColumn {
  name: string;
  type: ColumnType;
  /** For categorical columns: levels sorted by descending frequency; [0] is the reference. */
  levels?: string[];
  /** For binary columns: the two distinct raw values. */
  binaryValues?: [string, string];
}

// ------------------------------------------------------------------ parsed dataset
export interface RawRow {
  [columnName: string]: string | undefined; // papaparse output
}

export interface ParsedDataset {
  rows: RawRow[];
  columnNames: string[];
}

// ------------------------------------------------------------------ design matrix
export interface DesignMatrix {
  /** n × p matrix (intercept in column 0). Stored row-major as Float64Array[]. */
  X: Float64Array[];
  /** Length-n outcome vector. */
  y: Float64Array;
  /** Number of rows dropped by complete-case analysis. */
  droppedRows: number;
  /** Column descriptors for X (index 0 = intercept). */
  columns: Array<{ name: string; level?: string }>;
}

// ------------------------------------------------------------------ fit results
export interface CoefficientEstimate {
  name: string;
  estimate: number;
  se: number;
}

export interface OlsResult {
  kind: "ols";
  coefficients: CoefficientEstimate[];
  /** Apparent (in-sample) metrics — key names contain "apparent". */
  metrics: OlsMetrics;
  droppedRows: number;
}

export interface OlsMetrics {
  apparentR2: number;
  apparentAdjR2: number;
  apparentRMSE: number;
  cvRMSE: number; // 5-fold, fixed seed
}

export interface LogisticResult {
  kind: "logistic";
  coefficients: CoefficientEstimate[];
  /** Apparent (in-sample) metrics — key names contain "apparent". */
  metrics: LogisticMetrics;
  separationFlag: boolean;
  separationMessage?: string;
  /** When separationFlag is true, downstream nomogram drawing must be skipped. */
  safeForNomogram: boolean;
  droppedRows: number;
  /** Original value mapped to 1. */
  positiveClass: string;
}

export interface LogisticMetrics {
  apparentAUC: number;
  cvAUC: number;      // 5-fold stratified, fixed seed
  apparentBrier: number;
  epv: number;
  lowEpvWarning: boolean;
}

export type FitResult = OlsResult | LogisticResult;

// ------------------------------------------------------------------ errors
export interface EngineError {
  kind: "error";
  code:
    | "RANK_DEFICIENT"
    | "NOT_CONVERGED"
    | "SEPARATION"
    | "BAD_OUTCOME"
    | "PARSE_ERROR"
    | "INSUFFICIENT_DATA";
  message: string;
}

export type FitOutcome = FitResult | EngineError;

// ------------------------------------------------------------------ model metrics union (for consumers)
export type ModelMetrics = OlsMetrics | LogisticMetrics;
```

### Module breakdown

#### `src/engine/data/parse.ts`

Thin papaparse wrapper.  Accepts a CSV string (or `File` reference resolved by the
caller), runs `papaparse.parse` with `header: true, skipEmptyLines: true,
dynamicTyping: false`.  Returns `ParsedDataset`.  All values remain as strings at this
stage — numeric interpretation is deferred to `matrix.ts`.

**Key export:** `parseCSV(csv: string): ParsedDataset`

#### `src/engine/data/typing.ts`

Classifies each selected column using the rules from `statistics.md §1`:

| Rule | Type |
|---|---|
| Exactly 2 distinct non-missing values | `binary` |
| Non-numeric OR ≤ 8 distinct integer values AND user marks as categorical | `categorical` |
| Otherwise | `continuous` |

For categorical columns, levels are sorted by descending frequency; ties are broken by
first-occurrence order.  The first entry of `levels[]` is the reference level (coefficient
= 0 in treatment coding).

**Key exports:**
- `inferColumnType(values: (string|undefined)[], userHint?: "categorical"): TypedColumn`
- `typeColumns(dataset: ParsedDataset, selectedCols: string[], hints: Record<string, "categorical">): TypedColumn[]`

#### `src/engine/data/filter.ts`

Applies complete-case analysis over the selected columns (outcome + predictors).  Drops
any row that is `undefined`, the empty string `""`, or the literal `"?"` in any selected
column.  Returns filtered `RawRow[]` and the count of dropped rows.  Also validates that
`X` and `y` will have equal, consistent lengths.

**Key export:** `completeCaseFilter(rows: RawRow[], selectedCols: string[]): { rows: RawRow[]; droppedRows: number }`

#### `src/engine/data/matrix.ts`

Builds `DesignMatrix` from filtered rows and typed columns:

- Column 0: intercept (`1.0`).
- Continuous predictors: raw `parseFloat` value.
- Binary predictors whose two values are exactly the numbers `0` and `1` are kept as a
  single numeric 0/1 column, so the coefficient always means "1 versus 0" (this is what
  Property 1 relies on: if `1` were the most frequent level, treatment coding would make
  `0` the non-reference level and flip the sign of the slope).  Any other binary
  predictor (e.g. `"male"/"female"`) uses treatment coding like a categorical one.
- Categorical predictors: `k-1` dummy columns (treatment coding); reference level gives all zeros.
- Binary outcome for logistic: mapped to `{0, 1}`; the mapping is recorded in
  `LogisticResult.positiveClass`.

Guarantees: every cell is a finite `number`; throws `EngineError` with code
`"PARSE_ERROR"` if any value cannot be converted to a finite float after the complete-case
filter.

**Key export:** `buildDesignMatrix(rows: RawRow[], typedCols: TypedColumn[], outcomeName: string): DesignMatrix`

#### `src/engine/fit/qr.ts`

Householder QR decomposition.  Given `X` (n × p), computes the reduced QR factorization
`X = QR` without ever forming or inverting `XᵀX` directly.

Algorithm — for each column j = 0 … p−1:
1. Compute the Householder reflector `H_j` that zeroes elements below the diagonal in
   column j of the working matrix.
2. Apply `H_j` to remaining columns (left-multiplication).
3. Accumulate the implicit Q matrix for later back-substitution.

Back-solve: `β = R⁻¹ Qᵀ y` by triangular back-substitution.

Rank-deficiency detection: if any diagonal element of `R` satisfies `|R[j][j]| < 1e-10 ·
‖X‖_F`, the matrix is treated as rank-deficient and an `EngineError` with code
`"RANK_DEFICIENT"` is returned.

**Key exports:**
- `householderQR(X: Float64Array[], y: Float64Array): { beta: Float64Array; R: Float64Array[] } | EngineError`
- `solveTriangular(R: Float64Array[], rhs: Float64Array): Float64Array`

#### `src/engine/fit/cholesky.ts`

Cholesky decomposition of a symmetric positive-definite matrix `A = LLᵀ`, used inside
the IRLS Newton–Raphson step to solve `(XᵀWX)⁻¹ Xᵀ(y − μ)`.

Algorithm: standard Cholesky-Banachiewicz.  Pivot: if any diagonal entry of `L` is ≤ 0
during factorisation, the matrix is not positive-definite; the caller (logistic IRLS)
should detect this as near-separation and bail out gracefully rather than producing NaN.

**Key exports:**
- `cholesky(A: Float64Array[]): Float64Array[] | null` — returns `null` if not PD.
- `choleskyForwardBack(L: Float64Array[], b: Float64Array): Float64Array`

#### `src/engine/fit/ols.ts`

Orchestrates a full OLS fit:

1. Call `householderQR` → `beta`, `R`.
2. Compute residuals `e = y − Xβ`.
3. Compute `σ² = ‖e‖² / (n − p)`.
4. Recover `(XᵀX)⁻¹` diagonal via `R⁻¹ (R⁻ᵀ)` (back-solving identity columns), then
   `se_j = sqrt(σ² · (XᵀX)⁻¹[j][j])`.
5. Compute apparent R², adjusted R², RMSE.
6. Run 5-fold CV (see §CV strategy below) to produce `cvRMSE`.

Labels every in-sample metric key with the word `apparent` (see `OlsMetrics`).

**Key export:** `fitOLS(dm: DesignMatrix, seed: number): OlsResult | EngineError`

#### `src/engine/fit/logistic.ts`

IRLS / Newton–Raphson logistic regression.  Algorithm (from `statistics.md §2`):

```
β₀ = zeros(p)
for t = 1 … 50:
    μ   = expit(X · β)                       // numerically stable (see below)
    W   = diag(μ · (1 − μ))
    A   = Xᵀ W X                             // p × p symmetric
    g   = Xᵀ (y − μ)                         // gradient
    L   = cholesky(A)
    if L is null: break with separation warning
    Δβ  = choleskyForwardBack(L, g)           // solves A Δβ = g
    β  += Δβ
    deviance = −2 Σ [y log μ + (1−y) log(1−μ)]
    if max|Δβ| < 1e-8  or  |Δdeviance/deviance| < 1e-10: converged
if not converged after 50: return EngineError "NOT_CONVERGED"
run separation check on β (standardized)
compute standard errors from (XᵀWX)⁻¹ at convergence
```

**Numerically stable `expit`** (from `statistics.md §2`):
```typescript
function expit(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}
function logit(p: number): number {
  return Math.log(p / (1 - p));
}
```

Non-finite propagation guard: before returning, every entry of `beta` is checked for
`isFinite`; if any fails, an `EngineError` with code `"NOT_CONVERGED"` is returned.

**Key export:** `fitLogistic(dm: DesignMatrix, seed: number): LogisticResult | EngineError`

#### `src/engine/fit/separation.ts`

Runs the post-convergence separation check defined in `statistics.md §2`:

1. Standardize each predictor (column j of X, excluding intercept) to unit variance.
2. If any `|b_j_standardized| > 50`, flag as separated.
3. Compute all fitted μ.  If more than 5 % of rows have `μ < 1e-10` or `μ > 1 − 1e-10`,
   flag as separated.
4. When flagged: set `separationFlag = true`, `safeForNomogram = false`, and append the
   message `"complete or quasi-complete separation: estimates are unreliable"`.

**Key export:** `checkSeparation(beta: Float64Array, X: Float64Array[]): { flag: boolean; message?: string }`

#### `src/engine/fit/metrics.ts`

Computes all post-fit quality metrics.

**AUC (Mann–Whitney U):**
```
AUC = Σ_{i: y=1} Σ_{j: y=0} [I(p_i > p_j) + 0.5 · I(p_i = p_j)] / (n₁ · n₀)
```
Where `n₁` = number of events, `n₀` = number of non-events.  Time complexity O(n log n)
via sort, not O(n²).

**5-fold CV (OLS):** shuffle rows with the fixed `seed` (Fisher–Yates), split into 5
folds, fit OLS on 4 / predict on 1, accumulate RMSE.  Rows are shuffled once before
splitting, not stratified.

**5-fold CV (Logistic — stratified):** separate positive and negative indices, shuffle
each group with the fixed `seed`, interleave into 5 folds ensuring roughly equal class
balance per fold, compute AUC per fold and average.

**Brier score:** `Σ (pᵢ − yᵢ)² / n`.

**EPV:** `min(n₁, n₀) / p_predictors`, where `n₁ = Σ yᵢ`, `n₀ = n − n₁` and
`p_predictors` is the number of estimated predictor coefficients (dummy columns count
individually; the intercept does not).  The **smaller** outcome class is used, following
the standard definition (Peduzzi et al. 1996): with 290 events and 10 non-events the
effective sample size is 10, not 290.  When `EPV < 10`, set `lowEpvWarning: true`.

**CV fold failures:** if the model cannot be fitted on a training fold (rank deficiency,
non-convergence or separation within the fold), that fold is skipped; the result reports
`cvFoldsUsed` (0–5).  If fewer than 3 folds succeed, the CV metric is `null` and the UI
must show "cross-validation not available" rather than a number.

**Key exports:**
- `computeAUC(probs: Float64Array, labels: Float64Array): number`
- `computeBrier(probs: Float64Array, labels: Float64Array): number`
- `computeCV_OLS(dm: DesignMatrix, seed: number): number`
- `computeCV_Logistic(dm: DesignMatrix, seed: number): number`
- `computeEPV(dm: DesignMatrix): { epv: number; lowEpvWarning: boolean }`

#### `src/engine/index.ts`

The only public surface that downstream code (UI, tests, certificate) imports.

```typescript
// Parsing + typing
export { parseCSV }         from "./data/parse.js";
export { typeColumns }      from "./data/typing.js";
export { completeCaseFilter } from "./data/filter.js";
export { buildDesignMatrix }  from "./data/matrix.js";

// Fitting
export { fitOLS }      from "./fit/ols.js";
export { fitLogistic } from "./fit/logistic.js";

// Re-exported types
export type {
  ParsedDataset, TypedColumn, ColumnType,
  DesignMatrix,
  OlsResult, OlsMetrics,
  LogisticResult, LogisticMetrics,
  FitResult, FitOutcome, EngineError, ModelMetrics,
  CoefficientEstimate,
};
```

No default exports.  Every symbol has a one-line JSDoc stating units and conventions.

#### `scripts/fetch-data.mjs`

Node ESM script.  Steps:

1. Fetch the UCI Heart Disease Cleveland file from the UCI ML Repository (CC BY 4.0).
2. Parse with papaparse (Node).
3. Rename columns to human-readable names (per the UCI feature description).
4. Add `disease` column: `num > 0 ? 1 : 0`; treat `"?"` as missing (`""`).
5. Write `public/data/heart-cleveland.csv`.
6. Write `public/data/CITATION.md` with full dataset citation and CC BY 4.0 license text.
7. If the download fails: exit non-zero with a descriptive error; **never** delete or
   overwrite an existing `public/data/heart-cleveland.csv`.

Windows-safe: uses `node:https` / `node:fs`, not curl or bash redirection.

#### `scripts/hook-log.mjs`

Appends a session entry to `docs/kiro-log.md`.  Format:

```
## <ISO timestamp>
<output of `git diff --stat`>
---
```

Must never fail: catches all errors from `child_process.execSync` (git unavailable, no
commits) and exits 0.  Uses `fs.appendFileSync`.

#### `scripts/hook-guard.mjs`

Reads a PreToolUse JSON event from stdin, then:

1. If stdin is empty, not valid JSON, or the script throws at any point → `exit(0)` and
   print a one-line warning to stderr (**fail-open** per Requirement 1.12).
2. Determine if the tool indicates a **write action**: the tool name/category is checked
   for any of the substrings `write`, `edit`, `create`, `delete`, `remove`, `move`,
   `rename`, `replace`, `append`, `shell`, `bash`, `powershell`, `command`, `execute`.
   Case-insensitive.  Read-only tools (read, list, search, grep) are never blocked, so the
   agent can still read the contract it is not allowed to change.
3. Recursively collect every string value from the `tool_input` object (depth-first).
4. Normalize all collected strings: replace backslashes with forward slashes, lowercase.
5. Normalize the Protected File paths the same way:
   - `.kiro/steering/statistics.md`
   - `public/data/` (prefix match)
6. If the tool is a write action AND any collected string contains a normalized Protected
   File path → `exit(2)`.
7. Otherwise → `exit(0)`.

No dependency on any specific field name in the event JSON (Requirement 1.11).

---

## Data Models

### Internal matrix representation

Matrices are stored as `Float64Array[]` (array of row vectors) for cache-friendliness and
to avoid the `any`-typed pitfalls of nested `number[][]`.  All linear-algebra helpers
(`qr.ts`, `cholesky.ts`) accept and return `Float64Array[]`.

### Missing-value sentinel

The only missing-value sentinel that enters the engine is `undefined` (from papaparse
when a cell is absent) or the string `"?"`.  After `completeCaseFilter` removes those
rows, **no missing-value logic exists inside the matrix or fit layers** — they can assume
all values are finite numbers.

### CV fold assignment

CV is deterministic: given `seed`, a small seeded PRNG (`mulberry32`) in
`src/engine/random.ts` produces the shuffle.  Engine code must **not** import
`fast-check` (it is a dev dependency); the same `random.ts` will be reused by the
Monte Carlo certificate in the next spec.  The same seed always gives the same folds on the same
dataset.  The seed is part of `OlsResult` and `LogisticResult` (stored as `cvSeed`) so
that the accuracy certificate can reproduce the split.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Logistic 2×2 closed form

*For any* binary predictor x ∈ {0, 1} and binary outcome y ∈ {0, 1} where all four cells
of the 2×2 contingency table are non-zero (n₀₀, n₀₁, n₁₀, n₁₁ > 0), the IRLS intercept
SHALL equal `log(n₀₁ / n₀₀)` and the slope SHALL equal
`log((n₁₁ · n₀₀) / (n₁₀ · n₀₁))`, each within an absolute tolerance of **1e-7**.

Rationale for 1e-7 (not tighter): the IRLS stopping criterion is `max|Δβ| < 1e-8` on the
raw coefficient scale, so the closed-form match is not guaranteed closer than roughly
one order of magnitude above that threshold.

**Validates: Requirements 5.1, 5.7**

### Property 2: OLS normal equations

*For any* dataset with n > p and full-rank design matrix X, the residual vector
`e = y − Xβ` produced by the OLS fit SHALL be orthogonal to every column of X:
`‖Xᵀe‖∞ < 1e-8 · ‖X‖_F`.

This guarantees that Householder QR solves the normal equations correctly without forming
`XᵀX`.

**Validates: Requirements 4.1, 4.6**

### Property 3: expit / logit round trip

*For any* `z` drawn from the interval [−30, 30]:
- `logit(expit(z))` SHALL equal `z` within absolute tolerance **1e-9**.
- `expit(z)` SHALL lie strictly inside the open interval (0, 1).

This validates the numerically stable implementation of `expit` and `logit` from
`statistics.md §2`.

**Validates: Requirements 5.6**

### Property 4: CSV robustness — no NaN in design matrix

*For any* CSV input with arbitrary string values, missing entries (`"?"`, `undefined`,
empty string), and selected columns, the design matrix produced by the Model_Engine SHALL
contain only finite numbers: no `NaN` or `±Infinity` entry appears in any cell of `X` or
any element of `y` after complete-case filtering.  Furthermore, `X.length === y.length`
(consistent row counts).

**Validates: Requirements 3.4, 3.9, 3.10**

### Property 5: Apparent metric labelling invariant

*For any* valid OLS or logistic fit, every in-sample metric returned in the `metrics`
object SHALL have a key name that contains the substring `"apparent"`.

**Validates: Requirements 4.5, 6.5**

### Property 6: Deterministic fit reproducibility

*For any* dataset and fixed seed, running `fitOLS` or `fitLogistic` twice SHALL produce
byte-identical `coefficients`, `metrics`, and `droppedRows`.

**Validates: Requirements 7.5**

### Property 7: hook:guard write-detection universality

*For any* PreToolUse JSON event whose `tool_input` contains a string value that
(after backslash-to-forward-slash normalisation and lowercasing) includes a Protected File
path, `hook-guard.mjs` SHALL exit with code 2.  For any event whose string values do not
contain any Protected File path, it SHALL exit 0.

**Validates: Requirements 1.10, 1.11**

---

## Error Handling

| Scenario | `EngineError.code` | Message guidance |
|---|---|---|
| Logistic outcome is not binary | `BAD_OUTCOME` | "Logistic regression requires a binary outcome; found N distinct values." |
| Design matrix is rank-deficient | `RANK_DEFICIENT` | "Design matrix is rank-deficient (column j is linearly dependent)." |
| IRLS does not converge in 50 iterations | `NOT_CONVERGED` | "Logistic regression did not converge after 50 iterations." |
| Separation detected | Fit is returned with `separationFlag: true`; not an `EngineError` but `safeForNomogram: false` | "complete or quasi-complete separation: estimates are unreliable" |
| NaN/Infinity after matrix assembly | `PARSE_ERROR` | "Column X contains a non-numeric value that could not be parsed: 'Y'." |
| `n ≤ p` | `INSUFFICIENT_DATA` | "Insufficient data: n=A rows but p=B parameters. Need n > p." |

Errors are **never swallowed silently**.  Every code path that could produce a degenerate
result instead returns `EngineError` or throws an `Error` with an explanatory message.

Cholesky failure during IRLS (not-PD matrix) is treated as an indicator of near-separation
and triggers the separation flag rather than propagating NaN into coefficients.

---

## Testing Strategy

### Dual approach

- **Property tests** (`tests/properties/`) — `vitest` + `fast-check`.  Each property runs
  a minimum of 200 iterations locally (`FC_RUNS` default) and 1,000 in `npm run verify`
  (`FC_RUNS=1000`).  The random seed is read from `FC_SEED`; it is always printed on
  failure.
- **Example / unit tests** (`tests/unit/`) — `@testing-library/react` for UI smoke tests;
  plain `vitest` for concrete examples and error conditions.

### Shared arbitraries — `tests/properties/arbitraries.ts`

```typescript
// Comment: // Shared fast-check arbitraries for the model-engine spec

// Finite double in [lo, hi]
export const finiteDouble = (lo: number, hi: number) =>
  fc.double({ min: lo, max: hi, noNaN: true, noDefaultInfinity: true });

// A coefficient value (excluding |b| < 1e-6)
export const coeffArb = finiteDouble(-5, 5).filter(b => Math.abs(b) >= 1e-6);

// Number of predictors k in [1, 6]
export const kArb = fc.integer({ min: 1, max: 6 });

// A predictor range: [min, max] with min < max, width ≥ 1e-3
export const predictorRangeArb = fc.tuple(
  finiteDouble(-1e4, 1e4),
  finiteDouble(-1e4, 1e4),
).filter(([a, b]) => b - a >= 1e-3).map(([a, b]) => [Math.min(a,b), Math.max(a,b)] as [number, number]);

// A synthetic dataset for fitting: n in [50, 400], k in [1, 6]
export const datasetArb = fc.tuple(
  fc.integer({ min: 50, max: 400 }),  // n
  kArb,
).chain(([n, k]) =>
  fc.tuple(
    fc.array(fc.array(finiteDouble(-10, 10), { minLength: k, maxLength: k }), { minLength: n, maxLength: n }),
    fc.array(finiteDouble(-10, 10), { minLength: n, maxLength: n }),
  ).map(([X, y]) => ({ n, k, X, y }))
);

// A valid 2×2 table (all cells > 0) for the logistic closed-form property
export const table2x2Arb = fc.record({
  n00: fc.integer({ min: 1, max: 100 }),
  n01: fc.integer({ min: 1, max: 100 }),
  n10: fc.integer({ min: 1, max: 100 }),
  n11: fc.integer({ min: 1, max: 100 }),
});

// z values for expit/logit round trip
export const zArb = finiteDouble(-30, 30);
```

### Property test file mapping

| Property | Test file | fast-check arbitraries |
|---|---|---|
| Property 1: Logistic 2×2 closed form | `tests/properties/logistic-closed-form.test.ts` | `table2x2Arb` → build design matrix, call `fitLogistic`, compare to analytic formula within 1e-7 |
| Property 2: OLS normal equations | `tests/properties/ols-normal-equations.test.ts` | `datasetArb` with full-rank X (checked during generation), call `fitOLS`, compute `‖Xᵀe‖∞ / ‖X‖_F`, assert < 1e-8 |
| Property 3: expit/logit round trip | `tests/properties/expit-logit-roundtrip.test.ts` | `zArb` → call `logit(expit(z))`, assert within 1e-9 of z; assert `expit(z)` ∈ (0, 1) |
| Property 4: CSV robustness | `tests/properties/csv-robustness.test.ts` | `fc.array(fc.record({ ... }))` with arbitrary string values, `"?"`, undefined; call full parse→filter→matrix pipeline; assert all cells finite, `X.length === y.length` |
| Property 5: Apparent metric labelling | `tests/properties/apparent-metric-labels.test.ts` | `datasetArb` → `fitOLS` and `fitLogistic`; assert every metric key contains `"apparent"` |
| Property 6: Deterministic reproducibility | `tests/properties/deterministic-fit.test.ts` | `datasetArb` + seed → run fit twice; assert deep equal |
| Property 7: hook:guard write detection | `tests/properties/hook-guard-property.test.ts` | `fc.record(...)` with arbitrary nested `tool_input`; spawn `hook-guard.mjs` as child process; check exit code |

Each test file starts with a comment:
```typescript
// Validates: model-engine Requirement X.Y
```

### Unit / example tests

- `tests/unit/parse-csv.test.ts` — known CSV strings, verify row count / column names.
- `tests/unit/column-typing.test.ts` — columns with known distinct-value counts.
- `tests/unit/complete-case.test.ts` — controlled missing-value scenarios.
- `tests/unit/ols-known-values.test.ts` — simple 2-variable OLS with analytically known β.
- `tests/unit/logistic-convergence.test.ts` — convergence on well-separated data, error on 50-iteration timeout.
- `tests/unit/separation-check.test.ts` — large coefficients trigger flag.
- `tests/unit/auc-brute-force.test.ts` — small dataset, AUC verified by brute-force O(n²).
- `tests/unit/hook-guard-examples.test.ts` — empty stdin → exit 0; protected path → exit 2; unprotected path → exit 0.

---

## npm Script Wiring

All scripts must work under **Windows PowerShell and cmd** (no bash-only `&&`, no `rm -rf`).

```jsonc
// package.json "scripts" (conceptual — exact flags set during scaffold task)
{
  "dev":          "vite",
  "build":        "tsc --noEmit && vite build",
  "test":         "vitest run",
  "test:engine":  "vitest run src/engine tests/properties",
  "verify":       "tsc --noEmit && eslint src tests && cross-env FC_RUNS=1000 vitest run",
  "certificate":  "node scripts/certificate-placeholder.mjs",
  "hook:log":     "node scripts/hook-log.mjs",
  "hook:guard":   "node scripts/hook-guard.mjs"
}
```

Windows-compatibility notes:
- npm runs scripts through `cmd.exe` on Windows, where `&&` works, so `&&` chains are fine.
- Environment variables inside scripts use `cross-env` (devDependency), because
  `FC_RUNS=1000 vitest run` is bash-only syntax.
- `rimraf` is used wherever a clean step is needed; it is a devDependency.
- `vitest run` (not `vitest`) ensures single-pass execution without watch mode.
- `FC_RUNS` and `FC_SEED` are read by the vitest setup file via `process.env`.

### vitest setup (`vitest.config.ts`)

```typescript
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["tests/setup.ts"],
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
```

```typescript
// tests/setup.ts
import * as fc from "fast-check";
const runs = Number(process.env["FC_RUNS"] ?? 200);
const seed = process.env["FC_SEED"] ? Number(process.env["FC_SEED"]) : undefined;
fc.configureGlobal({
  numRuns: runs,
  ...(seed !== undefined ? { seed } : {}),
  verbose: true,       // prints seed on failure
});
```

For `test:engine`, the include pattern is narrowed:
```typescript
include: ["src/engine/**/*.test.ts", "tests/properties/**/*.test.ts", "tests/unit/**/*.test.ts"]
```
(A separate vitest config `vitest.engine.config.ts` is used so the script can pass
`--config vitest.engine.config.ts`.)

---

## File Layout

Consistent with `structure.md`:

```
/.kiro/
  specs/model-engine/
    requirements.md
    design.md              ← this document
    tasks.md               (next phase)
    .config.kiro

/src/
  engine/
    data/
      parse.ts
      typing.ts
      filter.ts
      matrix.ts
    fit/
      qr.ts
      cholesky.ts
      ols.ts
      logistic.ts
      separation.ts
      metrics.ts
    index.ts

/tests/
  properties/
    arbitraries.ts         ← shared fast-check generators
    logistic-closed-form.test.ts
    ols-normal-equations.test.ts
    expit-logit-roundtrip.test.ts
    csv-robustness.test.ts
    apparent-metric-labels.test.ts
    deterministic-fit.test.ts
    hook-guard-property.test.ts
  unit/
    parse-csv.test.ts
    column-typing.test.ts
    complete-case.test.ts
    ols-known-values.test.ts
    logistic-convergence.test.ts
    separation-check.test.ts
    auc-brute-force.test.ts
    hook-guard-examples.test.ts
  setup.ts

/scripts/
  fetch-data.mjs
  hook-log.mjs
  hook-guard.mjs
  certificate-placeholder.mjs

/public/data/
  heart-cleveland.csv      (produced by scripts/fetch-data.mjs)
  CITATION.md

/docs/
  accuracy.md              (produced by certificate script — later spec)
  kiro-log.md              (appended by hook:log)

/vitest.config.ts
/vitest.engine.config.ts
/tsconfig.json             (strict: true, noUncheckedIndexedAccess: true)
/vite.config.ts
/.eslintrc.cjs
/.prettierrc
/package.json
```
