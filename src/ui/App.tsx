import { useEffect, useMemo, useRef, useState } from "react";
import {
  readBackAlignment,
  readBackPoints,
  linearPredictor,
  expit,
  type ParsedDataset,
  type Certificate,
  type Profile,
  type PredictorSpec,
} from "../engine/index.js";
import { analyse, certify, distinctValues, loadCsv, DEMO_LABELS, DEMO_PRESET, type Analysis } from "./pipeline.js";
import { AlignmentChart, PointsChart } from "./Charts.js";
import { About } from "./About.js";

const pct = (p: number) => `${(100 * p).toFixed(1)}%`;

function defaultProfile(predictors: PredictorSpec[]): Profile {
  const p: Profile = {};
  for (const s of predictors) {
    if (s.kind === "continuous") p[s.name] = Number(((s.displayMin + s.displayMax) / 2).toPrecision(4));
    else p[s.name] = s.levels[0]!;
  }
  return p;
}

export function App() {
  const [ds, setDs] = useState<ParsedDataset | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [predictors, setPredictors] = useState<string[]>([]);
  const [categorical, setCategorical] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cert, setCert] = useState<{ alignment?: Certificate; points?: Certificate } | null>(null);
  const [tab, setTab] = useState<"alignment" | "points">("alignment");
  const [profile, setProfile] = useState<Profile>({});
  const [inkKey, setInkKey] = useState(0);
  const chartRef = useRef<HTMLDivElement>(null);

  const label = (n: string) => (isDemo ? (DEMO_LABELS[n] ?? n) : n);

  function run(d: ParsedDataset, out: string, preds: string[], cats: string[]) {
    setError(null);
    setCert(null);
    if (preds.length < 2 || preds.length > 6) {
      setError("Choose between 2 and 6 predictors.");
      setAnalysis(null);
      return;
    }
    const a = analyse(d, out, preds, cats);
    if ("kind" in a) {
      setError(a.message);
      setAnalysis(null);
      return;
    }
    setAnalysis(a);
    setProfile(defaultProfile(a.model.predictors));
    setInkKey((k) => k + 1);
    setTimeout(() => setCert(certify(a)), 30);
  }

  async function loadDemo() {
    const text = await fetch(`${import.meta.env.BASE_URL}data/heart-cleveland.csv`).then((r) => r.text());
    const d = loadCsv(text);
    setDs(d);
    setIsDemo(true);
    setOutcome(DEMO_PRESET.outcome);
    setPredictors(DEMO_PRESET.predictors);
    setCategorical(DEMO_PRESET.categorical);
    run(d, DEMO_PRESET.outcome, DEMO_PRESET.predictors, DEMO_PRESET.categorical);
  }

  async function onUpload(file: File) {
    const d = loadCsv(await file.text());
    setDs(d);
    setIsDemo(false);
    setAnalysis(null);
    setCert(null);
    const last = d.columnNames[d.columnNames.length - 1] ?? "";
    setOutcome(last);
    setPredictors(d.columnNames.filter((c) => c !== last).slice(0, 3));
    setCategorical([]);
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("demo")) void loadDemo();
  }, []);

  const readBack = useMemo(() => {
    if (!analysis) return undefined;
    if (tab === "alignment" && analysis.alignment.kind === "alignment") {
      const r = readBackAlignment(analysis.alignment, analysis.model, profile);
      return "kind" in r ? undefined : r;
    }
    if (tab === "points" && analysis.points.kind === "points") {
      const r = readBackPoints(analysis.points, analysis.model, profile);
      return "kind" in r ? undefined : r;
    }
    return undefined;
  }, [analysis, tab, profile]);

  const exact = useMemo(() => {
    if (!analysis) return NaN;
    const lp = linearPredictor(analysis.model, profile);
    return analysis.model.modelKind === "logistic" ? expit(lp) : lp;
  }, [analysis, profile]);

  const logistic = analysis?.model.modelKind === "logistic";
  const fmt = (v: number) => (logistic ? pct(v) : v.toFixed(2));

  function downloadSvg() {
    const svg = chartRef.current?.querySelector("svg");
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `necronomogram-${tab}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const activeCert = cert?.[tab];

  return (
    <div className="page">
      <header className="masthead no-print">
        <h1>Necronomogram</h1>
        <p className="lede">
          Fit a regression in your browser, raise it as a paper nomogram, and get a certificate of how accurately a
          human can read it.
        </p>
      </header>

      <section className="panel no-print">
        <h2>1. Data</h2>
        <div className="row">
          <button className="primary" onClick={() => void loadDemo()}>
            Load the heart disease demo
          </button>
          <label className="file">
            or upload a CSV
            <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && void onUpload(e.target.files[0])} />
          </label>
        </div>
        {ds && (
          <p className="muted">
            {ds.rows.length} rows, {ds.columnNames.length} columns{isDemo ? " · UCI Heart Disease (Cleveland), CC BY 4.0" : ""}
          </p>
        )}
      </section>

      {ds && (
        <section className="panel no-print">
          <h2>2. Model</h2>
          <div className="row">
            <label>
              Outcome{" "}
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {ds.columnNames.map((c) => (
                  <option key={c} value={c}>
                    {label(c)}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted">
              {distinctValues(ds, outcome).length === 2 ? "binary outcome → logistic regression" : "numeric outcome → linear regression"}
            </span>
          </div>
          <div className="predictors">
            {ds.columnNames
              .filter((c) => c !== outcome)
              .map((c) => (
                <div key={c} className="pred">
                  <label>
                    <input
                      type="checkbox"
                      checked={predictors.includes(c)}
                      onChange={(e) =>
                        setPredictors(e.target.checked ? [...predictors, c] : predictors.filter((p) => p !== c))
                      }
                    />{" "}
                    {label(c)}
                  </label>
                  {predictors.includes(c) && (
                    <label className="cat">
                      <input
                        type="checkbox"
                        checked={categorical.includes(c)}
                        onChange={(e) =>
                          setCategorical(e.target.checked ? [...categorical, c] : categorical.filter((p) => p !== c))
                        }
                      />{" "}
                      categorical
                    </label>
                  )}
                </div>
              ))}
          </div>
          <button className="primary" onClick={() => run(ds, outcome, predictors, categorical)}>
            Fit and raise the nomogram
          </button>
          {error && <p className="warn">{error}</p>}
        </section>
      )}

      {analysis && (
        <>
          <section className="panel no-print">
            <h2>3. Model summary</h2>
            <div className="summary">
              <table>
                <thead>
                  <tr>
                    <th>Term</th>
                    <th>Estimate</th>
                    <th>SE</th>
                    {logistic && <th>Odds ratio</th>}
                  </tr>
                </thead>
                <tbody>
                  {analysis.fit.coefficients.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td>{c.estimate.toFixed(3)}</td>
                      <td>{c.se.toFixed(3)}</td>
                      {logistic && <td>{Math.exp(c.estimate).toFixed(2)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl className="metrics">
                <dt>Complete cases</dt>
                <dd>
                  {analysis.n} ({analysis.dropped} dropped)
                </dd>
                {analysis.fit.kind === "logistic" ? (
                  <>
                    <dt>Apparent AUC</dt>
                    <dd>{analysis.fit.metrics.apparentAUC.toFixed(3)}</dd>
                    <dt>5-fold CV AUC</dt>
                    <dd>{analysis.fit.metrics.cvAUC === null ? "n/a" : analysis.fit.metrics.cvAUC.toFixed(3)}</dd>
                    <dt>Brier score</dt>
                    <dd>{analysis.fit.metrics.apparentBrier.toFixed(3)}</dd>
                    <dt>Events per variable</dt>
                    <dd className={analysis.fit.metrics.lowEpvWarning ? "warn" : ""}>
                      {analysis.fit.metrics.epv.toFixed(1)}
                      {analysis.fit.metrics.lowEpvWarning ? " (below 10: risk of overfitting)" : ""}
                    </dd>
                  </>
                ) : (
                  <>
                    <dt>Apparent R²</dt>
                    <dd>{analysis.fit.metrics.apparentR2.toFixed(3)}</dd>
                    <dt>5-fold CV RMSE</dt>
                    <dd>{analysis.fit.metrics.cvRMSE === null ? "n/a" : analysis.fit.metrics.cvRMSE.toFixed(3)}</dd>
                  </>
                )}
              </dl>
            </div>
          </section>

          <section className="panel chart-panel">
            <div className="tabs no-print">
              <button className={tab === "alignment" ? "on" : ""} onClick={() => { setTab("alignment"); setInkKey((k) => k + 1); }}>
                Alignment nomogram
              </button>
              <button className={tab === "points" ? "on" : ""} onClick={() => { setTab("points"); setInkKey((k) => k + 1); }}>
                Points nomogram
              </button>
              <span className="spacer" />
              <button onClick={() => window.print()}>Print A4</button>
              <button onClick={downloadSvg}>Download SVG</button>
            </div>
            <div className="chart" ref={chartRef} key={inkKey}>
              {tab === "alignment" &&
                (analysis.alignment.kind === "alignment" ? (
                  <AlignmentChart
                    layout={analysis.alignment}
                    label={label}
                    readBack={readBack}
                    resultTitle={logistic ? `P(${label(outcome)})` : label(outcome)}
                  />
                ) : (
                  <p className="warn">{analysis.alignment.message}</p>
                ))}
              {tab === "points" &&
                (analysis.points.kind === "points" ? (
                  <PointsChart layout={analysis.points} label={label} readBack={readBack} />
                ) : (
                  <p className="warn">{analysis.points.message}</p>
                ))}
            </div>

            <div className="ruler-panel no-print">
              <h2>4. The ruler</h2>
              <p className="muted">Move a value and watch the straightedge. The chart reading is computed from the drawn lines only.</p>
              <div className="controls">
                {analysis.model.predictors.map((p) => (
                  <label key={p.name}>
                    <span>{label(p.name)}</span>
                    {p.kind === "continuous" ? (
                      <>
                        <input
                          type="range"
                          min={p.displayMin}
                          max={p.displayMax}
                          step={(p.displayMax - p.displayMin) / 200}
                          value={Number(profile[p.name] ?? p.displayMin)}
                          onChange={(e) => setProfile({ ...profile, [p.name]: Number(e.target.value) })}
                        />
                        <output>{Number(profile[p.name]).toFixed(1)}</output>
                      </>
                    ) : (
                      <select value={String(profile[p.name])} onChange={(e) => setProfile({ ...profile, [p.name]: e.target.value })}>
                        {p.levels.map((l) => (
                          <option key={l}>{l}</option>
                        ))}
                      </select>
                    )}
                  </label>
                ))}
              </div>
              <div className="readout">
                <div>
                  <span className="k">Chart reading</span>
                  <span className="v blood">{readBack ? fmt(readBack.reading) : "—"}</span>
                </div>
                <div>
                  <span className="k">Exact model</span>
                  <span className="v">{fmt(exact)}</span>
                </div>
              </div>
            </div>
          </section>

          <section className="panel seal-panel">
            <div className="seal" aria-hidden="true">
              <span>✠</span>
            </div>
            <div>
              <h2>Certificate of readability</h2>
              {activeCert ? (
                <>
                  <p>
                    A person who misplaces every mark by a typical <strong>{activeCert.sigma} mm</strong> will read this{" "}
                    {tab} chart within <strong>{activeCert.p95AbsError.toFixed(2)}</strong>
                    {logistic ? " percentage points" : " units"} of the exact model 95% of the time.
                  </p>
                  <table className="cert">
                    <tbody>
                      <tr>
                        <td>Median error</td>
                        <td>{activeCert.medianAbsError.toFixed(2)}{logistic ? " pp" : ""}</td>
                      </tr>
                      <tr>
                        <td>95th percentile</td>
                        <td>{activeCert.p95AbsError.toFixed(2)}{logistic ? " pp" : ""}</td>
                      </tr>
                      <tr>
                        <td>Worst of {activeCert.n.toLocaleString("en-US")}</td>
                        <td>{activeCert.maxAbsError.toFixed(2)}{logistic ? " pp" : ""}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="muted">
                    Monte Carlo: {activeCert.n.toLocaleString("en-US")} patient profiles resampled from the data, σ ={" "}
                    {activeCert.sigma} mm of independent error on each of the {activeCert.marksPerReading} marks, seed{" "}
                    {activeCert.seed}. With σ = 0 the chart agrees with the model to 1e-9; that is checked by
                    property-based tests on random models.
                  </p>
                </>
              ) : (
                <p className="muted">Running 10,000 simulated readings…</p>
              )}
            </div>
          </section>
        </>
      )}

      <div className="no-print">
        <About />
      </div>

      <footer className="no-print">
        <p>
          <strong>For research and education. Not for clinical decisions without validation.</strong>
        </p>
        <p className="muted">
          Demo data: Janosi, Steinbrunn, Pfisterer and Detrano (1988), Heart Disease, UCI Machine Learning Repository,
          doi:10.24432/C52P4X, CC BY 4.0 (outcome recoded as num &gt; 0). Everything runs in your browser; no data leaves your computer. Built with Kiro.
        </p>
      </footer>
    </div>
  );
}
