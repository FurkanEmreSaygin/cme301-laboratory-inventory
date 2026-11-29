// Catalogue screens: items (type-dependent form), lots (with timeline), categories, suppliers, locations.
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import {
  Async,
  Button,
  Empty,
  ErrorNotice,
  Field,
  Tabs,
  api,
  downloadCsv,
  expiryText,
  expiryTone,
  fmtDate,
  isManager,
  l,
  qty,
  useApi,
  useApp,
} from "../lib";
import { type Loc, type Lookups, type Movement, MovementTable } from "./ops";

/** Search box + optional buttons used at the top of list pages. */
function Toolbar({ search, setSearch, children }: { search: string; setSearch: (s: string) => void; children?: ReactNode }) {
  const { lang } = useApp();
  return (
    <div className="management-toolbar">
      <div className="management-search">
        <img src="/assets/5f03a.svg" alt="" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Search this list...", "Listede ara...")} />
      </div>
      {children}
    </div>
  );
}

function useSubmit(after: () => void) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit, setError };
}

// ------------------------------------------------------------------ items
type Item = {
  item_id: number;
  catalog_no: string;
  barcode: string | null;
  name: string;
  item_type: "REAGENT" | "CONSUMABLE" | "CHEMICAL";
  category: string;
  unit: string;
  min_stock: number;
  reorder_qty: number | null;
  storage_temp_c: number | null;
  cas_number: string | null;
  hazard_class: string | null;
  pack_size: number | null;
  is_active: boolean;
  on_hand: number | null;
  low: boolean;
};
type LotRow = {
  lot_id: number;
  item_id: number;
  lot_no: string;
  item_name: string;
  catalog_no: string;
  unit: string;
  received_date: string;
  expiry_date: string;
  initial_qty: number;
  days_left: number;
  quantity: number | null;
  supplier: string | null;
};

const TYPE_LABEL = (lang: "en" | "tr", t: string) =>
  ({ REAGENT: l(lang, "Reagent", "Reaktif"), CHEMICAL: l(lang, "Chemical", "Kimyasal"), CONSUMABLE: l(lang, "Consumable", "Sarf") })[t] ?? t;

