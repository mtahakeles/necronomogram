# Bugfix: ESLint Flat Config Migration

## Bug Description

`npm run verify` fails immediately after the ESLint step because ESLint 9.x no
longer auto-discovers `.eslintrc.*` files. The project had a `.eslintrc.cjs`
(legacy format) but ESLint 9.39 requires a flat config file
(`eslint.config.js`, `.mjs`, or `.cjs`).

Error observed:
  ESLint couldn't find an eslint.config.(js|mjs|cjs) file.

## Root Cause

ESLint 9 dropped support for the legacy eslintrc config system by default.
The project's `.eslintrc.cjs` was simply ignored, causing ESLint to exit with
a non-zero code and aborting the `verify` script before vitest runs.

## Fix

1. Create `eslint.config.js` using `@typescript-eslint/eslint-plugin`'s
   `flat/recommended` preset.
2. Delete `.eslintrc.cjs`.
3. Preserve all original rules: `no-unused-vars` (argsIgnorePattern "^_"),
   `explicit-function-return-type: off`, `no-explicit-any: warn`.
4. Global ignores block for `dist/**`, `node_modules/**`, `**/*.cjs`.
5. `eslint src tests` works on Windows with ESLint 9.39.5.

## Verification

`npm run verify` (tsc, eslint, vitest) exits 0.

## Files Changed

- Created: eslint.config.js
- Deleted: .eslintrc.cjs