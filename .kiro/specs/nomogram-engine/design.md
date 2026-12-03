# Design Document: nomogram-engine

## Overview

`nomogram-engine` turns a `FitResult` from `model-engine` into plain geometry
data, in millimetres, for two nomogram styles:

- a **points nomogram** (horizontal axes, additive integer-ish points), and
- an **alignment nomogram** (vertical parallel scales chained through pivots,
  read with a straightedge).

It also provides a **Verifier**: a geometric read-back that reconstructs the
straight lines a human reader would draw for a given profile, and a Monte
Carlo audit (the "accuracy certificate") that perturbs every mark a reader
makes and reports how far the perturbed reading drifts from the exact model
prediction.

Everything here is pure data. No SVG, no DOM, no React. The UI spec consumes
this module's output and draws it; the `certificate` npm script consumes it
to write the accuracy report under the project's `docs` folder.

Three new directories/files carry the implementation:

```
src/engine/nomogram/
  points.ts        Points_Layout (Requirement 2)
  alignment.ts      Alignment_Layout: scales, chaining, spacing (Requirement 3, 5)
  ticks.ts          tick generation shared by both layouts (Requirement 6)
  model.ts          Nomogram_Model construction and validation (Requirement 1)
src/engine/verify/
  readback.ts       geometric read-back for both layouts (Requirement 7)
  certificate.ts    Monte Carlo reading-error audit (Requirement 8)
scripts/
  certificate.mjs   replaces the current certificate placeholder script (Requirement 9)
```

All five source files are re-exported from the engine's public API barrel
per Requirement 10.2.

## Architecture

```mermaid
flowchart LR
  FR[FitResult + DesignMatrix + TypedColumn[]] --> NM[buildNomogramModel]
  NM --> PL[buildPointsLayout]
  NM --> AL[buildAlignmentLayout]
  PL --> RB1[readBackPoints]
  AL --> RB2[readBackAlignment]
  RB1 --> CERT[runCertificate]
  RB2 --> CERT
  CERT --> DOC[accuracy report]
```

`buildNomogramModel` is the single gate: every other function takes a
`Nomogram_Model`, never a raw `FitResult`, so `Points_Layout` and
`Alignment_Layout` always agree on contribution ranges, predictor order and
the probability/outcome mapping (Requirement 1).

`readBackPoints` / `readBackAlignment` are pure functions of
`(layout, profile, marks?)`; `runCertificate` is the only place that calls
the seeded PRNG and resamples rows, and it calls the read-back functions
internally rather than re-implementing the geometry.

## Research: demo-model width feasibility (Requirement 5.4/5.5, product principle "30-second first result")

