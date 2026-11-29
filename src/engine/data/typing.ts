import type { ParsedDataset, RawRow } from "./parse.js";

/** Column classification: binary (exactly 2 distinct non-missing values), categorical, or continuous. */
export type ColumnType = "binary" | "categorical" | "continuous";

/** The result of classifying one column of the dataset. */
export interface TypedColumn {
  name: string;
  type: ColumnType;
  /** For categorical columns: levels sorted by descending frequency, ties broken by first-occurrence order; levels[0] is the treatment-coding reference. */
  levels?: string[];
  /** For binary columns: the two distinct raw values in first-occurrence order. */
  binaryValues?: [string, string];
}

/** Values treated as missing for the purposes of type inference. */
function isMissing(v: string | undefined): boolean {
  return v === undefined || v === "" || v === "?";
}

/** A value is numeric when `parseFloat` yields a finite number that consumes the whole trimmed string. */
function isNumeric(v: string): boolean {
  const t = v.trim();
  if (t === "") return false;
  const n = Number(t);
  return Number.isFinite(n) && String(n) !== "NaN";
}

/**
 * Infer the type of one column from its raw string values.
 *
 * Rules (statistics.md §1):
 * - exactly 2 distinct non-missing values → binary
 * - non-numeric, OR numeric with ≤ 8 distinct integer values and a "categorical" user hint → categorical
 * - otherwise → continuous
 *
 * Binary `binaryValues` and categorical `levels` are ordered by descending
 * frequency with ties broken by first occurrence; index 0 is the reference.
 */
export function inferColumnType(
  values: (string | undefined)[],
  userHint?: "categorical",
): TypedColumn {
  // First-occurrence order of non-missing values
  const firstSeen: string[] = [];
  const counts = new Map<string, number>();
  for (const v of values) {
    if (isMissing(v)) continue;
    const key = v as string;
    if (!counts.has(key)) firstSeen.push(key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const name = ""; // callers override via typeColumns
  if (firstSeen.length === 2) {
    // Sort by descending frequency, ties by first occurrence
    const sorted = [...firstSeen].sort((a, b) => {
      const d = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
      return d !== 0 ? d : firstSeen.indexOf(a) - firstSeen.indexOf(b);
    });
    return {
      name,
      type: "binary",
      binaryValues: [sorted[0]!, sorted[1]!],
    };
  }

  const allNumeric = firstSeen.length > 0 && firstSeen.every(isNumeric);
  const distinctIntegers =
    firstSeen.length > 0 &&
    firstSeen.every((v) => isNumeric(v) && Number.isInteger(Number(v)));

  if (!allNumeric || (userHint === "categorical" && distinctIntegers && firstSeen.length <= 8)) {
    const sorted = [...firstSeen].sort((a, b) => {
      const d = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
      return d !== 0 ? d : firstSeen.indexOf(a) - firstSeen.indexOf(b);
    });
    return { name, type: "categorical", levels: sorted };
  }

  return { name, type: "continuous" };
}

/**
 * Classify the selected columns of a dataset using the rules above.
 * `hints` maps column names to a "categorical" hint.
 * Requirement 3.2, 3.7
 */
export function typeColumns(
  dataset: ParsedDataset,
  selectedCols: string[],
  hints: Record<string, "categorical"> = {},
): TypedColumn[] {
  return selectedCols.map((name) => {
    // Use hasOwnProperty to guard against prototype-polluting column names
    // (e.g. "__proto__", "constructor") — treat non-own values as undefined/missing.
    const values: (string | undefined)[] = dataset.rows.map((r: RawRow) =>
      Object.prototype.hasOwnProperty.call(r, name) ? r[name] : undefined,
    );
    const typed = inferColumnType(values, hints[name]);
    return { ...typed, name };
  });
}
