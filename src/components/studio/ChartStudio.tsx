import { useId, useMemo, useRef, useState } from "react";
import {
  AreaChart as AreaIcon,
  BarChart3,
  Check,
  Download,
  LineChart as LineIcon,
  PieChart as PieIcon,
  Plus,
  Trash2,
} from "lucide-react";
import { ChartData, ChartKind, StudioFile } from "@/src/types/chat";
import { cn } from "@/src/lib/utils";
import { PALETTE, seriesColor } from "@/src/lib/palette";
import { LiquidPill } from "@/src/components/ui/LiquidPill";
import { Switch } from "@/src/components/ui/switch";
import { LiquidChart, LiquidDonut, RankList, Sparkline, SplitBar } from "@/src/components/charts/LiquidChart";
import { fmt } from "@/src/components/charts/motion";
import { exportChartSvg, exportChartToPdf } from "./exporters";

interface ChartStudioProps {
  file: StudioFile;
  onUpdate: (patch: Partial<StudioFile>) => void;
}

const CHART_TYPES: Array<{ id: ChartKind; label: string; icon: typeof BarChart3 }> = [
  { id: "bar", label: "Bar", icon: BarChart3 },
  { id: "line", label: "Line", icon: LineIcon },
  { id: "area", label: "Area", icon: AreaIcon },
  { id: "pie", label: "Pie", icon: PieIcon },
];

/** Labels that follow each other in time: dates, months, years, quarters, weeks. */
const TIME = /^\s*(\d{4}([-/.]\d{1,2}){0,2}|\d{1,2}[-/.]\d{1,2}([-/.]\d{2,4})?|[QTS]\d{1,2}(\s+\d{4})?|(\d{1,2}\s+)?(jan|feb|f[ée]v|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|ao[uû]|sep|oct|nov|dec|d[ée]c|يناير|فبراير|مارس|أبريل|ابريل|ماي|يونيو|يوليوز|غشت|شتنبر|أكتوبر|اكتوبر|نونبر|دجنبر)\S*(\s+\d{1,4})?)\s*$/i;

function Card({ title, subtitle, children, className }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl bg-surface p-5", className)}>
      <h3 dir="auto" className="font-display text-[15px] font-semibold text-foreground">{title}</h3>
      {subtitle && <p dir="auto" className="mb-3 text-[12.5px] text-subtle-foreground">{subtitle}</p>}
      {children}
    </section>
  );
}