export function Items() {
  const { lang, me } = useApp();
  const state = useApi<Item[]>("/items");
  const lots = useApi<LotRow[]>("/lots");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const toggle = useSubmit(() => state.reload());
  const canEdit = isManager(me);
  if (creating) return <NewItem close={() => (setCreating(false), state.reload())} />;
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const filtered = rows.filter(
          (r) => (!type || r.item_type === type) && `${r.catalog_no} ${r.name} ${r.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase()),
        );
        const sel = rows.find((r) => r.item_id === selected);
        return (
          <>
            <Toolbar search={search} setSearch={setSearch}>
              <select className="toolbar-select" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">{l(lang, "All types", "Tüm türler")}</option>
                {["REAGENT", "CHEMICAL", "CONSUMABLE"].map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL(lang, t)}
                  </option>
                ))}
              </select>
              <Button
                secondary
                onClick={() =>
                  downloadCsv(
                    "items.csv",
                    ["Catalogue no", "Name", "Type", "Category", "Unit", "Min stock", "On hand", "Active"],
                    filtered.map((r) => [r.catalog_no, r.name, r.item_type, r.category, r.unit, r.min_stock, r.on_hand, r.is_active]),
                  )
                }
              >
                {l(lang, "Export CSV ↓", "CSV indir ↓")}
              </Button>
              {canEdit && <Button onClick={() => setCreating(true)}>+ {l(lang, "New item", "Yeni ürün")}</Button>}
            </Toolbar>
            <ErrorNotice error={toggle.error} lang={lang} />
            <div className="table-wrap management-table">
              <table>
                <thead>
                  <tr>
                    <th>{l(lang, "CATALOGUE NO.", "KATALOG NO.")}</th>
                    <th>{l(lang, "NAME", "AD")}</th>
                    <th>{l(lang, "TYPE / CATEGORY", "TÜR / KATEGORİ")}</th>
                    <th>{l(lang, "ON HAND / MIN", "MEVCUT / MİN")}</th>
                    <th>{l(lang, "STORAGE", "SAKLAMA")}</th>
                    <th>{l(lang, "STATUS", "DURUM")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.item_id} className={`clickable ${selected === r.item_id ? "selected-row" : ""}`} onClick={() => setSelected(r.item_id)}>
                      <td>{r.catalog_no}</td>
                      <td>{r.name}</td>
                      <td>
                        {TYPE_LABEL(lang, r.item_type)} · {r.category}
                      </td>
                      <td>
                        {r.on_hand === null ? "—" : Number(r.on_hand).toFixed(2)} / {qty(r.min_stock, r.unit)}
                      </td>
                      <td>{r.storage_temp_c !== null ? `${r.storage_temp_c} °C` : r.hazard_class ?? (r.pack_size ? `${r.pack_size} / pack` : "—")}</td>
                      <td>
                        <span className={`record-status ${!r.is_active || r.low ? "attention" : ""}`}>
                          {!r.is_active ? l(lang, "Inactive", "Pasif") : r.low ? l(lang, "Low stock", "Düşük stok") : l(lang, "Active", "Aktif")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filtered.length && <Empty>{l(lang, "No items found.", "Ürün bulunamadı.")}</Empty>}
              <div className="table-footer">{l(lang, `${filtered.length} items`, `${filtered.length} ürün`)}</div>
            </div>
            {sel && (
              <section className="card detail-card">
                <div className="panel-title">
                  <div>
                    <small>{sel.catalog_no}</small>
                    <h3>{sel.name}</h3>
                    <p>
                      {TYPE_LABEL(lang, sel.item_type)} · {sel.category} · {l(lang, "unit", "birim")} {sel.unit}
                      {sel.barcode ? ` · ${l(lang, "barcode", "barkod")} ${sel.barcode}` : ""}
                      {sel.cas_number ? ` · CAS ${sel.cas_number}` : ""}
                      {sel.reorder_qty ? ` · ${l(lang, "reorder", "sipariş")} ${qty(sel.reorder_qty, sel.unit)}` : ""}
                    </p>
                  </div>
                  {canEdit && (
                    <Button
                      secondary
                      onClick={() => toggle.submit(() => api(`/items/${sel.item_id}`, { isActive: !sel.is_active }, "PATCH"))}
                    >
                      {sel.is_active ? l(lang, "Deactivate item", "Ürünü pasifleştir") : l(lang, "Activate item", "Ürünü etkinleştir")}
                    </Button>
                  )}
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>LOT</th>
                      <th>{l(lang, "RECEIVED", "KABUL")}</th>
                      <th>{l(lang, "EXPIRY", "SON KULLANMA")}</th>
                      <th>{l(lang, "IN STOCK", "STOKTA")}</th>
                      <th>{l(lang, "SUPPLIER", "TEDARİKÇİ")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(lots.data || [])
                      .filter((x) => x.item_id === sel.item_id)
                      .map((x) => (
                        <tr key={x.lot_id}>
                          <td>{x.lot_no}</td>
                          <td>{fmtDate(x.received_date, lang)}</td>
                          <td>
                            <span className={`status ${expiryTone(x.days_left)}`}>{fmtDate(x.expiry_date, lang)}</span>
                          </td>
                          <td>{qty(x.quantity, x.unit)}</td>
                          <td>{x.supplier ?? "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                <p className="read-only">
                  {l(lang, "Items are deactivated rather than deleted, so lots and movements stay traceable.", "Ürünler silinmez, pasifleştirilir; lotlar ve hareketler izlenebilir kalır.")}
                </p>
              </section>
            )}
          </>
        );
      }}
    </Async>
  );
}

function NewItem({ close }: { close: () => void }) {
  const { lang } = useApp();
  const look = useApi<Lookups>("/lookups");
  const [f, setF] = useState({
    itemType: "REAGENT" as "REAGENT" | "CHEMICAL" | "CONSUMABLE",
    catalogNo: "",
    barcode: "",
    name: "",
    categoryId: "",
    unit: "",
    minStock: "",
    reorderQty: "",
    storageTemp: "",
    casNumber: "",
    hazardClass: "",
    packSize: "",
    isActive: true,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const s = useSubmit(close);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    s.submit(() => api("/items", f));
  };
  return (
    <Async state={look} lang={lang}>
      {(lk) => (
        <div className="two-column wide-left">
          <form className="card form-card" onSubmit={onSubmit}>
            <h3>{l(lang, "Item information", "Ürün bilgileri")}</h3>
            <p className="eyebrow">{l(lang, "ITEM TYPE", "ÜRÜN TÜRÜ")}</p>
            <div className="type-picker">
              {(["REAGENT", "CHEMICAL", "CONSUMABLE"] as const).map((t) => (
                <button type="button" key={t} className={f.itemType === t ? "active" : ""} onClick={() => setF({ ...f, itemType: t })}>
                  {TYPE_LABEL(lang, t)}
                </button>
              ))}
            </div>
            <div className="form-grid">
              <Field label={l(lang, "Catalogue number *", "Katalog numarası *")}>
                <input required maxLength={40} value={f.catalogNo} onChange={set("catalogNo")} />
              </Field>
              <Field label={l(lang, "Barcode (optional)", "Barkod (isteğe bağlı)")}>
                <input maxLength={50} value={f.barcode} onChange={set("barcode")} />
              </Field>
              <Field label={l(lang, "Item name *", "Ürün adı *")}>
                <input required maxLength={150} value={f.name} onChange={set("name")} />
              </Field>
              <Field label={l(lang, "Category *", "Kategori *")}>
                <select required value={f.categoryId} onChange={set("categoryId")}>
                  <option value="">{l(lang, "Select", "Seçin")}</option>
                  {lk.categories.map((c) => (
                    <option key={c.category_id} value={c.category_id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="form-grid three">
              <Field label={l(lang, "Unit *", "Birim *")}>
                <input required maxLength={20} value={f.unit} onChange={set("unit")} placeholder="mL, kit, box…" />
              </Field>
              <Field label={l(lang, "Minimum stock *", "Minimum stok *")}>
                <input type="number" step="0.01" min="0" required value={f.minStock} onChange={set("minStock")} />
              </Field>
              <Field label={l(lang, "Reorder quantity", "Sipariş miktarı")}>
                <input type="number" step="0.01" min="0.01" value={f.reorderQty} onChange={set("reorderQty")} />
              </Field>
            </div>
            <div className="card type-box">
              {f.itemType === "REAGENT" && (
                <Field label={l(lang, "Storage temperature (°C) *", "Saklama sıcaklığı (°C) *")}>
                  <input type="number" step="1" required value={f.storageTemp} onChange={set("storageTemp")} />
                </Field>
              )}
              {f.itemType === "CHEMICAL" && (
                <div className="form-grid">
                  <Field label={l(lang, "CAS number", "CAS numarası")}>
                    <input maxLength={20} value={f.casNumber} onChange={set("casNumber")} placeholder="64-17-5" />
                  </Field>
                  <Field label={l(lang, "Hazard class", "Tehlike sınıfı")}>
                    <input maxLength={30} value={f.hazardClass} onChange={set("hazardClass")} placeholder="Flammable" />
                  </Field>
                </div>
              )}
              {f.itemType === "CONSUMABLE" && (
                <Field label={l(lang, "Pack size", "Paket içeriği")}>
                  <input type="number" step="1" min="1" value={f.packSize} onChange={set("packSize")} />
                </Field>
              )}
            </div>
            <label className="check">
              <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> {l(lang, "Active item", "Aktif ürün")}
            </label>
            <ErrorNotice error={s.error} lang={lang} />
            <div className="form-actions">
              <Button secondary onClick={close}>
                {l(lang, "Cancel", "İptal")}
              </Button>
              <Button type="submit" disabled={s.busy}>
                {l(lang, "Create item", "Ürünü oluştur")}
              </Button>
            </div>
          </form>
          <aside className="card side-card">
            <h3>
              {f.itemType === "REAGENT"
                ? l(lang, "Built for reagents", "Reaktifler için")
                : f.itemType === "CHEMICAL"
                  ? l(lang, "Built for chemicals", "Kimyasallar için")
                  : l(lang, "Built for consumables", "Sarf malzemeleri için")}
            </h3>
            <p>{l(lang, "Only fields for the selected item type are shown (ISA subtypes in one table).", "Yalnızca seçili türün alanları gösterilir (ISA alt tipleri tek tabloda).")}</p>
            <hr />
            <h4>{l(lang, "Database rules", "Veritabanı kuralları")}</h4>
            <p>
              {f.itemType === "REAGENT"
                ? l(lang, "ck_reagent_temp: a reagent must have a storage temperature.", "ck_reagent_temp: reaktifin saklama sıcaklığı olmalı.")
                : f.itemType === "CHEMICAL"
                  ? l(lang, "ck_chemical_only: only chemicals may have a CAS number and hazard class.", "ck_chemical_only: CAS numarası ve tehlike sınıfı yalnızca kimyasallarda olur.")
                  : l(lang, "ck_consumable_only: only consumables may have a pack size.", "ck_consumable_only: paket içeriği yalnızca sarflarda olur.")}
            </p>
            <div className="notice warning">
              <strong>{l(lang, "Preserve traceability", "İzlenebilirliği koruyun")}</strong>
              <span>{l(lang, "Deactivate an item rather than delete it. Existing lots and movements remain available.", "Ürünü silmek yerine pasifleştirin. Mevcut lotlar ve hareketler korunur.")}</span>
            </div>
            <p>{l(lang, "Catalogue numbers must be unique. Barcodes must be unique when provided.", "Katalog numaraları benzersiz olmalı. Barkod girilirse benzersiz olmalı.")}</p>
          </aside>
        </div>
      )}
    </Async>
  );
}

// ------------------------------------------------------------------ lots
export function Lots() {
  const { lang } = useApp();
  const state = useApi<LotRow[]>("/lots");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const timeline = useApi<Movement[] | null>(selected ? `/lots/${selected}/timeline` : null);
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const filtered = rows.filter((r) => `${r.lot_no} ${r.item_name} ${r.catalog_no}`.toLowerCase().includes(search.toLowerCase()));
        const sel = rows.find((r) => r.lot_id === selected);
        return (
          <>
            <Toolbar search={search} setSearch={setSearch} />
            <div className="table-wrap management-table">
              <table>
                <thead>
                  <tr>
                    <th>LOT</th>
                    <th>{l(lang, "ITEM", "ÜRÜN")}</th>
                    <th>{l(lang, "RECEIVED", "KABUL")}</th>
                    <th>{l(lang, "EXPIRY", "SON KULLANMA")}</th>
                    <th>{l(lang, "INITIAL / IN STOCK", "İLK / STOKTA")}</th>
                    <th>{l(lang, "SUPPLIER", "TEDARİKÇİ")}</th>
                    <th>{l(lang, "STATUS", "DURUM")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.lot_id} className={`clickable ${selected === r.lot_id ? "selected-row" : ""}`} onClick={() => setSelected(r.lot_id)}>
                      <td>{r.lot_no}</td>
                      <td>
                        {r.catalog_no} · {r.item_name}
                      </td>
                      <td>{fmtDate(r.received_date, lang)}</td>
                      <td>{fmtDate(r.expiry_date, lang)}</td>
                      <td>
                        {Number(r.initial_qty).toFixed(2)} / {qty(r.quantity, r.unit)}
                      </td>
                      <td>{r.supplier ?? "—"}</td>
                      <td>
                        <span className={`status ${expiryTone(r.days_left)}`}>{expiryText(r.days_left, lang)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="table-footer">{l(lang, `${filtered.length} lots`, `${filtered.length} lot`)}</div>
            </div>
            {sel && (
              <section className="recent">
                <h3>
                  {l(lang, "Lot timeline", "Lot zaman çizelgesi")} · {sel.lot_no}
                </h3>
                <p>{sel.item_name}</p>
                {timeline.data ? (
                  <MovementTable rows={timeline.data} />
                ) : timeline.data === null && !timeline.loading ? (
                  <div className="notice warning">{l(lang, "Your role cannot read transaction history.", "Rolünüz işlem geçmişini okuyamaz.")}</div>
                ) : null}
              </section>
            )}
          </>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ categories
export function Categories() {
  const { lang, me } = useApp();
  const state = useApi<{ category_id: number; name: string; description: string | null; items: number }[]>("/categories");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const s = useSubmit(() => (setAdding(false), setName(""), setDesc(""), state.reload()));
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const filtered = rows.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));
        return (
          <>
            <Toolbar search={search} setSearch={setSearch}>
              {isManager(me) && <Button onClick={() => setAdding(true)}>+ {l(lang, "New category", "Yeni kategori")}</Button>}
            </Toolbar>
            {adding && (
              <form
                className="card quick-add three"
                onSubmit={(e) => {
                  e.preventDefault();
                  s.submit(() => api("/categories", { name, description: desc }));
                }}
              >
                <Field label={l(lang, "Name *", "Ad *")}>
                  <input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label={l(lang, "Description", "Açıklama")}>
                  <input maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} />
                </Field>
                <Button secondary onClick={() => setAdding(false)}>
                  {l(lang, "Cancel", "İptal")}
                </Button>
                <Button type="submit" disabled={s.busy}>
                  {l(lang, "Save", "Kaydet")}
                </Button>
              </form>
            )}
            <ErrorNotice error={s.error} lang={lang} />
            <div className="table-wrap management-table">
              <table>
                <thead>
                  <tr>
                    <th>{l(lang, "CATEGORY", "KATEGORİ")}</th>
                    <th>{l(lang, "DESCRIPTION", "AÇIKLAMA")}</th>
                    <th>{l(lang, "ITEMS", "ÜRÜNLER")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.category_id}>
                      <td>{r.name}</td>
                      <td>{r.description ?? "—"}</td>
                      <td>{r.items}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="table-footer">{l(lang, `${filtered.length} categories`, `${filtered.length} kategori`)}</div>
            </div>
          </>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ suppliers
type Supplier = {
  supplier_id: number;
  name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  lead_time_days: number;
  lots: number;
  items: number | null;
};
type SupplierDetail = {
  prices: { item_id: number; catalog_no: string; name: string; supplier_item_code: string | null; unit_price: number; currency: string }[] | null;
  lots: { lot_no: string; item_name: string; received_date: string; expiry_date: string }[];
  orders: { po_id: number; status: string; order_date: string; expected_date: string | null }[];
};

export function Suppliers() {
  const { lang, me } = useApp();
  const state = useApi<{ rows: Supplier[]; pricesVisible: boolean }>("/suppliers");
  const look = useApi<Lookups>("/lookups");
  const [selected, setSelected] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"prices" | "lots" | "orders">("prices");
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", contact: "", email: "", phone: "", leadTime: "7" });
  const [price, setPrice] = useState({ itemId: "", code: "", price: "", currency: "TRY" });
  const detail = useApi<SupplierDetail>(selected ? `/suppliers/${selected}/detail` : null);
  useEffect(() => {
    if (!selected && state.data?.rows.length) setSelected(state.data.rows[0].supplier_id);
  }, [state.data, selected]);
  const add = useSubmit(() => (setAdding(false), state.reload()));
  const savePrice = useSubmit(() => (setPrice({ itemId: "", code: "", price: "", currency: "TRY" }), detail.reload(), state.reload()));
  const manager = isManager(me);
  return (
    <Async state={state} lang={lang}>
      {({ rows, pricesVisible }) => {
        const list = rows.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));
        const sel = rows.find((r) => r.supplier_id === selected);
        return (
          <div className="supplier-layout">
            <section className="card supplier-list">
              <h3>{l(lang, "Supplier directory", "Tedarikçi rehberi")}</h3>
              <input className="plain-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Search suppliers...", "Tedarikçi ara...")} />
              {list.map((r) => (
                <button key={r.supplier_id} className={`supplier-entry ${sel?.supplier_id === r.supplier_id ? "active" : ""}`} onClick={() => setSelected(r.supplier_id)}>
                  <strong>{r.name}</strong>
                  <span>
                    {l(lang, `${r.lead_time_days} days`, `${r.lead_time_days} gün`)} ·{" "}
                    {r.items === null ? l(lang, `${r.lots} lots delivered`, `${r.lots} lot teslim`) : l(lang, `${r.items} catalogue items`, `${r.items} katalog ürünü`)}
                  </span>
                </button>
              ))}
              {manager && !adding && (
                <Button secondary onClick={() => setAdding(true)}>
                  + {l(lang, "Add supplier", "Tedarikçi ekle")}
                </Button>
              )}
              {adding && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    add.submit(() => api("/suppliers", f));
                  }}
                >
                  <Field label={l(lang, "Name *", "Ad *")}>
                    <input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                  </Field>
                  <Field label={l(lang, "Contact person", "İlgili kişi")}>
                    <input maxLength={100} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} />
                  </Field>
                  <Field label="E-mail">
                    <input type="email" maxLength={120} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
                  </Field>
                  <Field label={l(lang, "Phone", "Telefon")}>
                    <input maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
                  </Field>
                  <Field label={l(lang, "Lead time (days)", "Teslim süresi (gün)")}>
                    <input type="number" min="0" value={f.leadTime} onChange={(e) => setF({ ...f, leadTime: e.target.value })} />
                  </Field>
                  <ErrorNotice error={add.error} lang={lang} />
                  <div className="form-actions">
                    <Button secondary onClick={() => setAdding(false)}>
                      {l(lang, "Cancel", "İptal")}
                    </Button>
                    <Button type="submit">{l(lang, "Save", "Kaydet")}</Button>
                  </div>
                </form>
              )}
            </section>
            {sel && (
              <section className="supplier-detail">
                <div className="card supplier-head">
                  <h2>{sel.name}</h2>
                  <div>
                    <div>
                      <small>{l(lang, "CONTACT", "İLGİLİ KİŞİ")}</small>
                      <strong>{sel.contact_person ?? "—"}</strong>
                      <span>{sel.email ?? ""}</span>
                    </div>
                    <div>
                      <small>{l(lang, "PHONE", "TELEFON")}</small>
                      <strong>{sel.phone ?? "—"}</strong>
                    </div>
                    <div>
                      <small>{l(lang, "LEAD TIME", "TESLİM SÜRESİ")}</small>
                      <strong className="big">{l(lang, `${sel.lead_time_days} days`, `${sel.lead_time_days} gün`)}</strong>
                    </div>
                  </div>
                </div>
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    ["prices", l(lang, "Items & prices", "Ürünler ve fiyatlar")],
                    ["lots", l(lang, "Delivered lots", "Teslim edilen lotlar")],
                    ["orders", l(lang, "Purchase orders", "Satın alma siparişleri")],
                  ]}
                />
                <div className="table-wrap">
                  {tab === "prices" &&
                    (pricesVisible && detail.data?.prices ? (
                      <>
                        <table>
                          <thead>
                            <tr>
                              <th>{l(lang, "ITEM / SUPPLIER CODE", "ÜRÜN / TEDARİKÇİ KODU")}</th>
                              <th>{l(lang, "UNIT PRICE", "BİRİM FİYAT")}</th>
                              <th>{l(lang, "CURRENCY", "PARA BİRİMİ")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.data.prices.map((p) => (
                              <tr key={p.item_id}>
                                <td>
                                  {p.name} {p.supplier_item_code ? `· ${p.supplier_item_code}` : ""}
                                </td>
                                <td>{Number(p.unit_price).toFixed(2)}</td>
                                <td>{p.currency}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {manager && (
                          <form
                            className="quick-add price-add"
                            onSubmit={(e) => {
                              e.preventDefault();
                              savePrice.submit(() => api(`/suppliers/${sel.supplier_id}/prices/${price.itemId}`, price, "PUT"));
                            }}
                          >
                            <Field label={l(lang, "Item", "Ürün")}>
                              <select required value={price.itemId} onChange={(e) => setPrice({ ...price, itemId: e.target.value })}>
                                <option value="">{l(lang, "Select", "Seçin")}</option>
                                {(look.data?.items || []).map((i) => (
                                  <option key={i.item_id} value={i.item_id}>
                                    {i.catalog_no} · {i.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label={l(lang, "Supplier code", "Tedarikçi kodu")}>
                              <input maxLength={40} value={price.code} onChange={(e) => setPrice({ ...price, code: e.target.value })} />
                            </Field>
                            <Field label={l(lang, "Unit price", "Birim fiyat")}>
                              <input type="number" step="0.01" min="0" required value={price.price} onChange={(e) => setPrice({ ...price, price: e.target.value })} />
                            </Field>
                            <Field label={l(lang, "Currency", "Para birimi")}>
                              <input maxLength={3} value={price.currency} onChange={(e) => setPrice({ ...price, currency: e.target.value.toUpperCase() })} />
                            </Field>
                            <Button type="submit">{l(lang, "Save price", "Fiyatı kaydet")}</Button>
                          </form>
                        )}
                        <ErrorNotice error={savePrice.error} lang={lang} />
                      </>
                    ) : (
                      <Empty>{l(lang, "Item prices are visible to Admins and Lab Managers only.", "Ürün fiyatlarını yalnızca Yönetici ve Laboratuvar Yöneticisi görebilir.")}</Empty>
                    ))}
                  {tab === "lots" && (
                    <table>
                      <thead>
                        <tr>
                          <th>LOT</th>
                          <th>{l(lang, "ITEM", "ÜRÜN")}</th>
                          <th>{l(lang, "RECEIVED", "KABUL")}</th>
                          <th>{l(lang, "EXPIRY", "SON KULLANMA")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.data?.lots || []).map((x) => (
                          <tr key={`${x.lot_no}-${x.item_name}`}>
                            <td>{x.lot_no}</td>
                            <td>{x.item_name}</td>
                            <td>{fmtDate(x.received_date, lang)}</td>
                            <td>{fmtDate(x.expiry_date, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {tab === "orders" && (
                    <table>
                      <thead>
                        <tr>
                          <th>{l(lang, "ORDER", "SİPARİŞ")}</th>
                          <th>{l(lang, "STATUS", "DURUM")}</th>
                          <th>{l(lang, "ORDER DATE", "SİPARİŞ TARİHİ")}</th>
                          <th>{l(lang, "EXPECTED", "BEKLENEN")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.data?.orders || []).map((o) => (
                          <tr key={o.po_id}>
                            <td>PO-{o.po_id}</td>
                            <td>{o.status}</td>
                            <td>{fmtDate(o.order_date, lang)}</td>
                            <td>{fmtDate(o.expected_date, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            )}
          </div>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ locations
type LocRow = Loc & { lots: number | null };
const LOC_TYPES = ["ROOM", "CABINET", "FRIDGE", "FREEZER", "SHELF"];

export function Locations() {
  const { lang, me } = useApp();
  const state = useApi<LocRow[]>("/locations");
  const [f, setF] = useState({ name: "", type: "SHELF", temp: "", parentId: "" });
  const [adding, setAdding] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  const s = useSubmit(() => (setAdding(false), setF({ name: "", type: "SHELF", temp: "", parentId: "" }), state.reload()));
  return (
    <Async state={state} lang={lang}>
      {(rows) => {
        const kids = (pid: number | null) => rows.filter((x) => x.parent_id === pid);
        const parents = rows.filter((x) => kids(x.location_id).length).map((x) => x.location_id);
        const count = (id: number): number => kids(id).reduce((a, k) => a + 1 + count(k.location_id), 0);
        const toggle = (id: number) =>
          setCollapsed((cur) => {
            const next = new Set(cur);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        const render = (pid: number | null, depth: number): ReactNode =>
          kids(pid).map((x) => {
            const hasKids = kids(x.location_id).length > 0;
            const open = hasKids && !collapsed.has(x.location_id);
            return (
              <div key={x.location_id} role="treeitem" aria-expanded={hasKids ? open : undefined}>
                <div className={`tree-row ${hasKids ? "branch" : ""}`} style={{ paddingLeft: 18 + depth * 22 }}>
                  {hasKids ? (
                    <button type="button" className="tree-toggle" onClick={() => toggle(x.location_id)} aria-label={open ? l(lang, "Collapse", "Daralt") : l(lang, "Expand", "Genişlet")}>
                      <i className={open ? "open" : ""}>›</i>
                      <strong>{x.name}</strong>
                      {!open && <small>{l(lang, `${count(x.location_id)} inside`, `${count(x.location_id)} alt konum`)}</small>}
                    </button>
                  ) : (
                    <span className="tree-leaf">
                      <i>·</i>
                      <strong>{x.name}</strong>
                    </span>
                  )}
                  <span className="role-chip">{x.location_type}</span>
                  <span>{x.temp_celsius !== null ? `${x.temp_celsius} °C` : "—"}</span>
                  <span>{x.lots === null ? "" : l(lang, `${x.lots} lots`, `${x.lots} lot`)}</span>
                </div>
                {open && <div role="group">{render(x.location_id, depth + 1)}</div>}
              </div>
            );
          });
        return (
          <>
            <div className="page-actions">
              <Button secondary onClick={() => setCollapsed(new Set())}>
                {l(lang, "Expand all", "Tümünü aç")}
              </Button>
              <Button secondary onClick={() => setCollapsed(new Set(parents))}>
                {l(lang, "Collapse all", "Tümünü kapat")}
              </Button>
              {isManager(me) && <Button onClick={() => setAdding(!adding)}>+ {l(lang, "New location", "Yeni konum")}</Button>}
            </div>
            {adding && (
              <form
                className="card quick-add five"
                onSubmit={(e) => {
                  e.preventDefault();
                  s.submit(() => api("/locations", f));
                }}
              >
                <Field label={l(lang, "Name *", "Ad *")}>
                  <input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                </Field>
                <Field label={l(lang, "Type *", "Tür *")}>
                  <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
                    {LOC_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <Field label={l(lang, "Temperature (°C)", "Sıcaklık (°C)")}>
                  <input type="number" value={f.temp} onChange={(e) => setF({ ...f, temp: e.target.value })} />
                </Field>
                <Field label={l(lang, "Parent", "Üst konum")}>
                  <select value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}>
                    <option value="">{l(lang, "None (top level)", "Yok (en üst)")}</option>
                    {rows.map((x) => (
                      <option key={x.location_id} value={x.location_id}>
                        {x.path}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button type="submit" disabled={s.busy}>
                  {l(lang, "Save", "Kaydet")}
                </Button>
              </form>
            )}
            <ErrorNotice error={s.error} lang={lang} />
            <section className="card tree-card" role="tree">
              {render(null, 0)}
            </section>
            <p className="read-only">
              {l(lang, "The database rejects cycles in the hierarchy (tr_location_cycle) and duplicate names under one parent.", "Veritabanı hiyerarşide döngüyü (tr_location_cycle) ve aynı üst konum altında tekrarlanan adları reddeder.")}
            </p>
          </>
        );
      }}
    </Async>
  );
}
