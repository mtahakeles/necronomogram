// @ts-check
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";

/**
 * Flat ESLint config using typescript-eslint's flat config helpers.
 * Spreads flat/recommended (3 config objects) then applies project-specific
 * overrides so that `eslint src tests` works on Windows with ESLint 9.x.
 *
 * @type {import("eslint").Linter.FlatConfig[]}
 */
const config = [
  // Global ignores — must be a standalone object with only "ignores"
  {
    ignores: ["dist/**", "node_modules/**", "**/*.cjs"],
  },

  // Spread typescript-eslint's flat/recommended (includes parser + plugin registration)
  ...tsPlugin.configs["flat/recommended"],

  // Project-specific overrides applied on top of flat/recommended
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
      globals: {
        // Browser globals
        window: "readonly",
        document: "readonly",
        navigator: "readonly",
        console: "readonly",
        // Node globals
        process: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
        // ES2022 built-ins
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        Promise: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        fetch: "readonly",
        structuredClone: "readonly",
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: {
      // Turn off base rule — @typescript-eslint version handles this
      "no-unused-vars": "off",
      // TypeScript's own type checker covers undefined references
      "no-undef": "off",
      "no-console": "off",

      // Rules matching the original .eslintrc.cjs configuration
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];

export default config;