export function ChartStudio({ file, onUpdate }: ChartStudioProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const chart = file.chart ?? {
    chartType: "bar" as ChartKind,
    subtitle: "",
    xKey: "label",
    series: [{ key: "value", label: "Value", color: PALETTE[0] }],
    data: [{ label: "A", value: 10 }],
  };

  const updateChart = (next: ChartData) => {
    onUpdate({ chart: next, updatedAt: Date.now() });
  };

  const handleCellChange = (rowIdx: number, key: string, raw: string) => {
    const isLabel = key === chart.xKey;
    const coerced: string | number =
      !isLabel && raw.trim() !== "" && /^-?\d+(\.\d+)?$/.test(raw.trim())
        ? Number(raw.trim())
        : isLabel
          ? raw
          : 0;
    const data = chart.data.map((row, idx) =>
      idx === rowIdx ? { ...row, [key]: coerced } : row
    );
    updateChart({ ...chart, data });
  };

  const handleAddPoint = () => {
    const row: Record<string, string | number> = {
      [chart.xKey]: `Item ${chart.data.length + 1}`,
    };
    for (const s of chart.series) {
      row[s.key] = 0;
    }
    updateChart({ ...chart, data: [...chart.data, row] });
  };

  const handleRemovePoint = (idx: number) => {
    if (chart.data.length <= 1) return;
    updateChart({ ...chart, data: chart.data.filter((_, i) => i !== idx) });
  };

  const pillId = useId();
  const [range, setRange] = useState(0); // last N points; 0 = all
  const [compare, setCompare] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);

  const isTime = useMemo(() => chart.data.length > 1 && chart.data.filter((r) => TIME.test(String(r[chart.xKey] ?? ""))).length >= chart.data.length * 0.8, [chart.data, chart.xKey]);
  const total = chart.data.length;
  const ranges = isTime ? [7, 14, 30].filter((n) => n < total) : [];
  const span = range && ranges.includes(range) ? range : total;
  const rows = chart.data.slice(total - span);
  const canCompare = span * 2 <= total && chart.chartType !== "bar" && chart.chartType !== "pie";
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const series = chart.series.map((s, i) => ({
    key: s.key,
    label: s.label,
    color: seriesColor(s.color, i),
    values: rows.map((r) => num(r[s.key])),
    ...(compare && canCompare ? { previous: chart.data.slice(total - span * 2, total - span).map((r) => num(r[s.key])) } : {}),
  }));
  const visible = series.filter((s) => !hidden.includes(s.key));
  const labels = rows.map((r) => String(r[chart.xKey] ?? ""));
  const main = visible[0] ?? series[0];

  // The figures above the chart: the ones given with a dashboard, or read from the data.
  const kpis = useMemo(() => {
    if (chart.kpis?.length) return chart.kpis.map((k) => ({ ...k, hot: undefined as number | undefined }));
    if (!main || main.values.length < 2) return [];
    const v = main.values;
    const hi = v.indexOf(Math.max(...v));
    const lo = v.indexOf(Math.min(...v));
    const trend = v.length <= 26 ? v : v.slice(-26);
    const off = v.length - trend.length;
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    const out = [
      { label: "Highest · الأعلى", value: fmt(v[hi]), note: labels[hi], trend, hot: hi - off },
      { label: "Lowest · الأدنى", value: fmt(v[lo]), note: labels[lo], trend, hot: lo - off },
    ] as Array<{ label: string; value: string; note?: string; change?: string; upIsGood?: boolean; trend?: number[]; hot?: number }>;
    if (isTime) {
      const [a, b] = [v[v.length - 2], v[v.length - 1]];
      out.unshift({ label: "Latest · الأخير", value: fmt(b), change: a ? `${b >= a ? "+" : ""}${(((b - a) / Math.abs(a)) * 100).toFixed(1)}%` : undefined, note: `vs ${labels[v.length - 2]}`, trend: v });
    } else out.push({ label: "Average · المتوسط", value: fmt(avg), note: `${v.length} · ${main.label}` });
    return out;
  }, [chart.kpis, main, labels, isTime]);

  const items = useMemo(() => (main ? labels.map((label, i) => ({ label, value: main.values[i] })) : []), [labels, main]);
  const auto = !isTime && chart.chartType !== "pie" && items.length >= 4 && items.every((i) => i.value >= 0);
  const ranking = chart.ranking ?? (auto ? { title: "Top 5 · الأوائل", subtitle: main?.label, items: [...items].sort((a, b) => b.value - a.value).slice(0, 5) } : null);
  // Parts of a whole only make sense for amounts that add up, not for rates.
  const rate = /%|taux|rate|ratio|density|densit|average|moyenne|نسبة|كثافة|معدل|متوسط/i.test(`${file.name} ${chart.subtitle ?? ""} ${main?.label ?? ""}`);
  const share = chart.share ?? (auto && !rate ? { title: "Share · الحصص", subtitle: main?.label, items } : null);

  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <input
            type="text"
            value={file.name}
            onChange={(e) => onUpdate({ name: e.target.value, updatedAt: Date.now() })}
            className="w-48 min-w-0 truncate rounded-md bg-transparent px-1 py-0.5 font-display text-xs font-semibold text-foreground hover:bg-surface-muted focus:bg-surface-muted focus:outline-none sm:w-56"
            aria-label="Chart title"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Interactive Chart Type Segmented Switch */}
          <div className="flex items-center gap-0.5 rounded-full bg-surface-muted p-0.5">
            {CHART_TYPES.map((ct) => {
              const Icon = ct.icon;
              const active = chart.chartType === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => updateChart({ ...chart, chartType: ct.id })}
                  className={cn(
                    "relative isolate inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer",
                    active
                      ? "text-foreground"
                      : "text-subtle-foreground hover:text-foreground"
                  )}
                >
                  {active && <LiquidPill id={`kind-${pillId}`} className="bg-surface" />}
                  <Icon className="h-3 w-3" />
                  <span className="hidden sm:inline">{ct.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => exportChartSvg(chartContainerRef.current, file.name)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            SVG
          </button>

          <button
            type="button"
            onClick={() => exportChartToPdf(file.name, chart)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-2.5 text-xs font-medium text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {kpis.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(215px,1fr))] gap-px overflow-hidden rounded-2xl bg-border">
          {kpis.map((k, i) => {
            const up = !String(k.change ?? "").trim().startsWith("-");
            return (
              <div key={`${k.label}${i}`} className="flex items-end justify-between gap-2 bg-surface px-4 py-3.5">
                <div className="min-w-0">
                  <p dir="auto" className="truncate text-[11.5px] font-medium text-muted-foreground">{k.label}</p>
                  <p dir="auto" className="mt-1 truncate font-display text-[26px] font-semibold leading-tight tracking-tight text-foreground">{k.value}</p>
                  <p dir="auto" className="mt-0.5 truncate text-[12px] text-subtle-foreground">
                    {k.change && (
                      <b className={cn("me-1 font-semibold", up === (k.upIsGood ?? true) ? "text-success" : "text-danger")}>
                        {up ? "↑" : "↓"} {k.change.replace(/^[+-]\s*/, "")}
                      </b>
                    )}
                    {k.note}
                  </p>
                </div>
                {k.trend && k.trend.length > 1 && <div className="shrink-0"><Sparkline values={k.trend} hot={k.hot} /></div>}
              </div>
            );
          })}
        </div>
      )}

      {/* Live Chart Canvas */}
      <div ref={chartContainerRef} className="rounded-2xl bg-surface p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 dir="auto" className="font-display text-[17px] font-semibold text-foreground">{file.name}</h3>
            <input
              type="text"
              dir="auto"
              value={chart.subtitle ?? ""}
              placeholder="Add chart subtitle or unit description…"
              onChange={(e) => updateChart({ ...chart, subtitle: e.target.value })}
              aria-label="Chart subtitle"
              className="mt-0.5 w-full bg-transparent text-[12.5px] text-subtle-foreground placeholder:text-subtle-foreground/60 focus:outline-none"
            />
          </div>
          {ranges.length > 0 && chart.chartType !== "pie" && (
            <div className="flex items-center gap-0.5 rounded-full bg-surface-muted p-0.5" role="group" aria-label="Period">
              {[...ranges, 0].map((n) => {
                const on = (ranges.includes(range) ? range : 0) === n;
                return (
                  <button key={n} type="button" aria-pressed={on} onClick={() => setRange(n)} className={cn("relative isolate h-7 rounded-full px-3 text-[12px] font-medium cursor-pointer", on ? "text-foreground" : "text-subtle-foreground hover:text-foreground")}>
                    {on && <LiquidPill id={`range-${pillId}`} className="bg-surface" />}
                    {n ? `Last ${n}` : "All"}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {chart.chartType === "pie" ? (
          <LiquidDonut items={items} height={250} />
        ) : (
          <LiquidChart kind={chart.chartType} labels={labels} series={visible} />
        )}

        {chart.chartType !== "pie" && (series.length > 1 || canCompare) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted-foreground">
            {series.length > 1 && series.map((s) => {
              const on = !hidden.includes(s.key);
              return (
                <button
                  key={s.key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => (on && visible.length === 1 ? undefined : setHidden(on ? [...hidden, s.key] : hidden.filter((k) => k !== s.key)))}
                  className="inline-flex items-center gap-2 cursor-pointer hover:text-foreground"
                >
                  <span className="flex h-[17px] w-[17px] items-center justify-center rounded-[5px] border-2 transition-colors" style={{ borderColor: s.color, background: on ? s.color : "transparent" }}>
                    {on && <Check className="h-3 w-3 text-white" strokeWidth={3.5} />}
                  </span>
                  <span dir="auto">{s.label}</span>
                </button>
              );
            })}
            {canCompare && (
              <label className="ms-auto inline-flex items-center gap-2 cursor-pointer">
                <Switch checked={compare} onCheckedChange={setCompare} />
                Vs. previous period
              </label>
            )}
          </div>
        )}
      </div>

      {(ranking || share) && (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {ranking && <Card title={ranking.title} subtitle={ranking.subtitle}><RankList items={ranking.items.slice(0, 8)} /></Card>}
          {share && (
            <Card title={share.title} subtitle={share.subtitle}>
              <SplitBar items={share.items} />
              <div className="mt-4"><LiquidDonut items={share.items} height={160} /></div>
            </Card>
          )}
        </div>
      )}

      {/* Inline Editable Chart Data Table */}
      <div className="relay-scroll shrink-0 overflow-auto rounded-2xl bg-surface">
        <div className="flex items-center justify-between border-b border-border px-3.5 py-2">
          <span className="font-display text-xs font-semibold text-foreground">
            Chart data points
          </span>
          <button
            type="button"
            onClick={handleAddPoint}
            className="inline-flex h-6 items-center gap-1 rounded-md bg-surface-muted px-2 text-[11px] font-medium text-foreground hover:bg-surface-hover cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Add point</span>
          </button>
        </div>

        <table className="w-full border-collapse text-xs">
          <thead className="bg-surface-elevated">
            <tr>
              <th className="border-b border-r border-border px-3 py-2 text-left font-display text-[11px] font-semibold text-muted-foreground">
                {chart.xKey}
              </th>
              {chart.series.map((s) => (
                <th
                  key={s.key}
                  className="border-b border-r border-border px-3 py-2 text-right font-display text-[11px] font-semibold text-muted-foreground last:border-r-0"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: seriesColor(s.color, chart.series.indexOf(s)) }}
                    />
                    {s.label}
                  </span>
                </th>
              ))}
              <th className="w-9 border-b border-border" />
            </tr>
          </thead>
          <tbody>
            {chart.data.map((row, rIdx) => (
              <tr key={rIdx} className="group hover:bg-surface-elevated/50">
                <td className="border-b border-r border-border p-0">
                  <input
                    type="text"
                    value={String(row[chart.xKey] ?? "")}
                    onChange={(e) => handleCellChange(rIdx, chart.xKey, e.target.value)}
                    className="w-full bg-transparent px-3 py-1.5 text-xs text-foreground focus:outline-none"
                  />
                </td>
                {chart.series.map((s) => (
                  <td key={s.key} className="border-b border-r border-border p-0">
                    <input
                      type="text"
                      value={String(row[s.key] ?? 0)}
                      onChange={(e) => handleCellChange(rIdx, s.key, e.target.value)}
                      className="w-full bg-transparent px-3 py-1.5 text-right font-mono text-xs text-foreground tabular-nums focus:outline-none"
                    />
                  </td>
                ))}
                <td className="border-b border-border p-1 text-center">
                  <button
                    type="button"
                    onClick={() => handleRemovePoint(rIdx)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-subtle-foreground opacity-0 transition-opacity hover:text-danger group-hover:opacity-100 cursor-pointer"
                    aria-label="Remove data point"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
