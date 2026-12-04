import type { AlignmentLayout, PointsLayout, ReadBackResult, Tick } from "../engine/index.js";

/** Chart styles live inside the SVG so a downloaded file looks the same as the page. */
export const CHART_CSS = `
.paper{fill:#efe6d2}
.ink{transform-box:fill-box;transform-origin:50% 100%;animation:ink 1.2s ease-out backwards}
@keyframes ink{from{transform:scale(1,0);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion: reduce){.ink{animation:none}}
@media print{.paper{fill:#fff}.ink{animation:none}}
.scale{stroke:#1d1a16;stroke-width:0.45;fill:none}
.scale.result{stroke-width:0.8}
.pivot{stroke:#1d1a16;stroke-width:0.25;stroke-dasharray:1 1.2;opacity:.55}
.tick{stroke:#1d1a16;stroke-width:0.3}
.tick-label{font:2.6px Georgia,serif;fill:#1d1a16}
.scale-title,.row-title{font:bold 3px Georgia,serif;fill:#1d1a16}
.result-title{fill:#8c1c13}
.sheet-title{font:bold 5px Georgia,serif;fill:#1d1a16;letter-spacing:.3px}
.sheet-sub,.sheet-foot{font:italic 2.5px Georgia,serif;fill:#5b5246}
.ruler{stroke:#8c1c13;stroke-width:0.5;stroke-linecap:round}
.mark{fill:#8c1c13}
.mark-final{fill:none;stroke:#8c1c13;stroke-width:0.5}
`;

/** A4 landscape sheet in mm. */
export const SHEET_W = 297;
export const SHEET_H = 210;
const TOP = 40;

type Label = (name: string) => string;

