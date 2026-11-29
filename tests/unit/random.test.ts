// Validates: model-engine Requirement 7.5

import { describe, it, expect } from "vitest";
import { mulberry32, shuffleInPlace } from "../../src/engine/random";

describe("mulberry32 PRNG", () => {
  it("identical seeds produce identical sequences", () => {
    const seq1 = Array.from({ length: 100 }, mulberry32(42));
    const seq2 = Array.from({ length: 100 }, mulberry32(42));
    expect(seq1).toEqual(seq2);
  });

  it("different seeds produce diverging sequences", () => {
    const seq42 = Array.from({ length: 100 }, mulberry32(42));
    const seq43 = Array.from({ length: 100 }, mulberry32(43));
    expect(seq42).not.toEqual(seq43);
  });

  it("all values fall in [0, 1)", () => {
    const rand = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const v = rand();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("shuffleInPlace", () => {
  it("shuffle is a permutation: same elements, same length, in a different order", () => {
    const original = Array.from({ length: 100 }, (_, i) => i); // [0..99]
    const arr = [...original];

    shuffleInPlace(arr, mulberry32(7));

    // Same length
    expect(arr).toHaveLength(original.length);

    // Same elements (sorted)
    expect([...arr].sort((a, b) => a - b)).toEqual(original);

    // Not the identity ordering (statistically certain for 100-element array)
    expect(arr).not.toEqual(original);
  });
});
