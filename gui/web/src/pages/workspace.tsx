// Workspace screens: alerts, purchase orders, equipment and maintenance, reports.
import { type FormEvent, useState } from "react";
import {
  Async,
  Button,
  Empty,
  ErrorNotice,
  Field,
  Tabs,
  api,
  downloadCsv,
  fmtDate,
  fmtTime,
  isManager,
  l,
  qty,
  today,
  useApi,
  useApp,
} from "../lib";
import type { Lookups } from "./ops";

// ------------------------------------------------------------------ alerts
type Alert = {
  alert_id: number;
  alert_type: "LOW_STOCK" | "EXPIRY_SOON" | "EXPIRED";
  status: string;
  message: string;
  created_at: string;
  resolved_at: string | null;
  item_name: string;
  unit: string;
  min_stock: number | null;
  lot_no: string | null;
  expiry_date: string | null;
  days_left: number | null;
  on_hand: number | null;
};
type Status = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";

export function Alerts() {
  const { lang, me, refreshBadge } = useApp();
  const [status, setStatus] = useState<Status>("OPEN");
  const state = useApi<{ rows: Alert[]; counts: { status: string; n: number }[] }>(`/alerts?status=${status}`);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [toast, setToast] = useState("");
  const [error, setError] = useState<unknown>(null);
  const manager = isManager(me);
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    setError(null);
    try {
      await fn();
      setToast(msg);
      state.reload();
      refreshBadge();
      setTimeout(() => setToast(""), 3500);
    } catch (e) {
      setError(e);
    }
  };
  const count = (s: string) => state.data?.counts.find((c) => c.status === s)?.n ?? 0;
  const detail = (a: Alert) => {
    if (a.alert_type === "LOW_STOCK")
      return l(
        lang,
        `${qty(a.on_hand ?? 0, a.unit)} available · Minimum: ${qty(a.min_stock, a.unit)}`,
        `${qty(a.on_hand ?? 0, a.unit)} mevcut · Minimum: ${qty(a.min_stock, a.unit)}`,
      );
    if (a.alert_type === "EXPIRED")
      return l(lang, `Lot expired on ${fmtDate(a.expiry_date, lang)}`, `Lotun süresi ${fmtDate(a.expiry_date, lang)} tarihinde doldu`);
    return l(
      lang,
      `Lot expires on ${fmtDate(a.expiry_date, lang)} · ${a.days_left} days remaining`,
      `Lotun süresi ${fmtDate(a.expiry_date, lang)} tarihinde doluyor · ${a.days_left} gün kaldı`,
    );
  };
  return (
    <>
      <div className="alerts-head">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            ["OPEN", `${l(lang, "OPEN", "AÇIK")}  ${count("OPEN")}`],
            ["ACKNOWLEDGED", `${l(lang, "ACKNOWLEDGED", "ONAYLANDI")}  ${count("ACKNOWLEDGED")}`],
            ["RESOLVED", `${l(lang, "RESOLVED", "ÇÖZÜLDÜ")}  ${count("RESOLVED")}`],
          ]}
        />
        {manager && (
          <Button secondary onClick={() => act(() => api("/alerts/refresh", {}), l(lang, "Alerts refreshed.", "Uyarılar yenilendi."))}>
            {l(lang, "Refresh alerts now", "Uyarıları şimdi yenile")}
          </Button>
        )}
      </div>
      <div className="filters">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Search item or lot...", "Ürün veya lot ara...")} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{l(lang, "All alert types", "Tüm uyarı türleri")}</option>
          <option value="LOW_STOCK">LOW_STOCK</option>
          <option value="EXPIRY_SOON">EXPIRY_SOON</option>
          <option value="EXPIRED">EXPIRED</option>
        </select>
      </div>
      <ErrorNotice error={error} lang={lang} />
      <Async state={state} lang={lang}>
        {({ rows }) => {
          const filtered = rows.filter(
            (a) => (!type || a.alert_type === type) && `${a.item_name} ${a.lot_no ?? ""}`.toLowerCase().includes(search.toLowerCase()),
          );
          return (
            <section className="card alert-list">
              {filtered.map((a) => (
                <div className="alert-row" key={a.alert_id}>
                  <span className={`status ${a.alert_type === "EXPIRY_SOON" ? "warning" : "danger"}`}>{a.alert_type}</span>
                  <div>
                    <strong>
                      {a.item_name}
                      {a.lot_no ? ` · ${a.lot_no}` : ""}
                    </strong>
                    <span>{detail(a)}</span>
                    <small>
                      {fmtTime(a.created_at, lang)}
                      {a.resolved_at ? ` · ${l(lang, "resolved", "çözüldü")} ${fmtTime(a.resolved_at, lang)}` : ""}
                    </small>
                  </div>
                  {manager && status !== "RESOLVED" && (
                    <div className="alert-actions">
                      {status === "OPEN" && (
                        <Button
                          secondary
                          onClick={() =>
                            act(() => api(`/alerts/${a.alert_id}/status`, { status: "ACKNOWLEDGED" }), l(lang, "Alert acknowledged.", "Uyarı onaylandı."))
                          }
                        >
                          {l(lang, "Acknowledge", "Onayla")}
                        </Button>
                      )}
                      <Button
                        secondary
                        onClick={() => act(() => api(`/alerts/${a.alert_id}/status`, { status: "RESOLVED" }), l(lang, "Alert resolved.", "Uyarı çözüldü."))}
                      >
                        {l(lang, "Resolve", "Çöz")}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {!filtered.length && (
                <Empty>
                  {status === "OPEN"
                    ? l(lang, "No open alerts. Your inventory is on track.", "Açık uyarı yok. Envanteriniz yolunda.")
                    : l(lang, "Nothing here.", "Burada kayıt yok.")}
                </Empty>
              )}
              <div className="table-footer">
                {l(lang, `${filtered.length} alerts`, `${filtered.length} uyarı`)}
                {!manager && <span>{l(lang, "Read only · Managers acknowledge and resolve alerts", "Salt okunur · Uyarıları yöneticiler onaylar ve çözer")}</span>}
              </div>
            </section>
          );
        }}
      </Async>
      {toast && (
        <div className="toast notice success">
          <strong>✓ {toast}</strong>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ purchase orders
type Order = {
  po_id: number;
  supplier: string;
  supplier_id: number;
  status: string;
  order_date: string;
  expected_date: string | null;
  created_by: number;
  created_name: string;
  approved_name: string | null;
  total: number;
  lines: { line_no: number; item_name: string; unit: string; quantity: number; unit_price: number }[];
};
const PO_TR: Record<string, string> = { DRAFT: "Taslak", SUBMITTED: "Gönderildi", APPROVED: "Onaylı", RECEIVED: "Teslim alındı", CANCELLED: "İptal" };

export function Orders() {
  const { lang, me } = useApp();
  const state = useApi<Order[]>("/orders");
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<unknown>(null);
  const manager = isManager(me);
  const change = async (id: number, status: string) => {
    setError(null);
    try {
      await api(`/orders/${id}/status`, { status });
      state.reload();
    } catch (e) {
      setError(e);
    }
  };
  if (creating) return <NewOrder close={() => (setCreating(false), state.reload())} />;
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const list = rows.filter((o) => (!filter || o.status === filter) && `PO-${o.po_id} ${o.supplier}`.toLowerCase().includes(search.toLowerCase()));
        const sel = rows.find((o) => o.po_id === (selected ?? list[0]?.po_id));
        const mine = sel && sel.created_by === me.id;
        return (
          <>
            <div className="filters">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Search order or supplier...", "Sipariş veya tedarikçi ara...")} />
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">{l(lang, "All statuses", "Tüm durumlar")}</option>
                {Object.keys(PO_TR).map((s) => (
                  <option key={s} value={s}>
                    {lang === "tr" ? PO_TR[s] : s}
                  </option>
                ))}
              </select>
              <Button onClick={() => setCreating(true)}>+ {l(lang, "New order", "Yeni sipariş")}</Button>
            </div>
            <div className="split-layout">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{l(lang, "ORDER / SUPPLIER", "SİPARİŞ / TEDARİKÇİ")}</th>
                      <th>{l(lang, "STATUS", "DURUM")}</th>
                      <th>{l(lang, "EXPECTED", "BEKLENEN")}</th>
                      <th>{l(lang, "CREATED BY", "OLUŞTURAN")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((o) => (
                      <tr key={o.po_id} className={`clickable ${sel?.po_id === o.po_id ? "selected-row" : ""}`} onClick={() => setSelected(o.po_id)}>
                        <td>
                          PO-{o.po_id} · {o.supplier}
                        </td>
                        <td>
                          <span className={`record-status ${o.status === "CANCELLED" ? "attention" : ""}`}>{lang === "tr" ? PO_TR[o.status] : o.status}</span>
                        </td>
                        <td>{fmtDate(o.expected_date, lang)}</td>
                        <td>{o.created_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!list.length && <Empty>{l(lang, "No purchase orders yet.", "Henüz satın alma siparişi yok.")}</Empty>}
                <div className="table-footer">{l(lang, `${list.length} results`, `${list.length} sonuç`)}</div>
              </div>
              {sel && (
                <aside className="card side-card order-detail">
                  <h2>PO-{sel.po_id}</h2>
                  <span className="record-status">{lang === "tr" ? PO_TR[sel.status] : sel.status}</span>
                  <h3>{sel.supplier}</h3>
                  <p>
                    {l(lang, `Created by ${sel.created_name}`, `Oluşturan: ${sel.created_name}`)}
                    <br />
                    {fmtDate(sel.order_date, lang)} · {l(lang, "Expected", "Beklenen")} {fmtDate(sel.expected_date, lang)}
                    {sel.approved_name && (
                      <>
                        <br />
                        {l(lang, `Approved by ${sel.approved_name}`, `Onaylayan: ${sel.approved_name}`)}
                      </>
                    )}
                  </p>
                  <hr />
                  <p className="eyebrow">{l(lang, "ORDER LINES", "SİPARİŞ SATIRLARI")}</p>
                  {sel.lines.map((x) => (
                    <div className="lot-line" key={x.line_no}>
                      <div>
                        <strong>{x.item_name}</strong>
                        <span>
                          {qty(x.quantity, x.unit)} × {Number(x.unit_price).toFixed(2)}
                        </span>
                      </div>
                      <b>{(x.quantity * x.unit_price).toFixed(2)}</b>
                    </div>
                  ))}
                  {!sel.lines.length && <p>{l(lang, "No lines.", "Satır yok.")}</p>}
                  <div className="order-total">
                    <span>{l(lang, "Total", "Toplam")}</span>
                    <strong>{sel.total.toFixed(2)}</strong>
                  </div>
                  <ErrorNotice error={error} lang={lang} />
                  {manager ? (
                    <div className="stack">
                      {sel.status === "DRAFT" && <Button onClick={() => change(sel.po_id, "SUBMITTED")}>{l(lang, "Submit order", "Siparişi gönder")}</Button>}
                      {sel.status === "SUBMITTED" && (
                        <>
                          <div className={`notice ${mine ? "warning" : "success"}`}>
                            <strong>{mine ? l(lang, "You created this order.", "Bu siparişi siz oluşturdunuz.") : l(lang, "You can approve this order.", "Bu siparişi onaylayabilirsiniz.")}</strong>
                            <span>{l(lang, "Approver must differ from the creator.", "Onaylayan, oluşturandan farklı olmalı.")}</span>
                          </div>
                          <Button disabled={mine} onClick={() => change(sel.po_id, "APPROVED")}>
                            {l(lang, "Approve order", "Siparişi onayla")}
                          </Button>
                        </>
                      )}
                      {sel.status === "APPROVED" && (
                        <>
                          <div className="notice warning">
                            <span>{l(lang, "This only closes the order. Record the delivered lots with Goods receipt.", "Bu yalnızca siparişi kapatır. Gelen lotları Mal kabul ekranından girin.")}</span>
                          </div>
                          <Button onClick={() => change(sel.po_id, "RECEIVED")}>{l(lang, "Mark as received", "Teslim alındı olarak işaretle")}</Button>
                        </>
                      )}
                      {["DRAFT", "SUBMITTED", "APPROVED"].includes(sel.status) && (
                        <Button secondary onClick={() => change(sel.po_id, "CANCELLED")}>
                          {l(lang, "Cancel order", "Siparişi iptal et")}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p className="read-only">
                      {l(lang, "Technicians create drafts only. A manager submits, approves or cancels.", "Teknisyenler yalnızca taslak oluşturur. Gönderme, onay ve iptal yöneticidedir.")}
                    </p>
                  )}
                </aside>
              )}
            </div>
          </>
        );
      }}
    </Async>
  );
}

function NewOrder({ close }: { close: () => void }) {
  const { lang, me } = useApp();
  const look = useApi<Lookups>("/lookups");
  const [supplierId, setSupplierId] = useState("");
  const [expected, setExpected] = useState("");
  const [lines, setLines] = useState([{ itemId: "", qty: "", unitPrice: "" }]);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api("/orders", { supplierId, expectedDate: expected, lines: lines.filter((x) => x.itemId) });
      close();
    } catch (err) {
      setError(err);
    }
  };
  const total = lines.reduce((a, x) => a + (Number(x.qty) || 0) * (Number(x.unitPrice) || 0), 0);
  return (
    <Async state={look} lang={lang}>
      {(lk) => (
        <form className="card form-card wide" onSubmit={submit}>
          <h3>{l(lang, "New purchase order (DRAFT)", "Yeni satın alma siparişi (TASLAK)")}</h3>
          <div className="form-grid">
            <Field label={l(lang, "Supplier *", "Tedarikçi *")}>
              <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{l(lang, "Select", "Seçin")}</option>
                {(lk.suppliers || []).map((s) => (
                  <option key={s.supplier_id} value={s.supplier_id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={l(lang, "Expected date", "Beklenen tarih")}>
              <input type="date" min={today()} value={expected} onChange={(e) => setExpected(e.target.value)} />
            </Field>
          </div>
          <p className="eyebrow">{l(lang, "ORDER LINES", "SİPARİŞ SATIRLARI")}</p>
          {lines.map((x, i) => (
            <div className="form-grid three line-row" key={i}>
              <Field label={l(lang, "Item", "Ürün")}>
                <select value={x.itemId} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, itemId: e.target.value } : y)))}>
                  <option value="">{l(lang, "Select", "Seçin")}</option>
                  {lk.items
                    .filter((it) => it.is_active)
                    .map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.catalog_no} · {it.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label={l(lang, "Quantity", "Miktar")}>
                <input type="number" step="0.01" min="0.01" required={!!x.itemId} value={x.qty} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
              </Field>
              <Field label={l(lang, "Unit price", "Birim fiyat")}>
                <input type="number" step="0.01" min="0" required={!!x.itemId} value={x.unitPrice} onChange={(e) => setLines(lines.map((y, j) => (j === i ? { ...y, unitPrice: e.target.value } : y)))} />
              </Field>
            </div>
          ))}
          <Button secondary onClick={() => setLines([...lines, { itemId: "", qty: "", unitPrice: "" }])}>
            + {l(lang, "Add line", "Satır ekle")}
          </Button>
          {!isManager(me) && (
            <div className="notice warning">
              <span>{l(lang, "Technicians cannot read supplier prices (item_supplier), so enter the unit price yourself.", "Teknisyenler tedarikçi fiyatlarını (item_supplier) okuyamaz; birim fiyatı kendiniz girin.")}</span>
            </div>
          )}
          <div className="order-total">
            <span>{l(lang, "Total", "Toplam")}</span>
            <strong>{total.toFixed(2)}</strong>
          </div>
          <ErrorNotice error={error} lang={lang} />
          <div className="form-actions">
            <Button secondary onClick={close}>
              {l(lang, "Cancel", "İptal")}
            </Button>
            <Button type="submit">{l(lang, "Save draft", "Taslağı kaydet")}</Button>
          </div>
        </form>
      )}
    </Async>
  );
}

// ------------------------------------------------------------------ equipment
type Equipment = {
  equipment_id: number;
  name: string;
  serial_no: string;
  status: string;
  location: string | null;
  purchase_date: string | null;
  maintenance: { maint_id: number; maint_type: string; due_date: string; done_date: string | null; performed_name: string | null; notes: string | null }[];
};

export function EquipmentPage() {
  const { lang, me } = useApp();
  const state = useApi<Equipment[]>("/equipment");
  const look = useApi<Lookups>("/lookups");
  const [selected, setSelected] = useState<number | null>(null);
  const [m, setM] = useState({ type: "MAINTENANCE", dueDate: "", doneDate: "", notes: "" });
  const [eq, setEq] = useState({ name: "", serial: "", locationId: "", purchaseDate: "" });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const viewer = me.roleId === 4;
  const save = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      state.reload();
      setAdding(false);
      setM({ type: "MAINTENANCE", dueDate: "", doneDate: "", notes: "" });
    } catch (e) {
      setError(e);
    }
  };
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const sel = rows.find((e) => e.equipment_id === (selected ?? rows[0]?.equipment_id));
        const next = (e: Equipment) => e.maintenance.filter((x) => !x.done_date).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
        return (
          <>
            {isManager(me) && (
              <div className="page-actions">
                <Button onClick={() => setAdding(!adding)}>+ {l(lang, "New equipment", "Yeni ekipman")}</Button>
              </div>
            )}
            {adding && (
              <form
                className="card quick-add five"
                onSubmit={(e) => {
                  e.preventDefault();
                  save(() => api("/equipment", eq));
                }}
              >
                <Field label={l(lang, "Name *", "Ad *")}>
                  <input required value={eq.name} onChange={(e) => setEq({ ...eq, name: e.target.value })} />
                </Field>
                <Field label={l(lang, "Serial no. *", "Seri no. *")}>
                  <input required value={eq.serial} onChange={(e) => setEq({ ...eq, serial: e.target.value })} />
                </Field>
                <Field label={l(lang, "Location", "Konum")}>
                  <select value={eq.locationId} onChange={(e) => setEq({ ...eq, locationId: e.target.value })}>
                    <option value="">—</option>
                    {(look.data?.locations || []).map((x) => (
                      <option key={x.location_id} value={x.location_id}>
                        {x.path}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={l(lang, "Purchase date", "Satın alma tarihi")}>
                  <input type="date" value={eq.purchaseDate} onChange={(e) => setEq({ ...eq, purchaseDate: e.target.value })} />
                </Field>
                <Button type="submit">{l(lang, "Save", "Kaydet")}</Button>
              </form>
            )}
            <ErrorNotice error={error} lang={lang} />
            <div className="split-layout">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{l(lang, "EQUIPMENT", "EKİPMAN")}</th>
                      <th>{l(lang, "SERIAL NO.", "SERİ NO.")}</th>
                      <th>{l(lang, "LOCATION", "KONUM")}</th>
                      <th>{l(lang, "NEXT SERVICE", "SONRAKİ BAKIM")}</th>
                      <th>{l(lang, "STATUS", "DURUM")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => (
                      <tr key={e.equipment_id} className={`clickable ${sel?.equipment_id === e.equipment_id ? "selected-row" : ""}`} onClick={() => setSelected(e.equipment_id)}>
                        <td>{e.name}</td>
                        <td>{e.serial_no}</td>
                        <td>{e.location ?? "—"}</td>
                        <td>{next(e) ? `${next(e).maint_type} · ${fmtDate(next(e).due_date, lang)}` : "—"}</td>
                        <td>
                          <span className={`record-status ${e.status !== "ACTIVE" ? "attention" : ""}`}>{e.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && <Empty>{l(lang, "No equipment registered yet.", "Henüz ekipman kaydı yok.")}</Empty>}
              </div>
              {sel && (
                <aside className="card side-card">
                  <h3>{sel.name}</h3>
                  <p>
                    {sel.serial_no} · {sel.location ?? "—"}
                  </p>
                  <hr />
                  <p className="eyebrow">{l(lang, "MAINTENANCE", "BAKIM")}</p>
                  {sel.maintenance.map((x) => (
                    <div className="lot-line" key={x.maint_id}>
                      <div>
                        <strong>
                          {x.maint_type} · {l(lang, "due", "son")} {fmtDate(x.due_date, lang)}
                        </strong>
                        <span>
                          {x.done_date ? l(lang, `Done ${fmtDate(x.done_date, lang)} by ${x.performed_name}`, `${fmtDate(x.done_date, lang)} tarihinde ${x.performed_name} yaptı`) : l(lang, "Open", "Açık")}
                          {x.notes ? ` · ${x.notes}` : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                  {!sel.maintenance.length && <p>{l(lang, "No maintenance records.", "Bakım kaydı yok.")}</p>}
                  {!viewer && (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        save(() => api(`/equipment/${sel.equipment_id}/maintenance`, m));
                      }}
                    >
                      <Field label={l(lang, "Type", "Tür")}>
                        <select value={m.type} onChange={(e) => setM({ ...m, type: e.target.value })}>
                          <option>MAINTENANCE</option>
                          <option>CALIBRATION</option>
                          <option>REPAIR</option>
                        </select>
                      </Field>
                      <Field label={l(lang, "Due date *", "Son tarih *")}>
                        <input type="date" required value={m.dueDate} onChange={(e) => setM({ ...m, dueDate: e.target.value })} />
                      </Field>
                      <Field label={l(lang, "Done date", "Yapıldığı tarih")}>
                        <input type="date" value={m.doneDate} onChange={(e) => setM({ ...m, doneDate: e.target.value })} />
                      </Field>
                      <Field label={l(lang, "Notes", "Notlar")}>
                        <input maxLength={200} value={m.notes} onChange={(e) => setM({ ...m, notes: e.target.value })} />
                      </Field>
                      <Button type="submit">{l(lang, "Add maintenance record", "Bakım kaydı ekle")}</Button>
                    </form>
                  )}
                </aside>
              )}
            </div>
          </>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ reports
type ReportKey = "low-stock" | "expiring" | "expired" | "by-category" | "reconciliation";

export function Reports() {
  const { lang, me } = useApp();
  const tabs: [ReportKey, string][] = [
    ["low-stock", l(lang, "Low stock", "Düşük stok")],
    ["expiring", l(lang, "Expiring lots", "Yaklaşan lotlar")],
    ["expired", l(lang, "Expired lots with stock", "Stoklu süresi dolmuş lotlar")],
  ];
  if (me.roleId !== 4) tabs.push(["by-category", l(lang, "Stock by category", "Kategoriye göre stok")]);
  if (isManager(me)) tabs.push(["reconciliation", l(lang, "Reconciliation check", "Mutabakat kontrolü")]);
  const [tab, setTab] = useState<ReportKey>("low-stock");
  const state = useApi<Record<string, unknown>[]>(`/reports/${tab}`);
  const show = (v: unknown, key: string) =>
    v === null || v === undefined ? "—" : typeof v === "number" && !key.endsWith("_id") && key !== "items" && key !== "days_left" ? v.toFixed(2) : key.endsWith("_date") ? fmtDate(String(v), lang) : String(v);
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      <Async state={state} lang={lang}>
        {(rows) => {
          const cols = rows.length ? Object.keys(rows[0]) : [];
          const diffs = tab === "reconciliation" ? rows.filter((r) => Number(r.difference) !== 0).length : 0;
          return (
            <>
              {tab === "reconciliation" && (
                <div className={`notice ${diffs ? "danger-note" : "success"} report-note`}>
                  <strong>
                    {diffs
                      ? l(lang, `${diffs} positions differ from the transaction ledger`, `${diffs} konum işlem defteriyle uyuşmuyor`)
                      : l(lang, "Stock matches the transaction ledger everywhere (difference = 0)", "Stok her yerde işlem defteriyle uyuşuyor (fark = 0)")}
                  </strong>
                </div>
              )}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {cols.map((c) => (
                        <th key={c}>{c.toUpperCase().replace(/_/g, " ")}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        {cols.map((c) => (
                          <td key={c}>{show(r[c], c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && <Empty>{l(lang, "No rows. Nothing needs attention here.", "Satır yok. Burada ilgilenilecek bir şey yok.")}</Empty>}
                <div className="table-footer">
                  {l(lang, `${rows.length} rows`, `${rows.length} satır`)}
                  <Button secondary onClick={() => downloadCsv(`${tab}.csv`, cols, rows.map((r) => cols.map((c) => r[c] as string)))}>
                    {l(lang, "Export CSV ↓", "CSV indir ↓")}
                  </Button>
                </div>
              </div>
            </>
          );
        }}
      </Async>
    </>
  );
}