function TickMarks({ ticks, x, toY, flip }: { ticks: Tick[]; x: number; toY: (p: number) => number; flip?: boolean }) {
  return (
    <g>
      {ticks.map((t, i) => {
        const y = toY(t.position);
        const len = t.major ? 2 : 1;
        const right = (t.side === "right") !== (flip ?? false);
        return (
          <g key={i}>
            <line x1={x - (right ? 0 : len)} x2={x + (right ? len : 0)} y1={y} y2={y} className="tick" />
            {t.label !== "" && (
              <text x={right ? x + 2.8 : x - 2.8} y={y + 1} textAnchor={right ? "start" : "end"} className="tick-label">
                {t.label.replace(/\.0$/, "")}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Alignment nomogram: vertical scales; y in the layout is measured up from the bottom of each scale. */
export function AlignmentChart({
  layout,
  label,
  readBack,
  resultTitle,
}: {
  layout: AlignmentLayout;
  label: Label;
  readBack?: ReadBackResult | undefined;
  resultTitle: string;
}) {
  const H = layout.height;
  const ox = (SHEET_W - layout.width) / 2;
  const toY = (y: number) => TOP + H - y;
  const sc = layout.resultScale;
  const lastMark = readBack?.marks[readBack.marks.length - 1];
  // Stagger titles over three rows by horizontal order so neighbours 8 mm apart never collide.
  const titleXs = [...layout.variableScales.map((v) => v.x), sc.x].sort((a, b) => a - b);
  const titleY = (x: number) => TOP - 4 - 5 * (titleXs.indexOf(x) % 3);
  return (
    <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} className="sheet" role="img" aria-label="Alignment nomogram">
      <style>{CHART_CSS}</style>
      <rect x={0} y={0} width={SHEET_W} height={SHEET_H} className="paper" />
      <text x={10} y={12} className="sheet-title">Alignment nomogram</text>
      <text x={10} y={18} className="sheet-sub">Lay a straightedge through the first two scales, mark the dashed pivot, continue to the next scale.</text>
      {layout.pivotScales.map((p, i) => (
        <line key={`p${i}`} x1={ox + p.x} x2={ox + p.x} y1={toY(0)} y2={toY(H)} className="pivot ink" />
      ))}
      {layout.variableScales.map((s, i) => (
        <g key={s.predictorName}>
          <line x1={ox + s.x} x2={ox + s.x} y1={toY(0)} y2={toY(H)} className="scale ink" style={{ animationDelay: `${i * 0.25}s` }} />
          <text x={ox + s.x} y={titleY(s.x)} textAnchor="middle" className="scale-title">
            {label(s.predictorName)}
          </text>
          <TickMarks ticks={s.ticks} x={ox + s.x} toY={toY} />
        </g>
      ))}
      <g>
        <line x1={ox + sc.x} x2={ox + sc.x} y1={toY(0)} y2={toY(H)} className="scale result ink" />
        <text x={ox + sc.x} y={titleY(sc.x)} textAnchor="middle" className="scale-title result-title">{resultTitle}</text>
        <TickMarks ticks={sc.ticks} x={ox + sc.x} toY={toY} flip />
      </g>
      {readBack?.lines.map((l, i) => (
        <line key={`r${i}`} x1={ox + l.from.x} y1={toY(l.from.y)} x2={ox + l.to.x} y2={toY(l.to.y)} className="ruler" />
      ))}
      {readBack?.marks.map((m, i) => <circle key={`m${i}`} cx={ox + m.x} cy={toY(m.y)} r={0.9} className="mark" />)}
      {lastMark && <circle cx={ox + lastMark.x} cy={toY(lastMark.y)} r={1.8} className="mark-final" />}
      <text x={10} y={SHEET_H - 6} className="sheet-foot">Necronomogram · reading error certified by Monte Carlo · for research and education, not for clinical decisions without validation</text>
    </svg>
  );
}

/** Points nomogram: horizontal axes; rows carry y from the top, tick positions are x in mm. */
export function PointsChart({
  layout,
  label,
  readBack,
}: {
  layout: PointsLayout;
  label: Label;
  readBack?: ReadBackResult | undefined;
}) {
  const x0 = 62;
  const y0 = 18;
  return (
    <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} className="sheet" role="img" aria-label="Points nomogram">
      <style>{CHART_CSS}</style>
      <rect x={0} y={0} width={SHEET_W} height={SHEET_H} className="paper" />
      <text x={10} y={12} className="sheet-title">Points nomogram</text>
      {layout.rows.map((r, i) => {
        const y = y0 + r.y;
        const xs = r.ticks.map((t) => t.position);
        const below = r.role === "total" || r.role === "result";
        return (
          <g key={r.role}>
            <text x={x0 - 6} y={y + 1} textAnchor="end" className={`row-title ${r.role === "result" ? "result-title" : ""}`}>
              {["points", "total", "result"].includes(r.role) ? r.title : label(r.title)}
            </text>
            <line x1={x0 + Math.min(...xs)} x2={x0 + Math.max(...xs)} y1={y} y2={y} className="scale ink" style={{ animationDelay: `${i * 0.15}s` }} />
            {r.ticks.map((t, j) => {
              const up = t.side === "left" ? !below : below;
              return (
                <g key={j}>
                  <line x1={x0 + t.position} x2={x0 + t.position} y1={y} y2={y + (below ? 1 : -1) * (t.major ? 2 : 1)} className="tick" />
                  {t.label !== "" && (
                    <text x={x0 + t.position} y={up ? y - 3 : y + 5} textAnchor="middle" className="tick-label">
                      {t.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
      {readBack?.lines.map((l, i) => (
        <line key={`r${i}`} x1={x0 + l.from.x} y1={y0 + l.from.y} x2={x0 + l.to.x} y2={y0 + l.to.y} className="ruler" />
      ))}
      {readBack?.marks.map((m, i) => <circle key={`m${i}`} cx={x0 + m.x} cy={y0 + m.y} r={0.9} className="mark" />)}
      <text x={10} y={SHEET_H - 6} className="sheet-foot">Necronomogram · add the points, find the total, read the result directly below · for research and education</text>
    </svg>
  );
}
