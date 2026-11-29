/**
 * Pure seeded PRNG and shuffle utilities for the model-engine.
 * No React, no DOM, no network, no fast-check imports.
 */

/**
 * Returns a mulberry32 PRNG function; same seed always produces the same sequence (determinism guarantee).
 */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0; // coerce to uint32
  return function (): number {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fisher–Yates in-place shuffle; same rand sequence always produces the same permutation (determinism guarantee).
 */
export function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}