The spacing rule in the geometry steering document's alignment-nomogram
section says: no two vertical lines closer than 8 mm, and the alignment
chart must fit 277 × 190 mm. The requirements author asked that this be
checked **before** committing to the default chaining algorithm, because if
the demo model (`disease ~ age + sex + cp + thalach + exang + oldpeak`)
cannot fit at the default predictor order, Requirement 9 (the certificate
script, which is the judge's "30-second first result" path) would fail on
day one.

**Method.** I fit the demo model with the existing `model-engine` API
(`parseCSV` → `completeCaseFilter` → `typeColumns` → `buildDesignMatrix` →
`fitLogistic`) against the bundled demo CSV, using `cp` as categorical per
Requirement 9.1, then computed each predictor's contribution range
`R_j = max c_j − min c_j` from the fitted coefficients and the observed
design-matrix column ranges, and finally ran the Requirement 3/5
chaining-and-spacing construction (greedy: place each new vertical line at
the smallest x ≥ previous line + 8 mm such that its own crossing is also
≥ 8 mm from every existing line) for several predictor orders at H = 150 mm.
This matches the Variable_Scale/Combining_Step formulas in the steering
document exactly; it is a throwaway script run with `vite-node` (already a
`vitest` transitive dependency, see below), not committed code.

**Result for the fitted demo model** (apparent AUC 0.890, n = 303, no
dropped rows, no separation):

| predictor | R_j (logit units) |
|---|---|
| oldpeak | 4.320 |
| thalach | 2.513 |
| cp (categorical, 3 dummies) | 2.154 |
| age | 1.889 |
| sex | 1.693 |
| exang | 0.861 |

- **Default order (descending R_j: oldpeak, thalach, cp, age, sex, exang)
  at H = 150 mm needs ≈ 177.6 mm of width** — comfortably inside 277 mm, with
  room to raise H toward 190 mm if the UI spec wants a taller chart.
- Every one of the 720 orderings of the 6 predictors was checked; 619 of 720
  fit within 277 mm at H = 150 mm, and the worst ordering needs ≈ 678 mm.
  The default (descending-R_j) order is not the single best possible (the
  best found was ≈ 98 mm, order `cp, exang, sex, oldpeak, age, thalach`) but
  it comfortably satisfies the sheet-fit requirement, so no change to the
  default-order rule is needed.

**Conclusion:** no fallback is triggered. The design below uses the
default order exactly as specified in the geometry steering document
(descending R_j, ties broken by original order) with H = 150 mm, and
Requirement 5.5's `DOES_NOT_FIT` path is reserved for pathological inputs
(e.g. many categorical levels, or a caller-chosen H close to 190 mm with a
degenerate chain), not for the demo model.

**Fallback (not needed here, but specified for completeness):** if a future
demo model or a user's own dataset produces an ordering that cannot fit even
after the spacing-adjustment recompute of Requirement 5.3, the Layout_Engine
returns `DOES_NOT_FIT` (Requirement 5.5) rather than silently shrinking H or
violating the 8 mm rule. Lowering the 8 mm pivot-clearance constant or
changing the predictor-order default would require a user-approved edit to
the geometry steering document's alignment-nomogram section; this spec does
not make that edit.

## Components and Interfaces

### `src/engine/nomogram/model.ts`

```ts
/** One predictor's contribution function and display range inside a Nomogram_Model. */
export type PredictorSpec =
  | {
      kind: "continuous";
      name: string;
      /** raw x -> contribution to the linear predictor (logit units or outcome units). */
      contribution: (x: number) => number;
      displayMin: number;
      displayMax: number;
    }
  | {
      kind: "discrete";
      name: string;
      /** levels in the Variable_Scale's chart order; index 0 is the reference level (contribution 0). */
      levels: string[];
      contribution: (level: string) => number;
    };

/** Validated input shared by every layout and read-back function. */
export interface NomogramModel {
  modelKind: "logistic" | "ols";
  intercept: number; // b0
  predictors: PredictorSpec[]; // chain order (Requirement 1.6)
  contributionRange: (p: PredictorSpec) => number; // R_j, memoised
}

/**
 * Builds and validates a Nomogram_Model from a fit result, its design matrix
 * and its typed columns. Units: contributions and intercept are in logit
 * units (logistic) or outcome units (ols).
 * Requirements 1.1-1.6
 */
export function buildNomogramModel(
  fit: FitResult,
  dm: DesignMatrix,
  typedCols: TypedColumn[],
  options?: { displayRange?: "observed" | "percentile"; order?: string[] },
): NomogramModel | EngineError;
```

Pseudocode for the validation gate (Requirement 1.3–1.5):

```
predictors = buildPredictorSpecs(fit, dm, typedCols, options.displayRange)
if predictors.length < 2 or > 6: return UNSUPPORTED_MODEL
if fit.kind === "logistic" and fit.separationFlag: return SEPARATION
for p in predictors:
  if contributionRange(p) < 1e-12: return ZERO_RANGE naming p.name
order = options.order ?? descendingBy(contributionRange, tieBreak = original index)
return { modelKind, intercept: fit.coefficients[0].estimate, predictors: reorder(predictors, order), contributionRange }
```

`contribution` closures are built directly from `fit.coefficients` and
`dm.columns` (matching column by `name`/`level`, the same convention
`ols.ts`/`logistic.ts` already use for coefficient names), so Requirement
1.1's "reproduces `LP` within 1e-9·max(1,|LP|)" is an algebraic identity, not
something that needs runtime re-derivation from raw rows.

### `src/engine/nomogram/ticks.ts`

```ts
export interface Tick {
  value: number; // raw predictor value, or probability/outcome for a result scale
  position: number; // mm, along the axis
  label: string;
  major: boolean;
  side: "left" | "right";
}

/** "Nice" step (1/2/5 × 10^n) with labels ≥ minPitch mm apart; minor ticks halfway. Requirement 6.1-6.3. */
export function continuousTicks(
  range: [number, number],
  valueToPosition: (v: number) => number,
  minPitch: number, // 3.5 mm vertical, 10 mm horizontal (Req 6.4)
): Tick[];

/** One tick per level; stagger left/right if adjacent labels < 3.5 mm apart. Requirement 6.5-6.6. */
export function discreteTicks(
  levels: string[],
  levelToPosition: (level: string) => number,
): Tick[];

/** Result-scale ticks from the fixed probability/nice-number sets, keeping only ticks inside [0, axisLength]. Requirement 4.1-4.3, 2.4-2.5. */
export function resultTicks(
  kind: "logistic" | "ols",
  valueToPosition: (v: number) => number,
  axisLength: number,
  minPitch: number,
): { ticks: Tick[]; overlapWarning: boolean };
```

`resultTicks` implements the deterministic omission rule (Requirement 4.3):
walk the fixed set in increasing label-position order, keep a tick only if
its position is ≥ `minPitch` away from the last **kept** tick on the same
side; this is deterministic and order-stable, so repeated calls with the
same input always drop the same ticks (needed for Requirement 9.7
reproducibility of the accuracy report).

### `src/engine/nomogram/points.ts`

```ts
export interface PointsAxis {
  predictorName: string;
  mmPerPoint: number; // s, shared across axes (Req 2.3)
  ticks: Tick[]; // 0..100*R_j/R_max in points-space, labelled with raw values
}

export interface PointsLayout {
  kind: "points";
  axes: PointsAxis[]; // one per predictor, chain order
  totalPointsAxis: { mmPerPoint: number; maxPoints: number; ticks: Tick[] };
  resultAxis: { mmPerPoint: number; ticks: Tick[]; overlapWarning: boolean };
}

/**
 * Builds the Points_Layout in millimetres: per-predictor points axes, a
 * Total Points axis and a labelled result axis (geometry steering §3).
 * Requirements 2.1-2.8
 */
export function buildPointsLayout(
  model: NomogramModel,
  options?: { maxMmPerPoint?: number },
): PointsLayout | EngineError;
```

Pseudocode:

```
Rmax = max_j contributionRange(predictors[j])
for each predictor: pointsRange_j = 100 * R_j / Rmax
totalRange = sum(pointsRange_j)
s = largest mm-per-point ≤ options.maxMmPerPoint such that:
    totalRange * s ≤ 277 AND every axis's own tick label pitch ≥ 10mm horizontally
if no such s exists: return DOES_NOT_FIT(requiredWidth = totalRange * minFeasibleS, ...)
ticks per predictor: continuousTicks or discreteTicks over [0, pointsRange_j], scaled by s
totalPointsAxis.ticks: continuousTicks over [0, totalRange], scaled by s
resultAxis: resultTicks(modelKind, T -> s*T, totalRange*s, minPitch=10mm) using
    T(p)      = 100*(logit(p) - b0 - Σ min c_j)/Rmax      (logistic, Req 2.4)
    T(yhat)   = 100*(yhat    - b0 - Σ min c_j)/Rmax       (ols, Req 2.5)
```

The "largest `s` not above the caller's maximum for which the layout fits"
(Requirement 2.6) is a monotone search: width is linear in `s`, so a single
division (`s = min(maxMmPerPoint, 277 / totalRange)`) gives the binding
value directly — no iterative search is needed, which keeps this function
O(predictors) and trivially deterministic.

### `src/engine/nomogram/alignment.ts`

```ts
export interface Scale {
  x: number; // mm, horizontal position of this vertical line
  m: number; // modulus, mm per unit of the scale's variable
  o: number; // offset, mm
  height: number; // H, mm (span is always [0, H])
}

export interface VariableScale extends Scale {
  predictorName: string;
  ticks: Tick[];
}

export interface AlignmentLayout {
  kind: "alignment";
  height: number; // H
  variableScales: VariableScale[]; // chain order, x(V1) = 0
  pivotScales: Scale[]; // k-2 unlabelled scales, chain order
  resultScale: Scale & { ticks: Tick[]; overlapWarning: boolean };
}

/**
 * Builds the Alignment_Layout in millimetres: Variable_Scales, Pivot_Scales
 * and a labelled Result_Scale, chained by the Combining_Step and spaced by
 * the 8mm rule, inside 277 x 190mm (geometry steering §4).
 * Requirements 3.1-3.7, 4.1-4.4, 5.1-5.6
 */
export function buildAlignmentLayout(
  model: NomogramModel,
  options?: { height?: number }, // H, default 150, clamp ≤ 190 (Req 5.4)
): AlignmentLayout | EngineError;
```

Pseudocode, combining chaining (Requirement 3) with spacing (Requirement 5)
in one left-to-right sweep, because the spacing rule only ever *pushes a
scale's x to the right*, and the combining formulas are increasing in
`x_R − x_L`, so a single forward sweep that enforces the 8 mm minimum at each
step is sufficient (no backtracking needed):

```
H = clamp(options.height ?? 150, ≤ 190)
V = [variableScaleFor(p, H) for p in model.predictors]  // x not yet set
x(V[0]) = 0
x(V[1]) = smallest x ≥ 8 such that combine(V[0], V[1] at x).x is also ≥ 8 from both 0 and x
          (closed form: x = 8 / t  or  x = 8 / (1 - t), whichever is larger, where t = m0/(m0+m1))
W[0] = combine(V[0], V[1])
lines = [0, x(V[1]), W[0].x]
for i in 2..k-1:
  x(V[i]) = smallest x ≥ max(lines) + 8 such that combine(W[i-2], V[i] at x).x
            is ≥ 8 from every entry of lines AND from x(V[i]) itself
  W[i-1] = combine(W[i-2], V[i] at x(V[i]))
  lines += [x(V[i]), W[i-1].x]
resultScale = W[k-2]
if max(lines) > 277: return DOES_NOT_FIT(requiredWidth = max(lines), ...)   // Req 5.5
variableScales[i].ticks = continuousTicks(...) or discreteTicks(...)        // Req 6
resultScale.ticks = resultTicks(modelKind, S -> m_W*(S - b0) + o_W, H, 3.5mm)  // Req 4.1-4.3
```

`combine(L, R at x)` is the literal Combining_Step formula from the
geometry steering document's alignment-nomogram section / Requirement 3.3,
applied with `x_R = x`. The closed-form first step avoids a numeric search;
later steps use a bounded linear scan (step 0.01 mm, as in the research
probe above) because the "is every existing line still ≥ 8 mm away"
predicate is not monotone in general (adding one scale can make a later
one's crossing move either direction), but the search space is small (chart
width ≤ 277 mm) so this is cheap and deterministic. This exactly reproduces
the research script's method.

### `src/engine/verify/readback.ts`

```ts
export interface LineSegment { from: { x: number; y: number }; to: { x: number; y: number } }
export interface MarkResult { label: string; x: number; y: number } // one Mark

export interface ReadBackResult {
  lines: LineSegment[];
  marks: MarkResult[];
  /** final reading, converted to the model's prediction scale (probability or outcome). */
  reading: number;
}

export type Profile = Record<string, number | string>; // predictor name -> raw value or level
export type MarkOffsets = Record<string, number>; // Mark label -> mm offset along its axis

/** Requirements 7.1, 7.2, 7.4-7.7 */
export function readBackAlignment(
  layout: AlignmentLayout,
  model: NomogramModel,
  profile: Profile,
  offsets?: MarkOffsets,
): ReadBackResult | EngineError;

/** Requirements 7.3-7.7 */
export function readBackPoints(
  layout: PointsLayout,
  model: NomogramModel,
  profile: Profile,
  offsets?: MarkOffsets,
): ReadBackResult | EngineError;
```

Pseudocode for `readBackAlignment` (the points version is the same idea with
horizontal, additive geometry instead of chained lines):

```
for each predictor: validate profile[name] is inside displayRange / is a known level, else OUT_OF_RANGE
marks[0] = { label: V1, y: m1*c1(profile[V1]) + o1 } (+ offset)
marks[1] = { label: V2, y: m2*c2(profile[V2]) + o2 } (+ offset)
lines[0] = segment through (x(V1), marks[0].y) and (x(V2), marks[1].y)
crossing[0] = { y: line-intersect at x = pivotScales[0].x (or resultScale.x if k==2) } (+ offset for that mark)
for i in 1..k-2:
  lines[i] = segment through (x of W[i-1], crossing[i-1].y) and (x(V[i+1]), marks[i+1].y)
  crossing[i] = y at x = (next pivot or result scale).x  (+ offset)
reading = invert(resultScale, crossing[last].y)   // logit^-1 or identity, Requirement 7.5
```

`invert` is `expit((y - o_W)/m_W + b0)` for logistic or
`(y - o_W)/m_W + b0` for ols — the exact inverse of the Result_Scale mapping
in Requirement 4.1/4.2, so with no offsets the reading equals the exact
model prediction by construction (Requirement 7.5), and Property 5
(alignment collinearity) is this function composed with zero offsets.

### `src/engine/verify/certificate.ts`

```ts
export interface Certificate {
  medianAbsError: number; // percentage points (logistic) or outcome units (ols)
  p95AbsError: number;
  maxAbsError: number;
  sigma: number; // mm
  n: number; // profiles drawn
  seed: number;
  excludedCount: number;
}

/**
 * Monte Carlo reading-error audit: resamples rows, perturbs every Mark of the
 * Read_Back by an independent Normal(0, sigma) draw, and compares the
 * perturbed reading with the exact model prediction (geometry steering §6).
 * Requirements 8.1-8.11
 */
export function runCertificate(
  layout: AlignmentLayout | PointsLayout,
  model: NomogramModel,
  analysedRows: Profile[], // the complete-case analysed data, one Profile per row
  options?: { n?: number; sigma?: number; seed?: number },
): Certificate | EngineError;
```

Pseudocode:

```
rand = mulberry32(options.seed ?? DEFAULT_SEED)
N = options.n ?? 10000, sigma = options.sigma ?? 0.5
errors = [], excluded = 0
for i in 0..N-1:
  row = analysedRows[floor(rand() * analysedRows.length)]   // bootstrap resample
  if row out of display range for any predictor: excluded++; continue
  markLabels = labelsOf(layout)                              // fixed, same order every call
  offsets = {}
  for label in markLabels: offsets[label] = sigma * standardNormal(rand)  // z shared across sigma (Req 8.3)
  result = readBack(layout, model, row, offsets)
  errors.push(abs(result.reading - exactPrediction(model, row)) * (logistic ? 100 : 1))
sort(errors)
return { medianAbsError: percentile(errors,50), p95AbsError: percentile(errors,95),
         maxAbsError: max(errors), sigma, n: N, seed, excludedCount: excluded }
```

`standardNormal(rand)` uses Box–Muller on two draws from the existing
`mulberry32` generator (the shared engine PRNG module); it is called once
per Mark **per profile**, and the *same* underlying uniform draws are reused
for every `sigma` value the caller asks about in the same session (the
function always draws the same `z`, then multiplies by `sigma` — never
re-seeds per sigma), which is exactly what Requirement 8.3's "results for
different σ differ only by the scale factor" needs and what Property 9's
monotonicity check depends on. `mulberry32` is reused rather than
reimplemented, per the "small, well tested... written by us" tech
convention — no new PRNG is introduced.

Requirement 8.7 (perturbed reading outside the printed range): `invert` is
applied to the raw perturbed `y`/total-points value without clamping, so
"extending the Scale linearly" is simply *not clamping* — the linear
`m_W·u + o_W` relationship is already valid for any real `u`, in range or
not.

### `scripts/certificate.mjs`

Replaces the project's current placeholder certificate script (same npm
script name, `certificate`, unchanged per the tech steering document's
"required npm scripts" list).

