// Overview and stock-operation screens: dashboard, stock, receive, issue (FEFO), transfer, dispose, history.
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import {
  Async,
  Button,
  Empty,
  ErrorNotice,
  Field,
  api,
  downloadCsv,
  expiryText,
  expiryTone,
  fmtDate,
  fmtTime,
  isManager,
  l,
  qty,
  today,
  useApi,
  useApp,
} from "../lib";
import { CategoryChart, type ChartData, ExpiryChart, ItemTypeDonut, MovementsChart } from "./charts";

// ------------------------------------------------------------------ shared data types
export type ItemL = {
  item_id: number;
  catalog_no: string;
  name: string;
  item_type: "REAGENT" | "CONSUMABLE" | "CHEMICAL";
  unit: string;
  min_stock: number;
  storage_temp_c: number | null;
  is_active: boolean;
  category_id: number;
  category: string;
};
export type Loc = {
  location_id: number;
  name: string;
  location_type: string;
  temp_celsius: number | null;
  parent_id: number | null;
  path: string;
};
export type Lookups = {
  items: ItemL[];
  categories: { category_id: number; name: string }[];
  suppliers: { supplier_id: number; name: string }[] | null;
  locations: Loc[];
};
export type Movement = {
  txn_id: number;
  txn_type: "RECEIPT" | "ISSUE" | "TRANSFER" | "DISPOSAL";
  quantity: number;
  txn_time: string;
  reason: string | null;
  lot_no: string;
  item_name: string;
  catalog_no: string;
  unit: string;
  from: string;
  to: string | null;
  user: string;
};
type Position = {
  lot_id: number;
  location_id: number;
  quantity: number;
  lot_no: string;
  expiry_date: string;
  expired: boolean;
  item_id: number;
  item_name: string;
  catalog_no: string;
  unit: string;
  storage_temp_c: number | null;
  location: string;
  location_temp: number | null;
};

const TYPE_TR: Record<string, string> = { RECEIPT: "KABUL", ISSUE: "ÇIKIŞ", TRANSFER: "TRANSFER", DISPOSAL: "İMHA" };
const temp = (t: number | null | undefined) => (t === null || t === undefined ? "—" : `${t} °C`);

// ------------------------------------------------------------------ dashboard
type Dash = {
  alerts: { alert_type: string; n: number }[];
  expiring: { item_name: string; lot_no: string; days_left: number; quantity: number; unit: string }[];
  low: { item_id: number; name: string; on_hand: number; min_stock: number; unit: string }[];
  expired: number;
  recent: Movement[] | null;
  today: number | null;
  charts: ChartData;
};

export function Dashboard() {
  const { lang, go, me } = useApp();
  const state = useApi<Dash>("/dashboard");
  return (
    <Async state={state} lang={lang}>
      {(d) => {
        const by = (t: string) => d.alerts.find((a) => a.alert_type === t)?.n ?? 0;
        const open = d.alerts.reduce((a, b) => a + b.n, 0);
        const cards: [string, number, string, boolean][] = [
          [
            l(lang, "Open alerts", "Açık uyarılar"),
            open,
            l(
              lang,
              `${by("LOW_STOCK")} low stock · ${by("EXPIRY_SOON")} expiring · ${by("EXPIRED")} expired`,
              `${by("LOW_STOCK")} düşük stok · ${by("EXPIRY_SOON")} yaklaşan · ${by("EXPIRED")} süresi dolmuş`,
            ),
            false,
          ],
          [
            l(lang, "Expiring in 30 days", "30 günde süresi dolacak"),
            d.expiring.length,
            l(lang, "Lots that need your attention", "İlgilenilmesi gereken lotlar"),
            false,
          ],
          [
            l(lang, "Below minimum", "Minimumun altında"),
            d.low.length,
            l(lang, "Items to replenish", "İkmal edilecek ürünler"),
            true,
          ],
          [
            l(lang, "Expired with stock", "Stoklu süresi dolmuş"),
            d.expired,
            l(lang, "Lots to review for disposal", "İmha için incelenecek lotlar"),
            true,
          ],
        ];
        const viewer = me.roleId === 4;
        return (
          <>
            {!viewer && (
              <div className="page-actions">
                <Button onClick={() => go("receive")}>↓ {l(lang, "Receive stock", "Mal kabul")}</Button>
                <Button secondary onClick={() => go("issue")}>
                  ↑ {l(lang, "Issue stock", "Stok çıkışı")}
                </Button>
              </div>
            )}
            <div className="metric-grid">
              {cards.map((c) => (
                <div className="card metric" key={c[0]}>
                  <span>{c[0]}</span>
                  <strong>{c[1]}</strong>
                  <small>{c[2]}</small>
                  <i className={c[3] ? "red" : ""} />
                </div>
              ))}
            </div>
            <div className="dashboard-grid">
              <section className="card panel">
                <div className="panel-title">
                  <div>
                    <h3>{l(lang, "Expiring soon", "Yakında süresi dolacak")}</h3>
                    <p>{l(lang, "Prioritise these lots in your next runs.", "Sonraki çalışmalarda bu lotlara öncelik verin.")}</p>
                  </div>
                  <button onClick={() => go("stock")}>{l(lang, "View all", "Tümünü gör")} →</button>
                </div>
                {d.expiring.slice(0, 4).map((r) => (
                  <div className="exp-row" key={`${r.lot_no}-${r.item_name}`}>
                    <div>
                      <strong>{r.item_name}</strong>
                      <span>{r.lot_no}</span>
                    </div>
                    <span>{qty(r.quantity, r.unit)}</span>
                    <b>{expiryText(r.days_left, lang)}</b>
                  </div>
                ))}
                {!d.expiring.length && <Empty>{l(lang, "No lot expires in the next 30 days.", "Önümüzdeki 30 günde süresi dolan lot yok.")}</Empty>}
              </section>
              <section className="card panel low-stock">
                <div className="panel-title">
                  <h3>{l(lang, "Low stock", "Düşük stok")}</h3>
                  <button onClick={() => go("reports")}>{l(lang, "View all", "Tümünü gör")} →</button>
                </div>
                {d.low.slice(0, 4).map((r) => (
                  <div className="bar-row" key={r.item_id}>
                    <div>
                      <strong>{r.name}</strong>
                      <span>
                        {Number(r.on_hand).toFixed(2)} / {Number(r.min_stock).toFixed(2)} {r.unit}
                      </span>
                    </div>
                    <div>
                      <i style={{ width: `${Math.min(100, (r.on_hand / (r.min_stock || 1)) * 100)}%` }} />
                    </div>
                  </div>
                ))}
                {!d.low.length && <Empty>{l(lang, "Every item is above its minimum.", "Tüm ürünler minimumun üzerinde.")}</Empty>}
              </section>
            </div>
            {/* Movements chart only for roles that may read stock_transaction (null for the Viewer). */}
            {d.charts.movementsByDay && (
              <div className="chart-row">
                <MovementsChart rows={d.charts.movementsByDay} />
              </div>
            )}
            <div className="chart-row three">
              <ExpiryChart rows={d.charts.expiryBuckets} />
              <CategoryChart rows={d.charts.byCategory} />
              <ItemTypeDonut rows={d.charts.byType} />
            </div>
            {d.recent ? (
              <section className="recent">
                <h3>{l(lang, "Recent movements", "Son hareketler")}</h3>
                <p>
                  {l(lang, `Today · ${d.today ?? 0} stock movements`, `Bugün · ${d.today ?? 0} stok hareketi`)}
                </p>
                <MovementTable rows={d.recent} compact />
              </section>
            ) : (
              <>
                <div className="notice success viewer-note">
                  <strong>{l(lang, "Your inventory, at a glance", "Envanteriniz bir bakışta")}</strong>
                  <span>
                    {l(
                      lang,
                      "You have Viewer access. Explore stock, lot information and expiry reports without making changes.",
                      "Görüntüleyici erişiminiz var. Stok, lot bilgileri ve son kullanma raporlarını değişiklik yapmadan inceleyin.",
                    )}
                  </span>
                </div>
                <section className="card panel report-links">
                  <h3>{l(lang, "Inventory reports", "Envanter raporları")}</h3>
                  <div>
                    <Button secondary onClick={() => go("reports")}>{l(lang, "Low stock report →", "Düşük stok raporu →")}</Button>
                    <Button secondary onClick={() => go("reports")}>{l(lang, "Expiring lots report →", "Yaklaşan lotlar raporu →")}</Button>
                    <Button secondary onClick={() => go("reports")}>{l(lang, "Expired lots report →", "Süresi dolmuş lotlar raporu →")}</Button>
                  </div>
                </section>
              </>
            )}
          </>
        );
      }}
    </Async>
  );
}

