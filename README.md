# Necronomogram

**Raise a dead technology from the grave: the paper nomogram, with a certificate of how accurately a human can read it.**

Necronomogram fits a logistic or linear regression in your browser and draws it as a printable A4 nomogram, both the classic points chart and the older alignment (straightedge) chart of Maurice d'Ocagne. It then prints something no other nomogram tool prints: a Monte Carlo certificate of reading error.

Live demo: https://mtahakeles.github.io/necronomogram/?demo · Built for Kiroween 2026, Resurrection category.

## Why

Clinical prediction models usually reach the bedside as a phone app or a web calculator. Paper still works where screens do not: a ward without Wi-Fi, a teaching session, an exam. Existing tools (R `rms::nomogram`, DynNom, simpleNomo) draw points nomograms, but none of them says how far a person with a pencil can drift from the model's answer. Necronomogram measures that drift.

## What it does

1. Load the bundled UCI Heart Disease (Cleveland) data or your own CSV. Nothing leaves the browser.
2. Pick an outcome and 2 to 6 predictors. A two-valued outcome gives logistic regression (IRLS), anything else gives linear regression (Householder QR).
3. See coefficients, odds ratios, apparent and 5-fold cross-validated AUC, Brier score and events per variable, with warnings for low EPV and separation.
4. Get two charts on an A4 landscape sheet, in millimetres:
   - an **alignment nomogram**: a straightedge through the scales, chained through pivot lines, lands on the predicted probability;
   - a **points nomogram**: add the points, read the risk below the total.
5. Move the ruler: change any value and watch the straight lines move. The chart reading is computed from the drawn lines only, and it matches the exact model.
6. Read the certificate. For the demo model:

| Chart | Median error | 95th percentile | Worst of 10,000 |
|---|---|---|---|
| Alignment | 0.54 pp | 2.89 pp | 7.35 pp |
| Points | 0.32 pp | 1.67 pp | 4.07 pp |

pp = percentage points of predicted probability, with an independent 0.5 mm error on every mark a reader makes. Full method and numbers: [docs/accuracy.md](docs/accuracy.md), reproduced by `npm run certificate`.

The alignment chart needs fewer tools (one straightedge, no arithmetic) but takes 11 marks for six predictors, so its error is larger. We report that instead of hiding it.

## How the math is checked

Property-based tests (fast-check, 1,000 runs per property in `npm run verify`) check, for random models with 2 to 6 predictors:

- the straight-line construction on the alignment chart returns the exact model prediction within 1e-9;
- reading the points exactly and summing them returns the exact prediction within 1e-9;
- the combining step of two scales is exact for any moduli and values;
- every pair of vertical lines is at least 8 mm apart and the chart fits A4, or the engine says it does not;
- tick positions are strictly monotone and stay on the scale;
- the certificate reports zero error at σ = 0 and its 95th percentile never decreases as σ grows;
- the logistic slope with one binary predictor equals the log odds ratio of the 2×2 table; OLS residuals are orthogonal to X; CSV parsing never puts NaN in a design matrix.

136 tests pass. Two of these properties found real problems during the build: a CSV column named `__proto__` that broke row objects, and a tolerance in our own spec that double precision cannot meet.

## Built with Kiro

See [the Kiro write-up](docs/kiro.md) (TODO) and the `.kiro` folder: three specs, a bug fix spec, seven steering files, five hooks and a custom statistical reviewer agent.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173/?demo
npm run verify       # type check, lint, all tests (1,000 runs per property)
npm run certificate  # rebuilds docs/accuracy.md
npm run build
```

## Data and licence

Demo data: Janosi, A., Steinbrunn, W., Pfisterer, M., & Detrano, R. (1988). Heart Disease. UCI Machine Learning Repository. https://doi.org/10.24432/C52P4X. CC BY 4.0. Outcome recoded as `num > 0`.

Code: MIT.

**For research and education. Not for clinical decisions without validation.**
