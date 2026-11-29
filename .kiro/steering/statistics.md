---
inclusion: fileMatch
fileMatchPattern: ["src/engine/**/*.ts", "tests/**/*.ts", "scripts/**/*.mjs"]
---

# Statistics and geometry rules (source of truth)

These formulas are the contract. If code and this file disagree, the code is wrong. If you believe this file is wrong, stop and say so instead of silently deviating.

## 1. Data
- Complete-case analysis on the selected columns. Report the number of dropped rows.
- A column is **binary** if it has exactly 2 distinct non-missing values; **categorical** if it is non-numeric or has ≤ 8 distinct integer values and the user marks it categorical; otherwise **continuous**.
- Categorical predictors use treatment (dummy) coding with the most frequent level as reference.
- The outcome for logistic regression must be binary; map it to {0,1} and show the user which value is 1.

## 2. Model fitting
Linear predictor: `LP = b0 + Σ_j c_j(x_j)` where `c_j(x) = b_j · x` for continuous predictors and `c_j(level) = b_level` (0 for the reference level) for categorical ones.

### Linear regression (OLS)
- Solve with Householder QR on the design matrix (never invert XᵀX directly).
- Report coefficients, standard errors `sqrt(σ² · diag((XᵀX)⁻¹))` with `σ² = RSS/(n−p)`, R², RMSE.

### Logistic regression (IRLS / Newton–Raphson)
- Start at β = 0. Iterate `β ← β + (XᵀWX)⁻¹ Xᵀ(y − μ)`, `W = diag(μ(1−μ))`, solve via Cholesky.
- Converged when `max|Δβ| < 1e-8` or relative deviance change `< 1e-10`; give up after 50 iterations with a clear error.
- **Separation check:** if after convergence any `|b_j| > 50` on the standardized scale, or any fitted μ is within 1e-10 of 0 or 1 for more than 5% of rows, report "complete or quasi-complete separation: estimates are unreliable" and do not draw a nomogram.
- Standard errors from `(XᵀWX)⁻¹` at convergence.
- Compute `expit` and `logit` in a numerically stable way (`expit(z) = z ≥ 0 ? 1/(1+e^{−z}) : e^{z}/(1+e^{z})`).

### Model quality shown to the user
- Logistic: apparent AUC (Mann–Whitney), 5-fold cross-validated AUC (stratified, fixed seed), Brier score, events per variable (EPV = size of the **smaller** outcome class divided by the number of estimated predictor coefficients, dummies counted individually). If EPV < 10, show a warning.
- Numeric binary predictors coded exactly 0/1 stay a single 0/1 column (coefficient = "1 versus 0"); other binary predictors use treatment coding.
- Linear: R², adjusted R², RMSE, 5-fold CV RMSE.
- Always label in-sample numbers as "apparent".

## 3. Points nomogram
- `R_j = max c_j − min c_j` over the predictor's display range; `R_max = max_j R_j`.
- `points_j(x) = 100 · (c_j(x) − min c_j) / R_max`.
- Total points `T = Σ points_j`, axis range `[0, Σ 100·R_j/R_max]`.
- `LP = b0 + Σ_j min c_j + T · R_max / 100`; probability `p = expit(LP)` (logistic) or prediction `ŷ = LP` (linear).
- Display range of a continuous predictor: observed [min, max] by default; optional [1st, 99th] percentile.

## 4. Alignment nomogram (parallel scales, chained through pivots)
All geometry in millimetres; `y` measured **upward** from the bottom of the chart area (the UI flips to SVG coordinates).

A scale is `y = m · u + o` (modulus `m`, offset `o`), drawn as a vertical line at horizontal position `x`.

**Combining step.** Given a left scale (x_L, m_L, o_L) for value u and a right scale (x_R, m_R, o_R) for value v, the scale of `w = u + v` is
- `x_W = x_L + (x_R − x_L) · m_L / (m_L + m_R)`
- `m_W = m_L · m_R / (m_L + m_R)`
- `o_W = (m_R · o_L + m_L · o_R) / (m_L + m_R)`
A straight line through (x_L, m_L·u + o_L) and (x_R, m_R·v + o_R) crosses x = x_W at exactly `m_W·(u+v) + o_W`.

**Variable scales.** For predictor j with contribution range [min c_j, max c_j] and chart height H: `m_j = H / R_j`, `o_j = −m_j · min c_j`, so the scale spans [0, H]. Tick label for raw value x is drawn at `y = m_j · c_j(x) + o_j`. A negative coefficient simply makes the scale run downward; that is correct, do not "fix" it.

**Chaining.** Predictors are ordered by the user (default: descending R_j). Step 1 combines V1 and V2 into W1. Step i ≥ 2 combines W(i−1) (an unlabelled pivot line) and V(i+1). The last W is the **result scale**. With k predictors there are k−2 pivot lines.

**Result scale labels.** The result scale carries the sum `S = Σ c_j`. Logistic: label probability p at `y = m_W · (logit(p) − b0) + o_W`, using ticks from {0.01, 0.02, 0.05, 0.1, 0.2, …, 0.9, 0.95, 0.98, 0.99} that fall inside [0, H]. Linear: label ŷ at `y = m_W · (ŷ − b0) + o_W` with nice ticks.

**Spacing rule.** No two vertical lines (variable, pivot or result) closer than 8 mm. If a pivot would violate this, increase the horizontal gap before the next variable scale and recompute. The chart must fit A4 landscape (277 × 190 mm printable).

## 5. Ticks
- Continuous: "nice numbers" (1, 2, 5 × 10ⁿ) with labels at least 3.5 mm apart vertically; minor ticks halfway.
- Categorical: one tick per level; if two labels are closer than 3.5 mm, stagger them left/right.

## 6. Accuracy certificate (Monte Carlo reading error)
- Draw N = 10,000 profiles by resampling rows of the analysed data (bootstrap), fixed seed.
- Simulate a human reading: every mark the reader makes (each variable value, each pivot crossing, the final reading) gets an independent vertical error ~ Normal(0, σ) with σ = 0.5 mm (default; user can change).
- Convert the final reading to p (or ŷ) and compare with the exact model value.
- Report median, 95th percentile and maximum absolute error, in percentage points for logistic models and in outcome units for linear models. Print σ, N and the seed on the certificate.
- The certificate must also state that exact-geometry agreement (σ = 0) is verified by the property-based test suite, with the test count from the last run.
