# Tasks: ESLint Flat Config Migration

## Task List

- [x] 1. Create `eslint.config.js` with flat config
  - Create `eslint.config.js` at project root
  - Spread `tsPlugin.configs["flat/recommended"]` for parser + recommended rules
  - Add global ignores block for `dist/**`, `node_modules/**`, `**/*.cjs`
  - Add project overrides scoped to `src/**/*.{ts,tsx}` and `tests/**/*.{ts,tsx}`
  - Preserve rules: `no-unused-vars` (argsIgnorePattern `^_`), `explicit-function-return-type: off`, `no-explicit-any: warn`

- [x] 2. Delete `.eslintrc.cjs`
  - Remove the legacy eslintrc config from the project root

- [x] 3. Verify `npm run verify` passes
  - Run `tsc --noEmit` — exits 0
  - Run `eslint src tests` — exits 0, ESLint 9 picks up flat config
  - Run `vitest run` — exits 0
  - Confirm no other config files or hook scripts were modified
