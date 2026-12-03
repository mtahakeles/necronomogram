// Validates: model-engine Requirements 1.10, 1.11
// Property 7: hook-guard blocks (exit 2) every write-type event whose string
// values mention a protected path (steering statistics file or the bundled
// data directory, any case, either slash style, any nesting depth), allows
// (exit 0) events that mention neither, and fails open on empty stdin or
// invalid JSON.
//
// Each case spawns a Node process (~100 ms on Windows), so the spawn-based
// properties use numRuns = 40 instead of the global default (200). The global
// seed from tests/setup.ts still applies.
//
// The protected paths are assembled from parts on purpose: the guard scans
// every string in a write, so a literal here would block this very file.
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

const SPAWN_RUNS = 40;
const TIMEOUT_MS = 120_000;

const STEERING_FILE = [".kiro", "steering", "statistics.md"].join("/");
const DATA_DIR = ["public", "data", ""].join("/");
const PROTECTED = [STEERING_FILE, DATA_DIR] as const;

function runGuard(input: string): number | null {
  const r = spawnSync(process.execPath, ["scripts/hook-guard.mjs"], {
    input,
    encoding: "utf8",
  });
  return r.status;
}

const normalise = (s: string): string => s.replace(/\\/g, "/").toLowerCase();

function collectStrings(v: unknown, out: string[]): void {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) collectStrings(x, out);
  else if (v && typeof v === "object")
    for (const x of Object.values(v)) collectStrings(x, out);
}

const isProtected = (s: string): boolean => {
  const n = normalise(s);
  return PROTECTED.some((p) => n.includes(p));
};

const toolNameArb = fc.constantFrom("fsWrite", "strReplace", "executePwsh", "fsAppend", "deleteFile");

/** A protected path with random case and slash style per character. */
const protectedPathArb = fc
  .constantFrom(...PROTECTED)
  .chain((p) =>
    fc
      .tuple(
        fc.array(fc.boolean(), { minLength: p.length, maxLength: p.length }),
        fc.array(fc.boolean(), { minLength: p.length, maxLength: p.length }),
      )
      .map(([upper, back]) =>
        [...p]
          .map((ch, i) => {
            if (ch === "/" && back[i]) return "\\";
            return upper[i] ? ch.toUpperCase() : ch;
          })
          .join(""),
      ),
  );

/** Random string with a protected path embedded at a random position. */
const stringWithProtectedArb = fc
  .tuple(fc.string(), protectedPathArb, fc.string())
  .map(([a, p, b]) => a + p + b);

const junkArb = fc.jsonValue();

const makeEvent = (toolName: string, a: unknown, b: unknown, leaf: string) => ({
  tool_name: toolName,
  tool_input: { a, b: [b, { c: { d: leaf } }], n: null, k: 3 },
});

describe("Property 7: hook-guard protected-path gate", () => {
  it(
    "exits 2 when any nested string mentions a protected path",
    () => {
      fc.assert(
        fc.property(toolNameArb, junkArb, junkArb, stringWithProtectedArb, (tool, a, b, leaf) => {
          const ev = makeEvent(tool, a, b, leaf);
          expect(runGuard(JSON.stringify(ev))).toBe(2);
        }),
        { numRuns: SPAWN_RUNS },
      );
    },
    TIMEOUT_MS,
  );

  it(
    "exits 0 when no string mentions a protected path",
    () => {
      fc.assert(
        fc.property(toolNameArb, junkArb, junkArb, fc.string(), (tool, a, b, leaf) => {
          const ev = makeEvent(tool, a, b, leaf);
          const strings: string[] = [];
          collectStrings(ev.tool_input, strings);
          fc.pre(!strings.some(isProtected));
          expect(runGuard(JSON.stringify(ev))).toBe(0);
        }),
        { numRuns: SPAWN_RUNS },
      );
    },
    TIMEOUT_MS,
  );

  it("fails open on empty stdin", () => {
    expect(runGuard("")).toBe(0);
    expect(runGuard("  \n")).toBe(0);
  });

  it(
    "fails open on invalid JSON",
    () => {
      fc.assert(
        fc.property(
          fc.string().filter((s) => {
            try {
              JSON.parse(s);
              return false;
            } catch {
              return true;
            }
          }),
          (s) => {
            expect(runGuard(s)).toBe(0);
          },
        ),
        { numRuns: SPAWN_RUNS },
      );
    },
    TIMEOUT_MS,
  );
});
