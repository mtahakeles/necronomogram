import {
  parseCSV,
  typeColumns,
  completeCaseFilter,
  buildDesignMatrix,
  fitLogistic,
  fitOLS,
  buildNomogramModel,
  buildAlignmentLayout,
  buildPointsLayout,
  runCertificate,
  profileFromRow,
  DEFAULT_SEED,
  type ParsedDataset,
  type FitResult,
  type NomogramModel,
  type AlignmentLayout,
  type PointsLayout,
  type Certificate,
  type Profile,
} from "../engine/index.js";

export interface Analysis {
  fit: FitResult;
  model: NomogramModel;
  alignment: AlignmentLayout | { kind: "error"; message: string };
  points: PointsLayout | { kind: "error"; message: string };
  profiles: Profile[];
  n: number;
  dropped: number;
}

export function loadCsv(text: string): ParsedDataset {
  return parseCSV(text);
}

/** Distinct non-missing values of a column. */
export function distinctValues(ds: ParsedDataset, col: string): string[] {
  const s = new Set<string>();
  for (const r of ds.rows) {
    const v = (r[col] ?? "").trim();
    if (v !== "" && v !== "?") s.add(v);
  }
  return [...s];
}

export function analyse(
  ds: ParsedDataset,
  outcome: string,
  predictors: string[],
  categorical: string[],
): Analysis | { kind: "error"; message: string } {
  const cols = [...predictors, outcome];
  const hints: Record<string, "categorical"> = {};
  for (const c of categorical) hints[c] = "categorical";
  const typed = typeColumns(ds, cols, hints);
  const { rows, droppedRows } = completeCaseFilter(ds.rows, cols);
  if (rows.length < 10) return { kind: "error", message: "Fewer than 10 complete rows for these columns." };
  let dm;
  try {
    dm = buildDesignMatrix(rows, typed, outcome, droppedRows);
  } catch (e) {
    const msg = typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : String(e);
    return { kind: "error", message: msg };
  }
  const binary = distinctValues(ds, outcome).length === 2;
  const fit = binary ? fitLogistic(dm, DEFAULT_SEED) : fitOLS(dm, DEFAULT_SEED);
  if (fit.kind === "error") return fit;
  const model = buildNomogramModel(
    fit,
    dm,
    typed.filter((t) => t.name !== outcome),
  );
  if ("kind" in model) return model;
  const alignment = buildAlignmentLayout(model);
  const points = buildPointsLayout(model);
  const profiles = rows.map((r) => profileFromRow(model, r));
  return { fit, model, alignment, points, profiles, n: rows.length, dropped: droppedRows };
}

export function certify(a: Analysis): { alignment?: Certificate; points?: Certificate } {
  const out: { alignment?: Certificate; points?: Certificate } = {};
  if (a.alignment.kind === "alignment") {
    const c = runCertificate(a.alignment, a.model, a.profiles);
    if (!("kind" in c)) out.alignment = c;
  }
  if (a.points.kind === "points") {
    const c = runCertificate(a.points, a.model, a.profiles);
    if (!("kind" in c)) out.points = c;
  }
  return out;
}

/** Readable names for the bundled demo columns. */
export const DEMO_LABELS: Record<string, string> = {
  age: "Age (years)",
  sex: "Sex (1 = male)",
  cp: "Chest pain type",
  trestbps: "Resting blood pressure",
  chol: "Cholesterol",
  fbs: "Fasting sugar > 120",
  restecg: "Resting ECG",
  thalach: "Max heart rate",
  exang: "Exercise angina",
  oldpeak: "ST depression",
  slope: "ST slope",
  ca: "Vessels coloured",
  thal: "Thallium test",
  disease: "Heart disease",
};

export const DEMO_PRESET = {
  outcome: "disease",
  predictors: ["age", "sex", "cp", "thalach", "exang", "oldpeak"],
  categorical: ["cp"],
};
