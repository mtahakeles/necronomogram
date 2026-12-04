# How we used Kiro

Everything here can be checked in the `.kiro` folder and the git history.

## Who wrote what

- **Kiro** wrote the whole model engine: CSV parsing and typing, the design matrix, Householder QR, Cholesky, logistic regression by IRLS, the separation check, AUC, Brier score, events per variable and 5-fold cross-validation, plus 25 test files (129 tests). Kiro also wrote the requirements and the design of the nomogram engine, the hook scripts, the data download script and the ESLint migration.
- **A human with an external assistant (Claude)** wrote the steering files and hook JSON, reviewed and corrected every spec phase, and wrote the English text. On the last day, after Kiro sessions stopped twice without output and a lost night of compute, the assistant wrote the nomogram geometry (from Kiro's design, reusing Kiro's `buildNomogramModel`), the studio UI, the deploy workflow and the task list of the nomogram-engine spec. Commit messages say which is which.

## Specs

| Spec | Type | Result |
|---|---|---|
| `model-engine` | feature, requirements first | 10 tasks, all done by Kiro |
| `eslint-flat-config-migration` | bug fix | ESLint 9 rejected `.eslintrc.cjs` after task 1 and broke `npm run verify`; Kiro diagnosed and moved to `eslint.config.js` |
| `nomogram-engine` | feature, requirements first | requirements and design by Kiro; implementation mostly by the assistant |

Before writing the nomogram design, Kiro measured the problem instead of guessing: it fitted the demo model and checked the chart width for all 720 predictor orders. 619 fit on A4; the default order needs 177.6 mm of the 277 mm available. Our implementation later produced 177.7 mm for the same chart.

Human review changed the specs before code existed:

1. Events per variable was computed from the total event count. The standard definition uses the smaller outcome class (Peduzzi et al., 1996). Fixed in the design and in `statistics.md`.
2. A 0/1 predictor would have been dummy-coded with the most frequent level as reference, which flips the sign of its slope and breaks the 2×2 test. Fixed: numeric 0/1 stays numeric.
3. A requirement asked for an absolute 1e-9 tolerance on the linear predictor; changed to 1e-9 · max(1, |LP|).
4. The Monte Carlo error was defined as σ·z with z from a seeded generator, so the property "the 95th percentile never decreases as σ grows" cannot fail by chance.

## Property-based testing found real problems

- **A bug in the code.** The CSV robustness property generated a column named `__proto__`. Assigning it to a plain object replaced the row's prototype and crashed column typing. Kiro added own-property checks in three files.
- **A bug in our spec.** `testing.md` required `|logit(expit(z)) − z| < 1e-9` for z in [−30, 30]. Kiro's property test measured an error of about 1e-3 at z = 30: `1 − expit(30)` keeps only a few significant digits in double precision. Kiro offered three options; we replaced the flat bound with `1e-12 + 4e-16 · e^|z|`. The test corrected the spec, not the code.
- **A tick 7e-12 outside its scale.** The scale monotonicity property found a tick label generated just outside the range when the endpoint was a rounding error away from a round number.

`npm run verify` runs 1,000 cases per property. 136 tests pass.

## Steering

Seven files: `product`, `tech`, `structure` (always included); `statistics` and `testing` (included when engine or test files are open); `design-language` (UI files); `writing-style` (manual). `statistics.md` is the math contract: every formula the engine and the charts use is written there once, and the specs reference it by section.

## Hooks

| Hook | Trigger | What it does |
|---|---|---|
| `engine-tests-on-save` | file saved in `src/engine` or `tests/properties` | runs the engine tests |
| `verify-after-task` | spec task finished | type check, lint, all tests with 1,000 runs per property |
| `guard-protected-files` | before any write tool | blocks agent writes to the steering files and the bundled dataset; it fired during the build when a task description contained the dataset path |
| `session-log` | agent stops | appends a timestamp and diff summary to `docs/kiro-log.md` |
| `property-test-companion` | new engine file | asks the agent for a matching property test |

## Other

- Custom agent `stat-reviewer`: read-only statistical review with shell access limited to tests and git.
- Playwright MCP server configured but left disabled.
- Credits: the free plan ran out twice before the hackathon credits arrived; that is why the last day was tight.
