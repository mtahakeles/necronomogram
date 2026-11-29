import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["tests/setup.ts"],
    include: [
      "src/engine/**/*.test.ts",
      "tests/properties/**/*.test.ts",
      "tests/unit/**/*.test.ts",
    ],
    passWithNoTests: true,
  },
});
