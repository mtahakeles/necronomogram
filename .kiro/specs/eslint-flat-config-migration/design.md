# Design: ESLint Flat Config Migration

## Overview

Replace the legacy `.eslintrc.cjs` with an ESLint 9-compatible flat config (`eslint.config.js`) so that `npm run verify` passes end-to-end.

## Approach

Use `@typescript-eslint/eslint-plugin` v8's built-in `flat/recommended` config array, which bundles the parser registration and recommended rule set. Apply project-specific overrides in a second config object scoped to `src/**/*.{ts,tsx}` and `tests/**/*.{ts,tsx}`.

## Config Structure

`eslint.config.js` exports a `FlatConfig[]` array with three sections:

1. **Global ignores** — standalone object: `{ ignores: ["dist/**", "node_modules/**", "**/*.cjs"] }`
2. **Spread flat/recommended** — `...tsPlugin.configs["flat/recommended"]`  
   Registers parser + plugin and applies recommended rules.
3. **Project overrides** — scoped to TypeScript source files:
   - `no-unused-vars: off` (defer to `@typescript-eslint/no-unused-vars`)
   - `no-undef: off` (TypeScript handles this)
   - `no-console: off`
   - `@typescript-eslint/no-unused-vars: ["error", { argsIgnorePattern: "^_" }]`
   - `@typescript-eslint/explicit-function-return-type: off`
   - `@typescript-eslint/no-explicit-any: warn`

## Why not `typescript-eslint` unified package?

The project already has `@typescript-eslint/eslint-plugin` and `@typescript-eslint/parser` installed. Using them directly avoids adding a new dependency. The `flat/recommended` key on the plugin object is the idiomatic ESLint 9 path.

## Windows Compatibility

- Config uses forward-slash glob patterns, which ESLint normalises on Windows.
- No shell-specific quoting is needed; `eslint src tests` passes directory names directly.
- `cross-env` in the `verify` script already handles env-var differences.

## Files

| File | Action |
|------|--------|
| `eslint.config.js` | Created — flat config |
| `.eslintrc.cjs` | Deleted |