export function MovementTable({ rows, compact }: { rows: Movement[]; compact?: boolean }) {
  const { lang } = useApp();
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{l(lang, "TIME", "ZAMAN")}</th>
            <th>{l(lang, "TYPE", "TÜR")}</th>
            <th>{l(lang, "ITEM / LOT", "ÜRÜN / LOT")}</th>
            {!compact && <th>{l(lang, "FROM → TO", "KAYNAK → HEDEF")}</th>}
            <th>{l(lang, "QUANTITY", "MİKTAR")}</th>
            <th>{l(lang, "USER", "KULLANICI")}</th>
            {!compact && <th>{l(lang, "REASON", "NEDEN")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.txn_id}>
              <td>{fmtTime(m.txn_time, lang)}</td>
              <td>
                <span className={`type ${m.txn_type.toLowerCase()}`}>{lang === "tr" ? TYPE_TR[m.txn_type] : m.txn_type}</span>
              </td>
              <td>
                {m.item_name} / {m.lot_no}
              </td>
              {!compact && (
                <td>
                  {m.txn_type === "RECEIPT" ? `→ ${m.from}` : m.txn_type === "TRANSFER" ? `${m.from} → ${m.to}` : `${m.from} →`}
                </td>
              )}
              <td>
                {m.txn_type === "RECEIPT" ? "+" : m.txn_type === "TRANSFER" ? "" : "−"}
                {qty(m.quantity, m.unit)}
              </td>
              <td>{m.user}</td>
              {!compact && <td>{m.reason ?? "—"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty>{l(lang, "No movements yet.", "Henüz hareket yok.")}</Empty>}
      <div className="table-footer">
        {l(lang, `${rows.length} movements`, `${rows.length} hareket`)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ stock overview
type StockRow = {
  catalog_no: string;
  item_name: string;
  lot_no: string;
  expiry_date: string;
  location: string;
  location_path: string;
  quantity: number;
  unit: string;
  days_left: number;
  item_type: string;
  category: string;
};

export function Stock() {
  const { lang, search: globalSearch } = useApp();
  const state = useApi<StockRow[]>("/stock");
  const [search, setSearch] = useState(globalSearch);
  const [category, setCategory] = useState("");
  const [location, setLocation] = useState("");
  const [expiry, setExpiry] = useState("all");
  const [hideExpired, setHideExpired] = useState(false);
  const [group, setGroup] = useState<"item" | "location" | "lot">("item");
  useEffect(() => setSearch(globalSearch), [globalSearch]);
  return (
    <Async state={state} lang={lang}>
      {(stock) => {
        const cats = [...new Set(stock.map((r) => r.category))].sort();
        const locs = [...new Set(stock.map((r) => r.location_path))].sort();
        const filtered = stock
          .filter(
            (r) =>
              (!hideExpired || r.days_left >= 0) &&
              (!category || r.category === category) &&
              (!location || r.location_path === location) &&
              (expiry === "all" ||
                (expiry === "soon" && r.days_left >= 0 && r.days_left <= 30) ||
                (expiry === "expired" && r.days_left < 0)) &&
              `${r.catalog_no} ${r.item_name} ${r.lot_no}`.toLowerCase().includes(search.toLowerCase()),
          )
          .sort((a, b) =>
            group === "location"
              ? a.location_path.localeCompare(b.location_path) || a.item_name.localeCompare(b.item_name)
              : group === "lot"
                ? a.lot_no.localeCompare(b.lot_no)
                : a.item_name.localeCompare(b.item_name) || a.expiry_date.localeCompare(b.expiry_date),
          );
        return (
          <>
            <div className="filters">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={l(lang, "Search item or lot...", "Ürün veya lot ara...")}
              />
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">{l(lang, "All categories", "Tüm kategoriler")}</option>
                {cats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">{l(lang, "All locations", "Tüm konumlar")}</option>
                {locs.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                <option value="all">{l(lang, "Expiry: All", "Son kullanma: Tümü")}</option>
                <option value="soon">{l(lang, "Expiry: within 30 days", "Son kullanma: 30 gün içinde")}</option>
                <option value="expired">{l(lang, "Expiry: expired", "Son kullanma: dolmuş")}</option>
              </select>
              <label className="check">
                <input type="checkbox" checked={hideExpired} onChange={(e) => setHideExpired(e.target.checked)} />{" "}
                {l(lang, "Hide expired", "Süresi dolanları gizle")}
              </label>
              <Button
                secondary
                onClick={() =>
                  downloadCsv(
                    "reagentry-stock.csv",
                    ["Catalogue no", "Item", "Lot", "Expiry", "Location", "Quantity", "Unit"],
                    filtered.map((r) => [r.catalog_no, r.item_name, r.lot_no, r.expiry_date, r.location_path, r.quantity, r.unit]),
                  )
                }
              >
                {l(lang, "Export CSV ↓", "CSV indir ↓")}
              </Button>
            </div>
            <div className="table-wrap stock-table">
              <table>
                <thead>
                  <tr>
                    <th>{l(lang, "ITEM / CATALOGUE NO.", "ÜRÜN / KATALOG NO.")}</th>
                    <th>LOT</th>
                    <th>{l(lang, "EXPIRY DATE", "SON KULLANMA")}</th>
                    <th>{l(lang, "LOCATION", "KONUM")}</th>
                    <th>{l(lang, "QUANTITY", "MİKTAR")}</th>
                    <th>{l(lang, "EXPIRY STATUS", "SON KULLANMA DURUMU")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={`${r.lot_no}-${r.catalog_no}-${r.location_path}`}>
                      <td>
                        {r.catalog_no} · {r.item_name}
                      </td>
                      <td>{r.lot_no}</td>
                      <td>{fmtDate(r.expiry_date, lang)}</td>
                      <td>{r.location_path}</td>
                      <td>{qty(r.quantity, r.unit)}</td>
                      <td>
                        <span className={`status ${expiryTone(r.days_left)}`}>{expiryText(r.days_left, lang)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filtered.length && <Empty>{l(lang, "No stock matches the filters.", "Filtrelere uyan stok yok.")}</Empty>}
              <div className="table-footer">
                {l(lang, `Showing ${filtered.length} of ${stock.length} rows`, `${stock.length} satırdan ${filtered.length} gösteriliyor`)}
                <span>v_stock_by_location</span>
              </div>
            </div>
            <div className="group-by">
              <span>{l(lang, "Group by", "Grupla")}</span>
              {(
                [
                  ["item", l(lang, "Item", "Ürün")],
                  ["location", l(lang, "Location", "Konum")],
                  ["lot", "Lot"],
                ] as const
              ).map(([k, t]) => (
                <button key={k} className={group === k ? "active" : ""} onClick={() => setGroup(k)}>
                  {t}
                </button>
              ))}
            </div>
          </>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ location tree picker
function LocationTree({ locations, value, onPick }: { locations: Loc[]; value: number | null; onPick: (id: number) => void }) {
  const kids = (pid: number | null) => locations.filter((x) => x.parent_id === pid);
  const render = (pid: number | null, depth: number): ReactNode =>
    kids(pid).map((x) => (
      <div key={x.location_id}>
        <button
          type="button"
          className={`tree-node ${value === x.location_id ? "picked" : ""}`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => onPick(x.location_id)}
        >
          <span>
            {value === x.location_id ? "✓ " : kids(x.location_id).length ? "⌄ " : "　"}
            {x.name}
          </span>
          <small>{temp(x.temp_celsius)}</small>
        </button>
        {render(x.location_id, depth + 1)}
      </div>
    ));
  return <div className="location-tree tree">{render(null, 0)}</div>;
}

function TempNotice({ item, location }: { item?: { storage_temp_c: number | null }; location?: Loc | { temp_celsius: number | null } }) {
  const { lang } = useApp();
  if (!item || !location || item.storage_temp_c === null || item.storage_temp_c === undefined) return null;
  const ok = location.temp_celsius === item.storage_temp_c;
  return (
    <div className={`notice ${ok ? "success" : "warning"}`}>
      <strong>{ok ? l(lang, "Temperature match", "Sıcaklık uyumlu") : l(lang, "Temperature differs", "Sıcaklık farklı")}</strong>
      <span>
        {l(
          lang,
          `Item requires ${temp(item.storage_temp_c)}. This location is set to ${temp(location.temp_celsius)}.`,
          `Ürün ${temp(item.storage_temp_c)} gerektiriyor. Bu konum ${temp(location.temp_celsius)} olarak ayarlı.`,
        )}
        {!ok &&
          l(
            lang,
            " This is a warning only: the database does not enforce temperature yet (Phase II).",
            " Bu yalnızca bir uyarı: veritabanı sıcaklığı henüz denetlemiyor (Faz II).",
          )}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ goods receipt
type LotL = { lot_id: number; item_id: number; lot_no: string; expiry_date: string; supplier_id: number | null; supplier: string | null };

export function Receive() {
  const { lang, refreshBadge, me } = useApp();
  const look = useApi<Lookups>("/lookups");
  const lots = useApi<LotL[]>("/lots");
  const [itemId, setItemId] = useState<number | null>(null);
  const [lotNo, setLotNo] = useState("");
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [expiry, setExpiry] = useState("");
  const [amount, setAmount] = useState("");
  const [locationId, setLocationId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<string>("");
  return (
    <Async state={look} lang={lang}>
      {(lk) => {
        const items = lk.items.filter((i) => i.is_active);
        const item = items.find((i) => i.item_id === itemId);
        const loc = lk.locations.find((x) => x.location_id === locationId);
        const existing = (lots.data || []).find((x) => x.item_id === itemId && x.lot_no === lotNo.trim());
        const submit = async (e: FormEvent) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          setDone("");
          try {
            await api("/receive", { itemId, lotNo, supplierId, expiry, qty: amount, locationId });
            setDone(
              l(
                lang,
                `${qty(Number(amount), item?.unit)} of ${item?.name} received into lot ${lotNo}. Inventory and history are updated.`,
                `${item?.name} için ${qty(Number(amount), item?.unit)} ${lotNo} lotuna kabul edildi. Envanter ve geçmiş güncellendi.`,
              ),
            );
            setLotNo("");
            setAmount("");
            lots.reload();
            refreshBadge();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        };
        return (
          <div className="two-column">
            <form className="card form-card" onSubmit={submit}>
              <h3>{l(lang, "Receipt details", "Mal kabul detayları")}</h3>
              <p>{l(lang, "All quantities use the selected item's unit.", "Tüm miktarlar seçili ürünün birimini kullanır.")}</p>
              <hr />
              <Field label={l(lang, "Item *", "Ürün *")}>
                <select required value={itemId ?? ""} onChange={(e) => setItemId(Number(e.target.value) || null)}>
                  <option value="">{l(lang, "Select an item", "Ürün seçin")}</option>
                  {items.map((i) => (
                    <option key={i.item_id} value={i.item_id}>
                      {i.catalog_no} · {i.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="form-grid">
                <Field label={l(lang, "Lot number *", "Lot numarası *")}>
                  <input value={lotNo} onChange={(e) => setLotNo(e.target.value)} required maxLength={40} />
                </Field>
                <Field label={l(lang, "Supplier (optional)", "Tedarikçi (isteğe bağlı)")}>
                  <select value={supplierId ?? ""} onChange={(e) => setSupplierId(Number(e.target.value) || null)}>
                    <option value="">{l(lang, "No supplier", "Tedarikçi yok")}</option>
                    {(lk.suppliers || []).map((s) => (
                      <option key={s.supplier_id} value={s.supplier_id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={l(lang, "Expiry date *", "Son kullanma tarihi *")}>
                  <input type="date" required min={today()} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
                </Field>
                <Field label={l(lang, "Quantity *", "Miktar *")}>
                  <div className="unit-input">
                    <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <span>{item?.unit ?? ""}</span>
                  </div>
                </Field>
              </div>
              <Field
                label={l(lang, "Storage location *", "Depolama konumu *")}
                hint={
                  item?.storage_temp_c !== null && item?.storage_temp_c !== undefined
                    ? l(lang, `Required: ${temp(item.storage_temp_c)} · Selected location: ${temp(loc?.temp_celsius)}`, `Gerekli: ${temp(item.storage_temp_c)} · Seçilen konum: ${temp(loc?.temp_celsius)}`)
                    : undefined
                }
              >
                <select required value={locationId ?? ""} onChange={(e) => setLocationId(Number(e.target.value) || null)}>
                  <option value="">{l(lang, "Select a location", "Konum seçin")}</option>
                  {lk.locations.map((x) => (
                    <option key={x.location_id} value={x.location_id}>
                      {x.path}
                    </option>
                  ))}
                </select>
              </Field>
              <ErrorNotice error={error} lang={lang} />
              {done && <div className="notice success">{done}</div>}
              <div className="form-actions">
                <Button secondary onClick={() => (setLotNo(""), setAmount(""), setError(null), setDone(""))}>
                  {l(lang, "Cancel", "İptal")}
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? l(lang, "Saving…", "Kaydediliyor…") : l(lang, "Receive stock", "Mal kabulü tamamla")}
                </Button>
              </div>
            </form>
            <aside className="card side-card">
              <h3>{l(lang, "Before you receive", "Kabulden önce")}</h3>
              <TempNotice item={item} location={loc} />
              <p className="eyebrow">{l(lang, "LOCATION PICKER", "KONUM SEÇİCİ")}</p>
              <LocationTree locations={lk.locations} value={locationId} onPick={setLocationId} />
              <hr />
              <h4>{l(lang, "Receiving an existing lot?", "Mevcut bir lot mu kabul ediliyor?")}</h4>
              {existing ? (
                <div className="notice warning">
                  <strong>{l(lang, `Lot ${existing.lot_no} already exists`, `${existing.lot_no} lotu zaten var`)}</strong>
                  <span>
                    {l(
                      lang,
                      `Use expiry ${fmtDate(existing.expiry_date, lang)} and supplier ${existing.supplier ?? "none"}, otherwise sp_receive_stock rejects the receipt.`,
                      `Son kullanma ${fmtDate(existing.expiry_date, lang)} ve tedarikçi ${existing.supplier ?? "yok"} olmalı; aksi halde sp_receive_stock kabulü reddeder.`,
                    )}
                  </span>
                </div>
              ) : (
                <p>
                  {l(
                    lang,
                    "Its expiry date and supplier must match the original lot. Otherwise the receipt will be rejected.",
                    "Son kullanma tarihi ve tedarikçi mevcut lotla eşleşmelidir. Aksi halde işlem reddedilir.",
                  )}
                </p>
              )}
              <hr />
              <h4>{l(lang, "Supplier access", "Tedarikçi erişimi")}</h4>
              <p>
                {isManager(me)
                  ? l(lang, "You can also see supplier item prices on the Suppliers page.", "Tedarikçi ürün fiyatlarını Tedarikçiler sayfasında görebilirsiniz.")
                  : l(lang, "All suppliers are available. Supplier item prices are not visible to Technicians.", "Tüm tedarikçiler kullanılabilir. Ürün fiyatları teknisyenlere gösterilmez.")}
              </p>
            </aside>
          </div>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ issue (FEFO)
type Preview = {
  item: { item_id: number; catalog_no: string; name: string; unit: string; min_stock: number };
  lines: { lot_id: number; location_id: number; quantity: number; lot_no: string; expiry_date: string; expired: boolean; location: string; take: number; remaining: number }[];
  available: number;
  excluded: number;
  shortage: number;
};
type IssueResult = {
  txns: { txn_id: number; quantity: number; lot_no: string; location: string; txn_time: string }[];
  remaining: number;
  minStock: number;
  unit: string;
  lowAlert: boolean;
};

function Steps({ step }: { step: 1 | 2 | 3 }) {
  const { lang } = useApp();
  return (
    <div className="steps">
      {[l(lang, "1  Request", "1  Talep"), l(lang, "2  FEFO preview", "2  FEFO önizleme"), l(lang, "3  Complete", "3  Tamamlandı")].map((s, i) => (
        <div className={step === i + 1 ? `active ${step === 3 ? "complete" : ""}` : ""} key={s}>
          {s}
        </div>
      ))}
    </div>
  );
}

export function Issue() {
  const { lang, go, refreshBadge, me } = useApp();
  const look = useApi<Lookups>("/lookups");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [itemId, setItemId] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<IssueResult | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(amount) || 0;
  useEffect(() => {
    if (!itemId) return setPreview(null);
    const t = setTimeout(() => {
      api<Preview>(`/issue/preview?itemId=${itemId}&qty=${n}`)
        .then(setPreview)
        .catch(setError);
    }, 200);
    return () => clearTimeout(t);
  }, [itemId, n]);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<IssueResult>("/issue", { itemId, qty: amount, reason });
      setResult(r);
      setStep(3);
      refreshBadge();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const unit = preview?.item.unit ?? "";
  const short = preview && n > 0 && preview.shortage > 0;
  return (
    <>
      <Steps step={step} />
      {step === 1 && (
        <Async state={look} lang={lang}>
          {(lk) => (
            <div className="two-column">
              <section className="card form-card">
                <h3>{l(lang, "What do you need?", "Neye ihtiyacınız var?")}</h3>
                <Field label={l(lang, "Item *", "Ürün *")}>
                  <select value={itemId ?? ""} onChange={(e) => setItemId(Number(e.target.value) || null)}>
                    <option value="">{l(lang, "Select an item", "Ürün seçin")}</option>
                    {lk.items
                      .filter((i) => i.is_active)
                      .map((i) => (
                        <option key={i.item_id} value={i.item_id}>
                          {i.catalog_no} · {i.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label={l(lang, "Quantity *", "Miktar *")} hint={l(lang, "Maximum 2 decimal places.", "En fazla 2 ondalık basamak.")}>
                  <div className="unit-input short">
                    <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <span>{unit}</span>
                  </div>
                </Field>
                <Field label={l(lang, "Reason (optional)", "Neden (isteğe bağlı)")}>
                  <textarea value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
                </Field>
                {short ? (
                  <div className="notice danger-note">
                    <strong>{l(lang, "Insufficient unexpired stock", "Yetersiz süresi dolmamış stok")}</strong>
                    <span>
                      {l(
                        lang,
                        `You requested ${qty(n, unit)}; only ${qty(preview!.available, unit)} is available. Reduce the quantity by ${qty(preview!.shortage, unit)}.`,
                        `${qty(n, unit)} istediniz; yalnızca ${qty(preview!.available, unit)} mevcut. Miktarı ${qty(preview!.shortage, unit)} azaltın.`,
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="notice warning">
                    <strong>{l(lang, "Earliest expiry, first out", "Son kullanma tarihi en yakın olan önce çıkar")}</strong>
                    <span>
                      {l(
                        lang,
                        "Only unexpired lots are used. You can review the allocation before confirming.",
                        "Yalnızca süresi dolmamış lotlar kullanılır. Onaydan önce dağılımı inceleyebilirsiniz.",
                      )}
                    </span>
                  </div>
                )}
                <ErrorNotice error={error} lang={lang} />
                <div className="form-actions">
                  <Button secondary onClick={() => (setAmount(""), setReason(""), setError(null))}>
                    {l(lang, "Cancel", "İptal")}
                  </Button>
                  <Button disabled={!preview || n <= 0 || Boolean(short)} onClick={() => setStep(2)}>
                    {short ? l(lang, "Review unavailable", "Önizleme yapılamaz") : `${l(lang, "Preview FEFO", "FEFO önizleme")} →`}
                  </Button>
                </div>
              </section>
              <aside className="card side-card inventory">
                <h3>{l(lang, "Available inventory", "Kullanılabilir envanter")}</h3>
                {preview ? (
                  <>
                    <strong className="big-number">{preview.available.toFixed(2)}</strong>
                    <p>
                      {l(
                        lang,
                        `${unit} across ${preview.lines.filter((x) => !x.expired).length} unexpired lot positions`,
                        `${unit} · ${preview.lines.filter((x) => !x.expired).length} süresi dolmamış lot konumunda`,
                      )}
                    </p>
                    <hr />
                    {preview.lines
                      .filter((x) => !x.expired)
                      .map((x) => (
                        <div className="lot-line" key={`${x.lot_id}-${x.location_id}`}>
                          <div>
                            <strong>{x.lot_no}</strong>
                            <span>
                              {fmtDate(x.expiry_date, lang)} · {x.location}
                            </span>
                          </div>
                          <b>{qty(x.quantity, unit)}</b>
                        </div>
                      ))}
                    {preview.excluded > 0 && (
                      <div className="notice warning">
                        <strong>{l(lang, `${qty(preview.excluded, unit)} excluded`, `${qty(preview.excluded, unit)} hariç tutuldu`)}</strong>
                        <span>
                          {preview.lines
                            .filter((x) => x.expired)
                            .map((x) => x.lot_no)
                            .join(", ")}
                          {l(lang, " expired. Expired stock is never allocated.", " süresi dolmuş. Süresi dolmuş stok ayrılmaz.")}
                        </span>
                      </div>
                    )}
                    {short && <h4 className="red-text">{l(lang, `Shortage: ${qty(preview.shortage, unit)}`, `Eksik: ${qty(preview.shortage, unit)}`)}</h4>}
                  </>
                ) : (
                  <p>{l(lang, "Select an item to see its lots.", "Lotlarını görmek için bir ürün seçin.")}</p>
                )}
              </aside>
            </div>
          )}
        </Async>
      )}
      {step === 2 && preview && (
        <>
          <div className="card issue-summary">
            <div>
              <small>{preview.item.catalog_no}</small>
              <h3>{preview.item.name}</h3>
            </div>
            <div>
              <small>{l(lang, "REQUESTED", "TALEP")}</small>
              <strong>{qty(n, unit)}</strong>
            </div>
            <div>
              <small>{l(lang, "AVAILABLE", "MEVCUT")}</small>
              <strong>{qty(preview.available, unit)}</strong>
            </div>
            <div>
              <small>{l(lang, "AFTER ISSUE", "ÇIKIŞ SONRASI")}</small>
              <strong className="green">{qty(preview.available - n, unit)}</strong>
            </div>
          </div>
          <section className="card allocation">
            <h3>{l(lang, "Lot allocation", "Lot dağılımı")}</h3>
            <p>{l(lang, "Sorted by expiry date · Earliest first (same order as sp_issue_stock)", "Son kullanma tarihine göre · En yakın önce (sp_issue_stock ile aynı sıra)")}</p>
            <table>
              <thead>
                <tr>
                  <th>{l(lang, "ORDER / LOT", "SIRA / LOT")}</th>
                  <th>{l(lang, "EXPIRY DATE", "SON KULLANMA")}</th>
                  <th>{l(lang, "LOCATION", "KONUM")}</th>
                  <th>{l(lang, "AVAILABLE", "MEVCUT")}</th>
                  <th>{l(lang, "ISSUE QTY", "ÇIKIŞ MİKTARI")}</th>
                  <th>{l(lang, "REMAINING", "KALAN")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((x, i) => (
                  <tr key={`${x.lot_id}-${x.location_id}`} className={x.expired ? "muted" : x.take > 0 ? "selected" : ""}>
                    <td>{x.expired ? `—　${x.lot_no}` : `${String(i + 1).padStart(2, "0")} · ${x.lot_no}`}</td>
                    <td>{fmtDate(x.expiry_date, lang)}</td>
                    <td>{x.location}</td>
                    <td>{qty(x.quantity, unit)}</td>
                    <td>{x.expired ? l(lang, "Not issued", "Çıkış yapılmadı") : qty(x.take, unit)}</td>
                    <td>{x.expired ? l(lang, "Expired", "Süresi dolmuş") : qty(x.remaining, unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <ErrorNotice error={error} lang={lang} />
          <div className="confirm-row">
            <div className="notice success">
              <strong>
                {l(
                  lang,
                  `Ready to issue ${qty(n, unit)} from ${preview.lines.filter((x) => x.take > 0).length} lot position(s)`,
                  `${preview.lines.filter((x) => x.take > 0).length} lot konumundan ${qty(n, unit)} çıkışa hazır`,
                )}
              </strong>
              <span>
                {l(lang, "Expired stock is excluded. The database checks the allocation again when you confirm.", "Süresi dolmuş stok hariçtir. Onayda veritabanı dağılımı yeniden kontrol eder.")}
              </span>
            </div>
            <div>
              <Button secondary onClick={() => setStep(1)}>
                {l(lang, "Back", "Geri")}
              </Button>
              <Button onClick={confirm} disabled={busy}>
                {busy ? l(lang, "Issuing…", "Çıkış yapılıyor…") : l(lang, "Confirm issue", "Çıkışı onayla")}
              </Button>
            </div>
          </div>
        </>
      )}
      {step === 3 && result && preview && (
        <section className="card complete-card">
          <div className="success-title">
            <i>✓</i>
            <div>
              <h2>{l(lang, `${qty(n, unit)} issued successfully`, `${qty(n, unit)} başarıyla çıkarıldı`)}</h2>
              <p>
                {l(
                  lang,
                  `${result.txns.length} transactions recorded · ${me.fullName} · ${fmtTime(result.txns[0]?.txn_time, lang)}`,
                  `${result.txns.length} işlem kaydedildi · ${me.fullName} · ${fmtTime(result.txns[0]?.txn_time, lang)}`,
                )}
              </p>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>{l(lang, "TRANSACTION", "İŞLEM")}</th>
                <th>LOT</th>
                <th>{l(lang, "FROM LOCATION", "KAYNAK KONUM")}</th>
                <th>{l(lang, "QUANTITY", "MİKTAR")}</th>
              </tr>
            </thead>
            <tbody>
              {result.txns.map((t) => (
                <tr key={t.txn_id}>
                  <td>TXN-{t.txn_id}</td>
                  <td>{t.lot_no}</td>
                  <td>{t.location}</td>
                  <td>
                    <strong>−{qty(t.quantity, unit)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className={`notice ${result.lowAlert ? "warning" : "success"}`}>
            <strong>{l(lang, `${qty(result.remaining, unit)} remaining`, `${qty(result.remaining, unit)} kaldı`)}</strong>
            <span>
              {result.lowAlert
                ? l(lang, `Unexpired stock is below the minimum of ${qty(result.minStock, unit)}. A LOW_STOCK alert is open.`, `Süresi dolmamış stok ${qty(result.minStock, unit)} minimumun altında. LOW_STOCK uyarısı açık.`)
                : l(lang, `Unexpired stock is at or above the minimum of ${qty(result.minStock, unit)}.`, `Süresi dolmamış stok ${qty(result.minStock, unit)} minimumda veya üzerinde.`)}
            </span>
          </div>
          <div className="complete-actions">
            <Button
              onClick={() => {
                setAmount("");
                setReason("");
                setResult(null);
                setStep(1);
              }}
            >
              {l(lang, "Issue another item", "Başka ürün çıkar")}
            </Button>
            <Button secondary onClick={() => go("history")}>
              {l(lang, "View transactions", "İşlemleri gör")}
            </Button>
            {reason && <span>{l(lang, `Reference: ${reason}`, `Referans: ${reason}`)}</span>}
          </div>
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------------ transfer
const posKey = (p: Position) => `${p.lot_id}:${p.location_id}`;

export function Transfer() {
  const { lang, refreshBadge } = useApp();
  const pos = useApi<Position[]>("/positions");
  const look = useApi<Lookups>("/lookups");
  const [key, setKey] = useState("");
  const [to, setTo] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const positions = pos.data || [];
  const p = positions.find((x) => posKey(x) === key);
  const target = look.data?.locations.find((x) => x.location_id === to);
  const targetNow = positions.find((x) => p && x.lot_id === p.lot_id && x.location_id === to)?.quantity ?? 0;
  const n = Number(amount) || 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!p) return;
    setBusy(true);
    setError(null);
    setDone("");
    try {
      await api("/transfer", { lotId: p.lot_id, from: p.location_id, to, qty: amount, reason });
      setDone(l(lang, "Transfer recorded successfully.", "Transfer başarıyla kaydedildi."));
      setAmount("");
      pos.reload();
      refreshBadge();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Async state={pos} lang={lang}>
      {() => (
        <div className="two-column">
          <form className="card form-card" onSubmit={submit}>
            <h3>{l(lang, "Transfer details", "Transfer detayları")}</h3>
            <Field label={l(lang, "Lot and source location *", "Lot ve kaynak konum *")}>
              <select required value={key} onChange={(e) => setKey(e.target.value)}>
                <option value="">{l(lang, "Select a lot", "Lot seçin")}</option>
                {positions.map((x) => (
                  <option key={posKey(x)} value={posKey(x)}>
                    {x.lot_no} · {x.item_name} · {x.location} · {qty(x.quantity, x.unit)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={l(lang, "To location *", "Hedef konum *")}>
              <select required value={to ?? ""} onChange={(e) => setTo(Number(e.target.value) || null)}>
                <option value="">{l(lang, "Select a location", "Konum seçin")}</option>
                {(look.data?.locations || [])
                  .filter((x) => x.location_id !== p?.location_id)
                  .map((x) => (
                    <option key={x.location_id} value={x.location_id}>
                      {x.path}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label={l(lang, "Quantity *", "Miktar *")}>
              <div className="unit-input short">
                <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                <span>{p?.unit ?? ""}</span>
              </div>
            </Field>
            <Field label={l(lang, "Reason (optional)", "Neden (isteğe bağlı)")}>
              <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <ErrorNotice error={error} lang={lang} />
            {done && <div className="notice success">{done}</div>}
            <div className="form-actions">
              <Button secondary onClick={() => (setKey(""), setTo(null), setAmount(""), setError(null))}>
                {l(lang, "Cancel", "İptal")}
              </Button>
              <Button type="submit" disabled={busy}>
                {l(lang, "Transfer stock", "Stoğu transfer et")}
              </Button>
            </div>
          </form>
          <aside className="card side-card transfer-preview">
            <h3>{l(lang, "Movement preview", "Hareket önizleme")}</h3>
            {p ? (
              <>
                <small>{l(lang, "FROM", "KAYNAK")}</small>
                <h4>{p.location}</h4>
                <p>
                  {qty(p.quantity, p.unit)} → {qty(p.quantity - n, p.unit)}
                </p>
                <b className="down-arrow">↓</b>
                <small>{l(lang, "TO", "HEDEF")}</small>
                <h4>{target?.path ?? "—"}</h4>
                <p>
                  {qty(targetNow, p.unit)} → {qty(targetNow + n, p.unit)}
                </p>
                <TempNotice item={p} location={target} />
              </>
            ) : (
              <p>{l(lang, "Select a lot to preview the movement.", "Hareketi görmek için bir lot seçin.")}</p>
            )}
            <p>
              {l(
                lang,
                "A transfer preserves the lot number and expiry date. Source and destination must differ.",
                "Transfer lot numarası ve son kullanma tarihini korur. Kaynak ve hedef farklı olmalıdır.",
              )}
            </p>
          </aside>
        </div>
      )}
    </Async>
  );
}

// ------------------------------------------------------------------ dispose
export function Dispose() {
  const { lang, refreshBadge } = useApp();
  const pos = useApi<Position[]>("/positions");
  const [key, setKey] = useState("");
  const [amount, setAmount] = useState("");
  const [all, setAll] = useState(true);
  const [reason, setReason] = useState("Expired");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState("");
  const positions = useMemo(() => [...(pos.data || [])].sort((a, b) => Number(b.expired) - Number(a.expired)), [pos.data]);
  const p = positions.find((x) => posKey(x) === key);
  const amountUsed = all && p ? p.quantity : Number(amount) || 0;
  const fullReason = note.trim() ? `${reason}: ${note.trim()}` : reason;
  const submit = async () => {
    if (!p) return;
    setConfirming(false);
    setError(null);
    setDone("");
    try {
      await api("/dispose", { lotId: p.lot_id, locationId: p.location_id, qty: amountUsed, reason: fullReason });
      setDone(l(lang, "Disposal recorded. This stock is no longer available.", "İmha kaydedildi. Bu stok artık kullanılamaz."));
      setKey("");
      pos.reload();
      refreshBadge();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Async state={pos} lang={lang}>
      {() => (
        <div className="two-column">
          <form
            className="card form-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (p) setConfirming(true);
            }}
          >
            <h3>{l(lang, "Disposal details", "İmha detayları")}</h3>
            <Field label={l(lang, "Lot and location *", "Lot ve konum *")}>
              <select required value={key} onChange={(e) => setKey(e.target.value)}>
                <option value="">{l(lang, "Select a lot", "Lot seçin")}</option>
                {positions.map((x) => (
                  <option key={posKey(x)} value={posKey(x)}>
                    {x.expired ? "⚠ " : ""}
                    {x.lot_no} · {x.item_name} · {x.location} · {qty(x.quantity, x.unit)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-grid aligned">
              <Field label={l(lang, "Quantity *", "Miktar *")}>
                <div className="unit-input">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required={!all}
                    disabled={all}
                    value={all && p ? p.quantity.toFixed(2) : amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <span>{p?.unit ?? ""}</span>
                </div>
              </Field>
              <label className="check orange">
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{" "}
                {l(lang, "Dispose all stock at this location", "Bu konumdaki tüm stoğu imha et")}
              </label>
            </div>
            <Field label={l(lang, "Reason *", "Neden *")} hint={l(lang, "A reason is required for every disposal.", "Her imha için bir neden gereklidir.")}>
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="Expired">{l(lang, "Expired", "Süresi dolmuş")}</option>
                <option value="Damaged">{l(lang, "Damaged", "Hasarlı")}</option>
                <option value="Contaminated">{l(lang, "Contaminated", "Kontamine")}</option>
                <option value="Other">{l(lang, "Other", "Diğer")}</option>
              </select>
            </Field>
            <Field label={l(lang, "Note (optional)", "Not (isteğe bağlı)")}>
              <input value={note} maxLength={150} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <ErrorNotice error={error} lang={lang} />
            {done && <div className="notice danger-note">{done}</div>}
            <div className="form-actions">
              <Button secondary onClick={() => (setKey(""), setError(null))}>
                {l(lang, "Cancel", "İptal")}
              </Button>
              <Button danger type="submit">
                {l(lang, "Review disposal", "İmhayı incele")}
              </Button>
            </div>
          </form>
          <aside className="card side-card">
            {p?.expired && (
              <div className="notice danger-note">
                <strong>{l(lang, "Expired lot", "Süresi dolmuş lot")}</strong>
                <span>
                  {l(
                    lang,
                    `${p.lot_no} expired on ${fmtDate(p.expiry_date, lang)}. This lot cannot be issued.`,
                    `${p.lot_no} lotunun süresi ${fmtDate(p.expiry_date, lang)} tarihinde doldu. Bu lottan çıkış yapılamaz.`,
                  )}
                </span>
              </div>
            )}
            <h3>{l(lang, "Safe disposal checklist", "Güvenli imha kontrol listesi")}</h3>
            <ol>
              <li>
                <b>01</b>
                {l(lang, "Confirm the physical lot number", "Fiziksel lot numarasını doğrulayın")}
              </li>
              <li>
                <b>02</b>
                {l(lang, "Follow your laboratory waste SOP", "Laboratuvar atık prosedürünü izleyin")}
              </li>
              <li>
                <b>03</b>
                {l(lang, "Record the correct disposal reason", "Doğru imha nedenini kaydedin")}
              </li>
            </ol>
            <hr />
            <h4 className="red-text">{l(lang, "This action cannot be undone.", "Bu işlem geri alınamaz.")}</h4>
            <p>{l(lang, "The disposal is permanently recorded in transaction history.", "İmha, işlem geçmişine kalıcı olarak kaydedilir.")}</p>
          </aside>
          {confirming && p && (
            <div className="dialog-backdrop">
              <div className="confirm-dialog" role="dialog" aria-modal="true">
                <span className="dialog-mark">!</span>
                <h2>{l(lang, "Dispose this stock?", "Bu stok imha edilsin mi?")}</h2>
                <p>
                  {l(
                    lang,
                    `${qty(amountUsed, p.unit)} of ${p.item_name} (lot ${p.lot_no}) at ${p.location} will be recorded as DISPOSAL. Reason: ${fullReason}.`,
                    `${p.item_name} (${p.lot_no}) için ${p.location} konumundaki ${qty(amountUsed, p.unit)} İMHA olarak kaydedilecek. Neden: ${fullReason}.`,
                  )}
                </p>
                <div>
                  <Button secondary onClick={() => setConfirming(false)}>
                    {l(lang, "Cancel", "İptal")}
                  </Button>
                  <Button danger onClick={submit}>
                    {l(lang, "Dispose", "İmha et")}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Async>
  );
}

// ------------------------------------------------------------------ history
export function History() {
  const { lang } = useApp();
  const state = useApi<Movement[]>("/history");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [user, setUser] = useState("");
  const [loc, setLoc] = useState("");
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const users = [...new Set(rows.map((r) => r.user))].sort();
        const locs = [...new Set(rows.flatMap((r) => [r.from, r.to].filter(Boolean) as string[]))].sort();
        const filtered = rows.filter(
          (r) =>
            (!type || r.txn_type === type) &&
            (!user || r.user === user) &&
            (!loc || r.from === loc || r.to === loc) &&
            `${r.item_name} ${r.lot_no} ${r.catalog_no}`.toLowerCase().includes(search.toLowerCase()),
        );
        return (
          <>
            <div className="filters history-filters">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Item / lot", "Ürün / lot")} />
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">{l(lang, "All types", "Tüm türler")}</option>
                {["RECEIPT", "ISSUE", "TRANSFER", "DISPOSAL"].map((t) => (
                  <option key={t} value={t}>
                    {lang === "tr" ? TYPE_TR[t] : t}
                  </option>
                ))}
              </select>
              <select value={loc} onChange={(e) => setLoc(e.target.value)}>
                <option value="">{l(lang, "All locations", "Tüm konumlar")}</option>
                {locs.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select value={user} onChange={(e) => setUser(e.target.value)}>
                <option value="">{l(lang, "All users", "Tüm kullanıcılar")}</option>
                {users.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <Button
                secondary
                onClick={() =>
                  downloadCsv(
                    "reagentry-history.csv",
                    ["Txn", "Time", "Type", "Item", "Lot", "From", "To", "Quantity", "Unit", "User", "Reason"],
                    filtered.map((r) => [r.txn_id, r.txn_time, r.txn_type, r.item_name, r.lot_no, r.from, r.to, r.quantity, r.unit, r.user, r.reason]),
                  )
                }
              >
                {l(lang, "Export CSV ↓", "CSV indir ↓")}
              </Button>
            </div>
            <MovementTable rows={filtered} />
            <p className="read-only">
              {l(lang, "Read-only history · Transactions cannot be edited or deleted.", "Salt okunur geçmiş · İşlemler düzenlenemez veya silinemez.")}
            </p>
          </>
        );
      }}
    </Async>
  );
}

