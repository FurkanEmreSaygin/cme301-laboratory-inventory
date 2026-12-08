// Dashboard charts drawn as plain SVG (no chart library). Colors come from CSS variables in index.css
// (.viz scope, light and dark), validated for colour-blind separation. Every chart has a legend or
// direct labels, a hover tooltip and a table view, so no value depends on colour alone.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Lang, l, useApp } from "../lib";

export type ChartData = {
  movementsByDay: { day: string; txn_type: string | null; n: number }[] | null;
  expiryBuckets: { bucket: string; n: number }[];
  byCategory: { name: string; items: number }[];
  byType: { item_type: string; items: number }[];
};

const TYPES = ["RECEIPT", "ISSUE", "TRANSFER", "DISPOSAL"] as const;
const TYPE_LABEL = (lang: Lang, t: string) =>
  ({
    RECEIPT: l(lang, "Receipt", "Kabul"),
    ISSUE: l(lang, "Issue", "Çıkış"),
    TRANSFER: l(lang, "Transfer", "Transfer"),
    DISPOSAL: l(lang, "Disposal", "İmha"),
  })[t] ?? t;

/** Rounded-top bar path (4px data end, flat on the baseline). */
function topRounded(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}
/** Rounded-end horizontal bar path (rounded at the value end, flat at the axis). */
function endRounded(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
}
/** Width of the element in CSS pixels, so the SVG is drawn 1:1 and text keeps its size. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}
function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 2.5, 5, 10].find((k) => k * p >= v) ?? 10;
  return m * p;
}

function ChartCard({
  title,
  sub,
  legend,
  table,
  children,
}: {
  title: string;
  sub: string;
  legend?: ReactNode;
  table: ReactNode;
  children: ReactNode;
}) {
  const { lang } = useApp();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card panel viz">
      <div className="panel-title">
        <div>
          <h3>{title}</h3>
          <p>{sub}</p>
        </div>
        <button onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>
          {asTable ? l(lang, "Show chart", "Grafik olarak göster") : l(lang, "Show as table", "Tablo olarak göster")}
        </button>
      </div>
      {!asTable && legend}
      {asTable ? <div className="viz-table">{table}</div> : children}
    </section>
  );
}

// ------------------------------------------------------------------ stacked daily movements
export function MovementsChart({ rows }: { rows: NonNullable<ChartData["movementsByDay"]> }) {
  const { lang } = useApp();
  const [hover, setHover] = useState<number | null>(null);
  const days = [...new Set(rows.map((r) => r.day))];
  const data = days.map((day) => {
    const by: Record<string, number> = {};
    for (const t of TYPES) by[t] = rows.find((r) => r.day === day && r.txn_type === t)?.n ?? 0;
    return { day, by, total: TYPES.reduce((a, t) => a + by[t], 0) };
  });
  const sum = data.reduce((a, d) => a + d.total, 0);
  const [box, W] = useWidth(800);
  const H = 190, L = 30, B = 22, T = 8;
  const max = niceMax(Math.max(1, ...data.map((d) => d.total)));
  const step = (W - L) / data.length;
  const bw = Math.min(28, Math.max(4, step - 6));
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const fmt = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "2-digit", month: "short" });
  const h = hover !== null ? data[hover] : null;
  return (
    <ChartCard
      title={l(lang, "Stock movements, last 30 days", "Stok hareketleri, son 30 gün")}
      sub={l(lang, `${sum} movements · number of transactions per day`, `${sum} hareket · günlük işlem sayısı`)}
      legend={
        <div className="viz-legend">
          {TYPES.map((t, i) => (
            <span key={t}>
              <i style={{ background: `var(--series-${i + 1})` }} />
              {TYPE_LABEL(lang, t)}
            </span>
          ))}
        </div>
      }
      table={
        <table>
          <thead>
            <tr>
              <th>{l(lang, "DAY", "GÜN")}</th>
              {TYPES.map((t) => (
                <th key={t}>{TYPE_LABEL(lang, t).toUpperCase()}</th>
              ))}
              <th>{l(lang, "TOTAL", "TOPLAM")}</th>
            </tr>
          </thead>
          <tbody>
            {data
              .filter((d) => d.total > 0)
              .map((d) => (
                <tr key={d.day}>
                  <td>{fmt(d.day)}</td>
                  {TYPES.map((t) => (
                    <td key={t}>{d.by[t]}</td>
                  ))}
                  <td>{d.total}</td>
                </tr>
              ))}
          </tbody>
        </table>
      }
    >
      <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={l(lang, "Stacked bar chart of daily stock movements", "Günlük stok hareketlerinin yığılmış sütun grafiği")}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W} y1={y(v)} y2={y(v)} className={v === 0 ? "viz-base" : "viz-grid"} />
              <text x={L - 6} y={y(v) + 3} textAnchor="end" className="viz-tick">
                {v}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = L + i * step + (step - bw) / 2;
            let acc = 0;
            const segs = TYPES.map((t, si) => ({ t, si, v: d.by[t] })).filter((s) => s.v > 0);
            return (
              <g key={d.day} className={hover !== null && hover !== i ? "viz-dim" : ""}>
                {segs.map((s, k) => {
                  const y0 = y(acc);
                  acc += s.v;
                  const y1 = y(acc);
                  const top = k === segs.length - 1;
                  const hgt = Math.max(0, y0 - y1 - (top ? 0 : 2));
                  return top ? (
                    <path key={s.t} d={topRounded(x, y1, bw, hgt)} fill={`var(--series-${s.si + 1})`} />
                  ) : (
                    <rect key={s.t} x={x} y={y1 + 2} width={bw} height={hgt} fill={`var(--series-${s.si + 1})`} />
                  );
                })}
                <rect x={L + i * step} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
            <text key={i} x={L + i * step + step / 2} y={H - 6} textAnchor="middle" className="viz-tick">
              {fmt(data[i].day)}
            </text>
          ))}
        </svg>
        {h && (
          <div className="viz-tip" style={{ left: `${((L + (hover! + 0.5) * step) / W) * 100}%` }}>
            <strong>{fmt(h.day)}</strong>
            {TYPES.map((t, i) => (
              <span key={t}>
                <i style={{ background: `var(--series-${i + 1})` }} />
                {TYPE_LABEL(lang, t)}
                <b>{h.by[t]}</b>
              </span>
            ))}
            <span className="viz-tip-total">
              {l(lang, "Total", "Toplam")}
              <b>{h.total}</b>
            </span>
          </div>
        )}
      </div>
    </ChartCard>
  );
}

// ------------------------------------------------------------------ horizontal bar list (single series)
type HBar = { key: string; label: string; value: number; fill?: string; icon?: string };

function HBars({ bars, unit }: { bars: HBar[]; unit: (n: number) => string }) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const [box, W] = useWidth(520);
  const rowH = 30, labelW = 150, valueW = 70;
  const H = bars.length * rowH;
  const plotW = W - labelW - valueW;
  return (
    <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img">
        <line x1={labelW} x2={labelW} y1={0} y2={H} className="viz-base" />
        {bars.map((b, i) => {
          const w = (b.value / max) * plotW;
          const y = i * rowH + 7;
          return (
            <g key={b.key} className={hover && hover !== b.key ? "viz-dim" : ""} onMouseEnter={() => setHover(b.key)}>
              <rect x={0} y={i * rowH} width={W} height={rowH} fill="transparent" />
              <text x={labelW - 10} y={y + 11} textAnchor="end" className="viz-label">
                {b.icon ? `${b.icon} ` : ""}
                {b.label}
              </text>
              {b.value > 0 && <path d={endRounded(labelW, y, Math.max(3, w), rowH - 14)} fill={b.fill ?? "var(--series-1)"} />}
              <text x={labelW + Math.max(3, w) + 8} y={y + 11} className="viz-value">
                {unit(b.value)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const BUCKETS = ["expired", "d30", "d90", "d365", "later"] as const;

export function ExpiryChart({ rows }: { rows: ChartData["expiryBuckets"] }) {
  const { lang } = useApp();
  const n = (k: string) => rows.find((r) => r.bucket === k)?.n ?? 0;
  const label: Record<string, string> = {
    expired: l(lang, "Expired", "Süresi dolmuş"),
    d30: l(lang, "0–30 days", "0–30 gün"),
    d90: l(lang, "31–90 days", "31–90 gün"),
    d365: l(lang, "91–365 days", "91–365 gün"),
    later: l(lang, "Over a year", "1 yıldan fazla"),
  };
  // Status colours carry an icon and a label too (never colour alone).
  const bars: HBar[] = BUCKETS.map((k) => ({
    key: k,
    label: label[k],
    value: n(k),
    fill: k === "expired" ? "var(--status-critical)" : k === "d30" ? "var(--status-warning)" : "var(--series-1)",
    icon: k === "expired" ? "⛔" : k === "d30" ? "⚠" : undefined,
  }));
  const total = bars.reduce((a, b) => a + b.value, 0);
  const unit = (v: number) => l(lang, `${v} lots`, `${v} lot`);
  return (
    <ChartCard
      title={l(lang, "Expiry status of stock", "Stoğun son kullanma durumu")}
      sub={l(lang, `${total} lot positions with stock, by time left`, `Stoklu ${total} lot konumu, kalan süreye göre`)}
      table={
        <table>
          <thead>
            <tr>
              <th>{l(lang, "TIME LEFT", "KALAN SÜRE")}</th>
              <th>{l(lang, "LOT POSITIONS", "LOT KONUMU")}</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.key}>
                <td>{b.label}</td>
                <td>{b.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <HBars bars={bars} unit={unit} />
    </ChartCard>
  );
}

export function CategoryChart({ rows }: { rows: ChartData["byCategory"] }) {
  const { lang } = useApp();
  const bars: HBar[] = rows.map((r) => ({ key: r.name, label: r.name, value: r.items }));
  const unit = (v: number) => l(lang, `${v} items`, `${v} ürün`);
  return (
    <ChartCard
      title={l(lang, "Active items by category", "Kategoriye göre aktif ürünler")}
      sub={l(lang, `${rows.length} categories`, `${rows.length} kategori`)}
      table={
        <table>
          <thead>
            <tr>
              <th>{l(lang, "CATEGORY", "KATEGORİ")}</th>
              <th>{l(lang, "ACTIVE ITEMS", "AKTİF ÜRÜN")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.items}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <HBars bars={bars} unit={unit} />
    </ChartCard>
  );
}

// ------------------------------------------------------------------ donut (part-to-whole, 3 slices)
const ITEM_TYPES = ["REAGENT", "CHEMICAL", "CONSUMABLE"] as const;

/** Annular sector from angle a0 to a1 (radians, 0 = 12 o'clock, clockwise). */
function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const big = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0}A${r1},${r1} 0 ${big} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${big} 0 ${x3},${y3}Z`;
}

export function ItemTypeDonut({ rows }: { rows: ChartData["byType"] }) {
  const { lang } = useApp();
  const [hover, setHover] = useState<string | null>(null);
  const name = (t: string) =>
    ({ REAGENT: l(lang, "Reagent", "Reaktif"), CHEMICAL: l(lang, "Chemical", "Kimyasal"), CONSUMABLE: l(lang, "Consumable", "Sarf") })[t] ?? t;
  const data = ITEM_TYPES.map((t, i) => ({ t, i, n: rows.find((r) => r.item_type === t)?.items ?? 0 }));
  const total = data.reduce((a, d) => a + d.n, 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const pctText = (n: number) => (lang === "tr" ? `%${pct(n)}` : `${pct(n)}%`);
  const S = 180, c = S / 2, r1 = 84, r0 = 52;
  let a = 0;
  const slices = data
    .filter((d) => d.n > 0)
    .map((d) => {
      const a0 = a;
      a += (d.n / total) * Math.PI * 2;
      return { ...d, a0, a1: a };
    });
  const h = data.find((d) => d.t === hover);
  return (
    <ChartCard
      title={l(lang, "Items by type", "Türe göre ürünler")}
      sub={l(lang, `${total} active items · reagent, chemical, consumable`, `${total} aktif ürün · reaktif, kimyasal, sarf`)}
      table={
        <table>
          <thead>
            <tr>
              <th>{l(lang, "TYPE", "TÜR")}</th>
              <th>{l(lang, "ITEMS", "ÜRÜN")}</th>
              <th>{l(lang, "SHARE", "PAY")}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.t}>
                <td>{name(d.t)}</td>
                <td>{d.n}</td>
                <td>{pctText(d.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className="viz-donut" onMouseLeave={() => setHover(null)}>
        <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} role="img" aria-label={l(lang, "Donut chart of items by type", "Türe göre ürünlerin halka grafiği")}>
          {slices.length === 1 ? (
            <circle cx={c} cy={c} r={(r0 + r1) / 2} fill="none" strokeWidth={r1 - r0} stroke={`var(--series-${slices[0].i + 1})`} onMouseEnter={() => setHover(slices[0].t)} />
          ) : (
            slices.map((s) => (
              <path
                key={s.t}
                d={arc(c, c, r0, r1, s.a0, s.a1)}
                fill={`var(--series-${s.i + 1})`}
                stroke="var(--viz-surface)"
                strokeWidth={2}
                className={hover && hover !== s.t ? "viz-dim" : ""}
                onMouseEnter={() => setHover(s.t)}
              />
            ))
          )}
          <text x={c} y={c - 2} textAnchor="middle" className="viz-donut-num">
            {h ? h.n : total}
          </text>
          <text x={c} y={c + 16} textAnchor="middle" className="viz-tick">
            {h ? `${name(h.t)} · ${pctText(h.n)}` : l(lang, "items", "ürün")}
          </text>
        </svg>
        <ul className="viz-donut-legend">
          {data.map((d) => (
            <li key={d.t} className={hover && hover !== d.t ? "viz-dim" : ""} onMouseEnter={() => setHover(d.t)}>
              <i style={{ background: `var(--series-${d.i + 1})` }} />
              <span>{name(d.t)}</span>
              <b>{d.n}</b>
              <small>{pctText(d.n)}</small>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  );
}
