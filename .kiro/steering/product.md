---
inclusion: always
---

# Product: Necronomogram

## One sentence
Necronomogram turns a regression model built from your own data into a printable nomogram you can read with a ruler, and prints a tested accuracy certificate on it.

## The dead technology we resurrect
The nomogram (alignment chart), systematised by Maurice d'Ocagne in the 1880s–1890s. Engineers, artillery officers and physicians used it as a paper calculator: lay a straightedge across scales, read the answer where the line crosses the result scale. Electronic calculators killed it.

## Why it matters now
- Medicine still publishes nomograms: PubMed lists 7,338 papers with "nomogram" in the title or abstract in 2025, up from 399 in 2015. Making one still requires R or Python code.
- No tool reports how accurately a printed nomogram can be read. A clinician reading a chart has no idea whether the reading error is 0.5 or 5 percentage points.
- Paper works where devices do not: rural clinics, field work, power cuts, exam rooms where phones are not allowed. A nomogram is also fully transparent: every variable's contribution is visible.

## Users
1. **Clinical researchers** who fit a risk model and want a publication-quality, verified nomogram without writing R.
2. **Clinicians and field health workers** who use the printed chart.
3. **Statistics teachers and students** who use it to show how a regression model works.

## Core features (in priority order)
1. Load a CSV (or a bundled public demo dataset); choose an outcome and 2–6 predictors.
2. Fit logistic regression (binary outcome) or linear regression (numeric outcome) in the browser. Data never leaves the browser.
3. Draw a **points nomogram** (the classic clinical type).
4. Draw an **alignment nomogram** (the true resurrection): no arithmetic, only a straightedge through pivot lines.
5. Interactive ruler on screen: drag the ruler, see the reading and the exact model prediction side by side.
6. **Accuracy certificate** printed under each chart: Monte Carlo estimate of reading error under realistic pen/ruler placement error, plus a statement that exact-geometry correctness is verified by property-based tests.
7. Export: print-ready A4 (browser print / PDF) and SVG.

## Non-goals
- Not a medical device. Every chart and page shows: "For research and education. Not for clinical decisions without validation."
- No accounts, no server, no tracking.
- No model types beyond linear and logistic regression with main effects (no interactions, no splines) in this version.

## Product principles
- **Correct before pretty.** A wrong chart that looks good is worse than no chart.
- **30-second first result.** A judge opening the link must see a nomogram drawn from the demo dataset within 30 seconds, with one click.
- **Honest numbers.** Every number shown (accuracy, AUC, reading error) is computed, never hard-coded.
- **Spooky, but functional.** The Halloween theme (ink drawing itself, old engineering paper, a "resurrection" animation) must never reduce legibility. Printed output is clean black on white.