**How it runs TypeScript.** `vitest` already depends on `vite-node`
(confirmed: the installed `vitest` package lists `vite-node` 2.1.9 as a
dependency), so `scripts/certificate.mjs` is a thin Node entry point that
shells out to the already-installed `vite-node` binary to run a TypeScript
implementation module, instead of adding a new dependency:

```js
#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
const bin = path.join("node_modules", ".bin", process.platform === "win32" ? "vite-node.cmd" : "vite-node");
const target = path.join("scripts", "certificate-impl.ts");
const result = spawnSync(bin, [target], { stdio: "inherit", shell: false });
process.exit(result.status ?? 1);
```

`scripts/certificate-impl.ts` holds the actual logic (imports the engine's
public API barrel directly, so it is type-checked by `tsc --noEmit` as part
of the build/verify scripts once the `scripts` folder is added to the
TypeScript project's `include` list — see the note below) and does the
steps of Requirement 9:

```
1. read the bundled heart disease demo CSV from its data folder
2. parseCSV -> completeCaseFilter(["disease","age","sex","cp","thalach","exang","oldpeak"])
             -> typeColumns(..., { cp: "categorical" }) -> buildDesignMatrix -> fitLogistic
3. if fit.kind === "error" or fit.separationFlag: print message, exit 1, do not touch the accuracy report
4. model = buildNomogramModel(fit, dm, typedCols)
5. pointsLayout = buildPointsLayout(model); alignmentLayout = buildAlignmentLayout(model)
6. if either is an EngineError: print message, exit 1, do not touch the accuracy report
7. analysedRows = rows -> Profile[] (the same rows buildDesignMatrix used)
8. certPoints = runCertificate(pointsLayout, model, analysedRows, { seed: FIXED_SEED })
   certAlign  = runCertificate(alignmentLayout, model, analysedRows, { seed: FIXED_SEED })
9. testCount = readTestCountFromVitestResultFile() ?? "TODO(measure)"   // Req 9.4-9.5
10. write the accuracy report to a temp file, then rename into place (same atomic-write
    pattern already used by the project's data-fetch script), so a failed run never
    corrupts an existing report
11. process.exit(0)
```

Note on the TypeScript project config: since `scripts/certificate-impl.ts`
must type-check under the project's strict settings, this design adds the
`scripts` folder to the root `tsconfig.json`'s `include` array as part of
implementing this spec (a one-line config change, not a new build tool).

**Reproducibility (Requirement 9.7):** the fixed seed and the deterministic
bootstrap/offset scheme in `runCertificate` make every field except the
test count byte-identical across runs; the script is pure Node + fs, so it
runs the same way under PowerShell and cmd (`npx vite-node ...` with no
shell-only syntax).

## Data Models

```ts
// Engine_Error codes added by this spec, alongside model-engine's existing codes.
type NomogramErrorCode = "ZERO_RANGE" | "DOES_NOT_FIT" | "UNSUPPORTED_MODEL" | "OUT_OF_RANGE";
```

All other data shapes (`NomogramModel`, `PredictorSpec`, `Tick`, `Scale`,
`VariableScale`, `PointsLayout`, `AlignmentLayout`, `ReadBackResult`,
`Certificate`) are defined inline above, next to the function that produces
them, per the structure steering document's "Engine functions are pure and
documented with a one-line JSDoc that states units" convention. No class
hierarchies: every shape is a plain interface, matching the existing
`model-engine` style (`DesignMatrix`, `OlsResult`, `LogisticResult`).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all
valid executions of a system — essentially, a formal statement about what
the system should do. Properties serve as the bridge between human-readable
specifications and machine-verifiable correctness guarantees.*

This feature is a set of pure geometric and numeric transformations over a
large input space (arbitrary models, predictor counts, profiles, σ values),
so property-based testing applies directly. The testing steering document's
required properties 4–9 are binding; this section restates them as
universally quantified statements traced to this spec's requirements, per
the prework below.

### Property 4: Points round trip

*For all* valid `NomogramModel`s and *for all* in-range `Profile`s, summing
the points read exactly (zero offsets) from each `PointsAxis` of the
`PointsLayout` and mapping the total through the model's result mapping
equals the exact model prediction (`expit(LP)` for logistic, `LP` for ols)
within 1e-9.

**Validates: Requirements 2.8**

### Property 5: Alignment collinearity

*For all* valid `NomogramModel`s with 2 to 6 predictors and *for all*
in-range `Profile`s, the chained straight-line construction of
`readBackAlignment` with zero offsets lands on the `Result_Scale` at the y
whose inverse mapping equals the exact model prediction within 1e-9.

**Validates: Requirements 3.6, 4.4**

### Property 6: Combining step algebra

*For all* `Scale` pairs `(L, R)` with positive moduli and *for all* values
`(u, v)`, the straight line through `(x_L, m_L·u + o_L)` and
`(x_R, m_R·v + o_R)` crosses `x = x_W` at `y = m_W·(u+v) + o_W`, where
`(x_W, m_W, o_W)` is the `Combining_Step` output for `(L, R)`.

**Validates: Requirements 3.3**

### Property 7: Scale monotonicity

*For all* `Continuous_Predictor`s, result scales and Points axes, the
generated `Tick` positions are strictly monotone in the tick value and lie
within `[0, H]` on vertical scales or within the axis length on horizontal
axes.

**Validates: Requirements 6.8**

### Property 8: Spacing and sheet fit

*For all* valid `NomogramModel`s with 2 to 6 predictors, `buildAlignmentLayout`
returns either an `AlignmentLayout` in which no two vertical lines
(`Variable_Scale`, `Pivot_Scale` or `Result_Scale`) are closer than 8 mm and
the layout fits within 277 × 190 mm, or an `EngineError` with code
`DOES_NOT_FIT`.

**Validates: Requirements 5.2, 5.4, 5.6**

### Property 9: Certificate sanity

*For all* valid `NomogramModel`s and analysed-row sets, *for* `σ = 0`,
`runCertificate` reports a `maxAbsError` below 1e-9; and *for all* pairs
`0 ≤ σ1 < σ2` on a fixed seed, the reported `p95AbsError` at `σ2` is not
smaller than at `σ1`.

**Validates: Requirements 8.9, 8.10**

### Redundancy check across properties

The prework below identifies several additional testable acceptance
criteria (Requirements 1.1, 1.3–1.6, 6.9, 8.3, 8.8, 9.7, 10.4) that are
genuinely universal properties. They are intentionally **not** promoted to
the five numbered properties above, because:

- Requirements 1.3–1.5 (`UNSUPPORTED_MODEL`, `SEPARATION`, `ZERO_RANGE`
  validation) are guard clauses whose "property" is really an input-space
  partition test — each is better covered by a handful of edge-case unit
  tests (k = 1, k = 7, a zero-range predictor) than a property, since the
  interesting behavior is a boundary, not a continuum.
- Requirement 1.1 (contribution functions reproduce `LP`) is implied by
  Property 4 and Property 5: both round-trip properties would fail
  immediately if `buildNomogramModel` mis-derived a contribution function,
  so a dedicated property would be redundant. It still gets a focused unit
  test for documentation.
- Requirement 1.6 (default ordering) and Requirement 6.9 (discrete-predictor
  tick monotonicity by contribution order) are example/edge-case concerns
  (there are only "ascending/descending/tie" cases to check), not a
  high-value use of 100+ random iterations.
- Requirement 8.3's "same seed ⇒ same z regardless of σ" and Requirement
  8.8's "identical certificates for identical inputs" are restated and
  subsumed by Property 9's monotonicity check, which already requires the
  shared-z scheme to hold in order to pass deterministically; a separate
  property would duplicate the same generators and assertion shape.
- Requirement 9.7 (script reproducibility) and Requirement 10.4 (identical
  results for identical inputs/seeds generally) are integration-level
  concerns about the `certificate` script and the public API surface, not
  about a pure function's input/output relationship — covered by an
  example-based integration test that runs the script twice and diffs
  the accuracy report minus the test-count line.

No properties were found to be redundant with each other among the five
numbered ones: each exercises a different module (points layout, alignment
read-back, raw combining algebra, tick generation, Monte Carlo audit) and a
different requirement cluster.

### Acceptance criteria prework

(Full per-criterion analysis; properties above are the testable subset
promoted to Correctness Properties.)

```
1.1 WHEN a fit result... THE Layout_Engine SHALL build a Nomogram_Model whose intercept and contribution
    functions reproduce LP for every row within 1e-9*max(1,|LP|)
  Thoughts: Universal over all fit results/rows, but mechanically implied by Property 4 and 5 (a wrong
  contribution function breaks the round-trip too). Give it a unit test for documentation, not a property.
  Testable: yes - property (subsumed by Properties 4/5, not separately promoted)
1.2 THE Layout_Engine SHALL set the display range of each Continuous_Predictor to observed [min,max] by
    default, and [1st,99th] percentile WHERE selected
  Thoughts: Two concrete modes, testable with generated data by checking displayMin/Max against
  computed percentiles.
  Testable: yes - property
1.3 IF predictor count < 2 or > 6 THEN return UNSUPPORTED_MODEL
  Thoughts: A boundary check, not a continuum of behavior.
  Testable: edge-case
1.4 IF separationFlag THEN return SEPARATION and SHALL NOT produce a layout
  Thoughts: Boolean gate, boundary.
  Testable: edge-case
1.5 IF any Contribution_Range < 1e-12 THEN return ZERO_RANGE naming the predictor
  Thoughts: Boundary on a continuous quantity (range), but it's a single threshold check, not a
  property with many interesting input variations beyond "above/below threshold".
  Testable: edge-case
1.6 default ordering is descending Contribution_Range, ties by original order; caller order used WHERE supplied
  Thoughts: Could be a property ("output order equals sorted order of input ranges") but it is a thin
  wrapper around Array.sort with a documented tie-break; one property and one tie-break unit test is
  adequate, low marginal value versus Property 4/5 coverage of the resulting geometry.
  Testable: yes - property (not separately promoted; low independent risk)
2.1-2.3 points_j formula, axes, horizontal placement
  Thoughts: These are the mechanism Property 4 (points round trip) exercises; testing the round trip
  is stronger than testing the formula in isolation (a formula bug that still round-trips is impossible
  here because reading uses the same formula).
  Testable: yes - property (covered by Property 4)
2.4-2.5 result-axis placement formulas for logistic/ols
  Thoughts: Same reasoning — covered by Property 4 via the read-back.
  Testable: yes - property (covered by Property 4)
2.6 choose s = largest mm/point ≤ max for which layout fits A4
  Thoughts: A closed-form min() as derived in the design; testable by property across random
  maxMmPerPoint and Rmax/ranges, asserting the chosen s against the closed form and the fit check.
  Testable: yes - property
2.7 IF cannot fit THEN DOES_NOT_FIT with required width/height
  Thoughts: Edge/boundary — construct a model whose minimum width exceeds 277mm (e.g. extreme range
  ratios) and check the error.
  Testable: edge-case
2.8 points round trip
  Testable: yes - property -> Property 4
3.1 Variable_Scale formula m_j=H/R_j, o_j=-m_j*minc_j spans [0,H]
  Thoughts: Direct algebraic check — for all predictors, m_j*maxc_j+o_j == H and m_j*minc_j+o_j==0.
  Testable: yes - property (folded into Property 5/7's generators; not separately numbered because it's
  an immediate corollary of the Scale definition used to build Property 5's fixture)
3.2 negative slope scales run downward without reversal
  Thoughts: Example case — generate one predictor with negative coefficient and check ticks still use
  the same m_j/o_j formula (no special-casing). Best as a unit test on a concrete negative-coefficient
  model, since "do not special-case" is a non-event to assert.
  Testable: yes - example
3.3 Combining_Step formula and the line-crossing guarantee
  Testable: yes - property -> Property 6
3.4 chaining order (V1,V2->W1, W(i-1)+V(i+1)->Wi), k-2 pivots
  Thoughts: Structural — for all k in [2,6], count of pivotScales == k-2. Simple invariant, folds
  naturally into the Property 5 fixture (same generator builds a model with k predictors and the test
  asserts both the pivot count and the collinearity).
  Testable: yes - property (covered by Property 5's fixture invariant)
3.5 Pivot_Scales have no tick labels
  Thoughts: A structural invariant on the returned data shape, checked as part of the Property 5 test
  (pivotScales[i].ticks is absent/empty by type) rather than a standalone numeric property.
  Testable: yes - property (covered by Property 5's fixture invariant)
3.6 combining-step line-crossing within 1e-9mm
  Testable: yes - property -> Property 6
3.7 Result_Scale spans y in [0,H] over S in [sum(minc_j), sum(maxc_j)]
  Thoughts: Corollary of the Combining_Step applied transitively; checked as an assertion inside the
  Property 5 test fixture.
  Testable: yes - property (covered by Property 5's fixture invariant)
4.1-4.2 result scale tick placement formulas (logistic/ols)
  Thoughts: Exercised end-to-end by Property 5 (readBackAlignment inverts exactly these formulas).
  Testable: yes - property (covered by Property 5)
4.3 omit labels by deterministic rule until Label_Pitch respected
  Thoughts: A property: for all axis lengths/moduli, no two kept same-side labels are closer than
  minPitch, and the kept set is a deterministic function of the input (run twice, same result).
  Testable: yes - property (folded into Property 7's monotonicity generator as an additional assertion,
  since both exercise resultTicks/continuousTicks over random ranges)
4.4 alignment collinearity
  Testable: yes - property -> Property 5
5.1 x(V1) = 0
  Thoughts: One-line structural check, part of Property 8's fixture setup.
  Testable: yes - property (covered by Property 8)
5.2 every pair of vertical lines >= 8mm apart
  Testable: yes - property -> Property 8
5.3 IF a pivot/result would violate 8mm THEN increase gap and recompute
  Thoughts: This is the mechanism; its outcome is exactly what Property 8 checks (the invariant holds
  after the mechanism runs), so it is not independently tested beyond Property 8.
  Testable: yes - property (covered by Property 8)
5.4 layout fits inside 277x190mm, H <= 190
  Testable: yes - property -> Property 8
5.5 IF needs > 277mm after adjustment THEN DOES_NOT_FIT with required width
  Thoughts: The complement outcome of Property 8 (either fits-and-spaced, or a typed error) — already
  part of Property 8's "either/or" statement.
  Testable: yes - property (covered by Property 8)
5.6 spacing property statement itself
  Testable: yes - property -> Property 8
6.1-6.3 nice-number major ticks, 3.5mm pitch, minor ticks halfway
  Thoughts: Minor-tick placement ("halfway") is a simple derived value; folded into the Property 7
  fixture as an extra assertion (minor tick position == average of its neighboring majors) rather than
  a separate property, since it shares the same generator.
  Testable: yes - property (covered by Property 7)
6.4 10mm pitch for horizontal Points axes
  Thoughts: Same monotonicity/pitch property as 6.2 with a different constant; covered by Property 7
  with axis kind as a generator parameter.
  Testable: yes - property (covered by Property 7)
6.5-6.6 one tick per level, staggering when < 3.5mm apart
  Thoughts: Discrete-tick generator — for all generated level sets and spacings, every level gets
  exactly one tick, and adjacent same-side ticks respect pitch after staggering. Shares Property 7's
  monotonicity fixture (non-decreasing by contribution order) plus a stagger-specific assertion.
  Testable: yes - property (covered by Property 7, discrete-ticks variant)
6.7 IF still too close after staggering THEN set overlapWarning naming the predictor
  Thoughts: Boundary condition reached only with many tightly-spaced levels; best as an edge-case/example
  test with a constructed 5-level predictor with near-equal contributions.
  Testable: edge-case
6.8 strict monotonicity + within-bounds for continuous/result/points ticks
  Testable: yes - property -> Property 7
6.9 non-decreasing monotonicity for discrete predictor ticks ordered by contribution, within [0,H]
  Thoughts: Same shape as 6.8 but non-decreasing (levels can tie) instead of strict; a close variant.
  Could be merged into Property 7 as a parameterized "strict for continuous, non-decreasing for
  discrete" property, but keeping the design's five properties aligned 1:1 with the testing steering
  document's numbered list (which states monotonicity as one property, #7) keeps traceability simple;
  this criterion is covered by Property 7's discrete-ticks test variant rather than promoted to its own
  numbered property.
  Testable: yes - property (covered by Property 7, discrete-ticks variant)
6.10 fewest-decimals label formatting
  Thoughts: A formatting rule with a small set of representative cases (step=1, 0.5, 0.01 etc).
  Testable: yes - example
7.1-7.3 read-back returns lines/marks/reading for alignment and points
  Thoughts: This is the mechanism under test by Property 4 and 5 directly (both call these functions
  with zero offsets).
  Testable: yes - property (covered by Properties 4/5)
7.4 offsets applied along axis direction before next line
  Thoughts: Exercised by Property 9 (certificate) which supplies non-zero offsets; also worth a direct
  unit/property on readBack alone with a hand-picked offset to pin the "along axis direction" semantics
  independent of the Monte Carlo layer.
  Testable: yes - property (folded into Property 9's offset-application path; documented with a unit test)
7.5 no offsets -> reading equals exact prediction within 1e-9
  Testable: yes - property -> Properties 4/5 (this *is* their zero-offset case)
7.6 IF profile value out of range or unknown level THEN OUT_OF_RANGE naming predictor
  Thoughts: Boundary/edge condition on input validation.
  Testable: edge-case
7.7 lines are plain data, no SVG/DOM
  Thoughts: A type-system/structural guarantee (interfaces contain only numbers/strings), not a runtime
  property — enforced by TypeScript's type checker and the "no React/DOM import" lint rule, not a test.
  Testable: no
8.1 draw N profiles by resampling with replacement, seeded
  Thoughts: Exercised as part of Property 9 and the certificate script's integration test; the
  resampling mechanism itself (uniform-ish coverage of rows for large N) is better suited to an example
  test on a small fixed dataset+seed asserting the exact resampled indices, since "correct resampling"
  given a PRNG is a concrete trace, not a universal property.
  Testable: yes - example
8.2 exclude out-of-range rows, report excluded count
  Thoughts: Edge case — construct a dataset with a known out-of-range row and check it's excluded and
  counted.
  Testable: edge-case
8.3 independent sigma*z error per Mark; same seed -> same z across sigma
  Testable: yes - property (subsumed by Property 9's monotonicity requirement; see property reflection)
8.4 convert perturbed reading to p/outcome and compare to exact prediction
  Thoughts: Mechanism exercised by Property 9.
  Testable: yes - property (covered by Property 9)
8.5 report median/p95/max absolute error in pp (logistic) or outcome units (ols)
  Thoughts: Unit-conversion detail checked alongside Property 9 and by a unit test fixing a known
  model/seed and checking the units of the reported numbers.
  Testable: yes - example
8.6 Certificate includes sigma, N, seed, excludedCount
  Thoughts: A data-shape/presence check — example test on one certificate object.
  Testable: yes - example
8.7 IF perturbed reading outside printed range THEN extend Scale linearly and count it
  Thoughts: Edge case — construct an offset large enough to push the reading past the printed ticks and
  check it's still included (not dropped) and computed via the same linear formula.
  Testable: edge-case
8.8 identical Certificates for identical inputs/seeds
  Thoughts: A determinism property, but already required for Property 9 to be meaningfully testable at
  all (otherwise "non-decreasing in sigma on a fixed seed" would be unverifiable); not separately
  promoted, see property reflection.
  Testable: yes - property (subsumed by Property 9)
8.9 sigma=0 -> maxAbsError < 1e-9
  Testable: yes - property -> Property 9
8.10 sigma1 < sigma2 -> p95 non-decreasing
  Testable: yes - property -> Property 9
8.11 every reported number computed, not hard-coded
  Thoughts: A code-review / provenance concern, not something a runtime test can observe from the
  output alone.
  Testable: no
9.1-9.7 certificate script behavior (load the demo CSV, fit, write the accuracy report, TODO fallback,
    non-zero exit on failure without overwriting, Windows-safe, reproducible)
  Thoughts: This is an I/O-heavy integration workflow (file read/write, process exit codes), not a pure
  function with a wide input space — the "input" is effectively fixed (one bundled CSV, one demo
  model). Best covered by a handful of integration tests: one happy-path run checked against expected
  report content (minus test count), one induced-failure run (e.g. temporarily point at a missing file)
  checked for non-zero exit and an untouched report file, and one repeated-run diff for reproducibility
  (Req 9.7).
  Testable: no (integration tests, not PBT)
10.1 no React/DOM/network imports
  Thoughts: Structural, enforced by ESLint's import restrictions and a grep-based smoke test, not PBT.
  Testable: no
10.2 public exports from the engine's public API barrel with one-line JSDoc
  Thoughts: A documentation/structural completeness check, enforced by lint rule + a smoke test that
  imports every expected symbol from the barrel.
  Testable: no
10.3 every geometric value in mm, y measured upward from bottom
  Thoughts: A convention, not independently observable from output alone (any numeric value could
  claim to be mm); correctness is verified indirectly by Properties 5-8 which encode this convention
  into their assertions (e.g. checking y in [0,H]).
  Testable: no
10.4 identical results for identical inputs and seeds
  Thoughts: General determinism, instantiated concretely by Property 9 for the certificate; for the
  layout functions it is implied by their being pure functions with no hidden state (no RNG, no clock),
  so a dedicated property adds little beyond what Properties 4-8 already assume (they call the layout
  functions twice via setup/assert and would fail on any nondeterminism).
  Testable: yes - property (subsumed by Properties 4-9; not separately promoted)
10.5 on failure return EngineError, never a partial layout
  Thoughts: Edge/boundary — constructed per failure mode (UNSUPPORTED_MODEL, ZERO_RANGE, DOES_NOT_FIT,
  SEPARATION, OUT_OF_RANGE), already covered by the edge-case tests for 1.3-1.5, 2.7, 5.5, 7.6.
  Testable: edge-case (covered by existing edge-case tests)
10.6 test files start with Requirement-N.M comment, use shared generators, 1e-9mm tolerance
  Thoughts: A test-authoring convention, not a property of the engine's behavior.
  Testable: no
```

## Error Handling

All failure paths return `{ kind: "error", code, message }` (never throw,
matching `model-engine`'s existing `EngineError` convention), with the four
new codes added to the shared type:

| Code | Raised by | Triggering condition |
|---|---|---|
| `UNSUPPORTED_MODEL` | `buildNomogramModel` | predictor count < 2 or > 6 (Req 1.3) |
| `ZERO_RANGE` | `buildNomogramModel` | a predictor's `R_j < 1e-12` (Req 1.5) |
| `DOES_NOT_FIT` | `buildPointsLayout`, `buildAlignmentLayout` | layout cannot respect spacing/pitch within 277×190 mm (Req 2.7, 5.5) |
| `OUT_OF_RANGE` | `readBackPoints`, `readBackAlignment` | a profile value is outside display range or an unknown level (Req 7.6) |

`SEPARATION` is re-used from `model-engine`'s existing codes
(`buildNomogramModel` returns it verbatim when `fit.separationFlag` is true,
Req 1.4) rather than being redefined.

The `certificate` script treats any `EngineError` from the fit or either
layout as fatal: it prints `error.message`, exits 1, and — like the
project's existing data-fetch script — never touches the accuracy report
until a successful run has built the full content in memory and written it
via a temp-file-then-rename (Req 9.6).

## Testing Strategy

**Property tests** (minimum 100 iterations; this project's default is 200
locally / 1,000 under `FC_RUNS` in the verify script, per the testing
steering document) implement Properties 4–9 above, one `describe`/`it` per
property, in the properties test folder, reusing the shared arbitraries
module for common generators (coefficients, predictor ranges, predictor
counts) and adding nomogram-specific generators there (random
`NomogramModel`s built from random coefficients/ranges, random σ pairs,
random profiles). Each test file opens with
`// Validates: nomogram-engine Requirement N.M` and each `it` block is
tagged `Feature: nomogram-engine, Property {n}: {property text}`, per the
structure steering document and this workflow's tagging convention.
Tolerances: `1e-9` mm for geometry, `1e-9` for probabilities, matching the
testing steering document's defaults (no exception needed here, unlike the
expit/logit graded bound in `model-engine`).

Planned property test files:

| File | Property |
|---|---|
| `points-round-trip.test.ts` | Property 4 |
| `alignment-collinearity.test.ts` | Property 5 |
| `combining-step-algebra.test.ts` | Property 6 |
| `scale-monotonicity.test.ts` | Property 7 |
| `nomogram-spacing.test.ts` | Property 8 |
| `certificate-sanity.test.ts` | Property 9 |

(All under the project's `tests/properties` folder, alongside the existing
`model-engine` property tests.)

**Unit tests** (under the project's `tests/unit` folder) cover the edge
cases and examples identified in the prework and not already exercised by a
property: `UNSUPPORTED_MODEL` at k=1/k=7, `SEPARATION` pass-through,
`ZERO_RANGE` naming, negative-slope scale (no reversal), `DOES_NOT_FIT` with
a constructed wide model, overlap-warning staggering, tick-label decimal
formatting, bootstrap resampling trace on a tiny fixed dataset+seed,
out-of-range `OUT_OF_RANGE` naming, and one integration test per
`certificate` script behavior (happy path content check against the demo
model's actual fit numbers, induced failure leaves the accuracy report
untouched, two runs produce identical output modulo the test-count line).

**Engine purity**: a smoke test (extending the existing engine API smoke
test already present for `model-engine`) imports every new symbol from the
engine's public API barrel and asserts the module has no `react`/`react-dom`
import in its dependency graph (static grep over the built dependency list,
matching the existing convention for that test file) — covering Requirement
10.1/10.2 without needing PBT.
