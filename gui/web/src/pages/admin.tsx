// Administration screens: users and roles (Admin), audit log (Admin, Lab Manager), own profile.
import { type FormEvent, useState } from "react";
import { Async, Button, ErrorNotice, Field, api, downloadCsv, fmtDate, fmtTime, l, roleLabel, useApi, useApp } from "../lib";

type UserRow = {
  user_id: number;
  username: string;
  full_name: string;
  email: string | null;
  role_id: number;
  is_active: boolean;
  failed_logins: number;
  db_login: string | null;
  created_at: string;
};
const LOCK_AFTER = 5;
const blank = { fullName: "", username: "", email: "", roleId: "3", isActive: true, dbLogin: "" };

export function UsersRoles() {
  const { lang } = useApp();
  const state = useApi<UserRow[]>("/users");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [menu, setMenu] = useState<number | null>(null);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [confirming, setConfirming] = useState<UserRow | null>(null);
  const [form, setForm] = useState(blank);
  const [message, setMessage] = useState("");
  const [secret, setSecret] = useState<{ user: string; password: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setError(null);
    setMessage("");
    try {
      await fn();
      setMessage(msg);
      setMenu(null);
      state.reload();
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (editing) {
      const ok = await run(
        () => api(`/users/${editing.user_id}`, { fullName: form.fullName, email: form.email, roleId: form.roleId, isActive: form.isActive }, "PATCH"),
        l(lang, "User updated successfully.", "Kullanıcı başarıyla güncellendi."),
      );
      if (ok) (setEditing(null), setForm(blank));
      return;
    }
    let pw = "";
    const ok = await run(async () => {
      pw = (await api<{ tempPassword: string }>("/users", form)).tempPassword;
    }, l(lang, "User created successfully.", "Kullanıcı başarıyla oluşturuldu."));
    if (ok) (setSecret({ user: form.username, password: pw }), setForm(blank));
  };
  const status = (u: UserRow) => (!u.is_active ? "inactive" : u.failed_logins >= LOCK_AFTER ? "locked" : "active");
  return (
    <Async state={state} lang={lang}>
      {(users) => {
        const filtered = users.filter(
          (u) =>
            `${u.full_name} ${u.username} ${u.email ?? ""}`.toLowerCase().includes(search.toLowerCase()) &&
            (roleFilter === "all" || String(u.role_id) === roleFilter) &&
            (statusFilter === "all" || status(u) === statusFilter),
        );
        return (
          <div className="admin-workspace">
            <section className="users-main">
              <div className="users-filters">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={l(lang, "Search name or username...", "Ad veya kullanıcı adı ara...")} />
                <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                  <option value="all">{l(lang, "All roles", "Tüm roller")}</option>
                  {[1, 2, 3, 4].map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(lang, r)}
                    </option>
                  ))}
                </select>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">{l(lang, "All statuses", "Tüm durumlar")}</option>
                  <option value="active">{l(lang, "Active", "Aktif")}</option>
                  <option value="locked">{l(lang, "Locked", "Kilitli")}</option>
                  <option value="inactive">{l(lang, "Inactive", "Pasif")}</option>
                </select>
              </div>
              {message && <div className="notice success">{message}</div>}
              <ErrorNotice error={error} lang={lang} />
              {secret && (
                <div className="notice warning">
                  <strong>{l(lang, `Temporary password for ${secret.user}`, `${secret.user} için geçici parola`)}</strong>
                  <span>
                    <code>{secret.password}</code> · {l(lang, "Shown only once. Give it to the user and ask them to change it in My profile.", "Yalnızca bir kez gösterilir. Kullanıcıya verin ve Profilim'den değiştirmesini isteyin.")}
                  </span>
                  <Button secondary onClick={() => setSecret(null)}>
                    {l(lang, "Done", "Tamam")}
                  </Button>
                </div>
              )}
              <div className="table-wrap users-table">
                <table>
                  <thead>
                    <tr>
                      <th>{l(lang, "NAME / USERNAME · E-MAIL", "AD / KULLANICI ADI · E-POSTA")}</th>
                      <th>{l(lang, "ROLE", "ROL")}</th>
                      <th>{l(lang, "STATUS", "DURUM")}</th>
                      <th>{l(lang, "FAILED", "HATALI")}</th>
                      <th>{l(lang, "CREATED", "OLUŞTURULMA")}</th>
                      <th className="action-cell" aria-label={l(lang, "Actions", "İşlemler")} />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((u) => {
                      const st = status(u);
                      return (
                        <tr key={u.user_id}>
                          <td>
                            <strong>{u.full_name}</strong>
                            <small>
                              {u.username}
                              {u.email ? ` · ${u.email}` : ""}
                            </small>
                          </td>
                          <td>
                            <span className="role-chip">{roleLabel(lang, u.role_id)}</span>
                          </td>
                          <td>
                            <span className={`record-status ${st !== "active" ? "attention" : ""}`}>
                              {st === "inactive" ? l(lang, "Inactive", "Pasif") : st === "locked" ? l(lang, "Locked", "Kilitli") : l(lang, "Active", "Aktif")}
                            </span>
                          </td>
                          <td>{u.failed_logins}</td>
                          <td>{fmtDate(u.created_at, lang)}</td>
                          <td className="action-cell">
                            <button
                              onClick={() => setMenu(menu === u.user_id ? null : u.user_id)}
                              aria-label={l(lang, `Actions for ${u.full_name}`, `${u.full_name} için işlemler`)}
                              aria-expanded={menu === u.user_id}
                            >
                              •••
                            </button>
                            {menu === u.user_id && (
                              <div className="user-actions">
                                <strong>{u.full_name}</strong>
                                <button
                                  onClick={() => {
                                    setEditing(u);
                                    setForm({ fullName: u.full_name, username: u.username, email: u.email ?? "", roleId: String(u.role_id), isActive: u.is_active, dbLogin: u.db_login ?? "" });
                                    setMenu(null);
                                  }}
                                >
                                  {l(lang, "Edit user", "Kullanıcıyı düzenle")}
                                </button>
                                <button onClick={() => run(() => api(`/users/${u.user_id}/unlock`, {}), l(lang, "Account unlocked.", "Hesap kilidi açıldı."))}>
                                  {l(lang, "Unlock account", "Hesabın kilidini aç")}
                                </button>
                                <button
                                  onClick={() =>
                                    run(async () => {
                                      const r = await api<{ tempPassword: string }>(`/users/${u.user_id}/reset-password`, {});
                                      setSecret({ user: u.username, password: r.tempPassword });
                                    }, l(lang, "Password reset.", "Parola sıfırlandı."))
                                  }
                                >
                                  {l(lang, "Reset password", "Parolayı sıfırla")}
                                </button>
                                {u.is_active ? (
                                  <button className="red-text" onClick={() => (setConfirming(u), setMenu(null))}>
                                    {l(lang, "Deactivate account", "Hesabı pasifleştir")}
                                  </button>
                                ) : (
                                  <button onClick={() => run(() => api(`/users/${u.user_id}`, { isActive: true }, "PATCH"), l(lang, "User activated.", "Kullanıcı etkinleştirildi."))}>
                                    {l(lang, "Activate account", "Hesabı etkinleştir")}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="table-footer">
                  {l(lang, `${filtered.length} results · locked after ${LOCK_AFTER} failed sign-ins`, `${filtered.length} sonuç · ${LOCK_AFTER} hatalı girişte kilitlenir`)}
                </div>
              </div>
              <div className="card role-reference">
                <h3>{l(lang, "Role reference · Read only", "Rol referansı · Salt okunur")}</h3>
                <div>
                  {[
                    [1, l(lang, "Full access (lab_admin)", "Tam erişim (lab_admin)")],
                    [2, l(lang, "Catalogue, approvals, alerts (lab_manager)", "Katalog, onaylar, uyarılar (lab_manager)")],
                    [3, l(lang, "Stock operations, draft orders (lab_technician)", "Stok işlemleri, taslak sipariş (lab_technician)")],
                    [4, l(lang, "Stock and expiry reports (lab_viewer)", "Stok ve son kullanma raporları (lab_viewer)")],
                  ].map(([r, t]) => (
                    <p key={r}>
                      <strong>{roleLabel(lang, Number(r))}</strong>
                      <span>{t}</span>
                    </p>
                  ))}
                </div>
              </div>
            </section>
            <form className="card create-user" onSubmit={submit}>
              <h2>{editing ? l(lang, "Edit user", "Kullanıcıyı düzenle") : l(lang, "Create user", "Kullanıcı oluştur")}</h2>
              <Field label={l(lang, "Full name *", "Ad soyad *")}>
                <input required maxLength={100} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              </Field>
              <Field label={l(lang, "Username *", "Kullanıcı adı *")}>
                <input required maxLength={50} disabled={Boolean(editing)} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </Field>
              <Field label={l(lang, "E-mail", "E-posta")}>
                <input type="email" maxLength={120} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Field>
              <Field label={l(lang, "Role *", "Rol *")}>
                <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                  {[1, 2, 3, 4].map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(lang, r)}
                    </option>
                  ))}
                </select>
              </Field>
              {!editing && (
                <Field label={l(lang, "Database login (optional)", "Veritabanı girişi (isteğe bağlı)")}>
                  <input value={form.dbLogin} onChange={(e) => setForm({ ...form, dbLogin: e.target.value })} />
                </Field>
              )}
              <label className="check">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                {l(lang, "Active account", "Aktif hesap")}
              </label>
              <p>
                {l(
                  lang,
                  "A temporary password is generated and shown once. Accounts are deactivated, never deleted.",
                  "Geçici bir parola üretilir ve bir kez gösterilir. Hesaplar silinmez, pasifleştirilir.",
                )}
              </p>
              <div className="form-actions">
                {editing && (
                  <Button secondary onClick={() => (setEditing(null), setForm(blank))}>
                    {l(lang, "Cancel", "İptal")}
                  </Button>
                )}
                <Button type="submit">{editing ? l(lang, "Save changes", "Değişiklikleri kaydet") : l(lang, "Create user", "Kullanıcı oluştur")}</Button>
              </div>
            </form>
            {confirming && (
              <div className="dialog-backdrop">
                <div className="confirm-dialog" role="dialog" aria-modal="true">
                  <span className="dialog-mark">!</span>
                  <h2>{l(lang, "Deactivate account?", "Hesap pasifleştirilsin mi?")}</h2>
                  <p>
                    {l(
                      lang,
                      `${confirming.full_name} will no longer be able to sign in. Their history will be preserved.`,
                      `${confirming.full_name} artık giriş yapamayacak. İşlem geçmişi korunacak.`,
                    )}
                  </p>
                  <div>
                    <Button secondary onClick={() => setConfirming(null)}>
                      {l(lang, "Cancel", "İptal")}
                    </Button>
                    <Button
                      danger
                      onClick={() => {
                        run(() => api(`/users/${confirming.user_id}`, { isActive: false }, "PATCH"), l(lang, "User deactivated.", "Kullanıcı pasifleştirildi."));
                        setConfirming(null);
                      }}
                    >
                      {l(lang, "Deactivate", "Pasifleştir")}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      }}
    </Async>
  );
}

// ------------------------------------------------------------------ audit log
type AuditRow = {
  log_id: number;
  user: string;
  table_name: string;
  record_id: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  log_time: string;
};

type AuditPage = {
  rows: AuditRow[];
  tables: string[];
  users: { id: number; name: string }[];
  total: number;
  page: number;
  pageSize: number;
};

/** Page numbers to show around the current page; 0 marks a gap. */
function pageWindow(page: number, pages: number) {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(0);
    out.push(p);
  });
  return out;
}

export function AuditLog() {
  const { lang } = useApp();
  const [table, setTable] = useState("");
  const [action, setAction] = useState("");
  const [user, setUser] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const state = useApi<AuditPage>(`/audit?table=${table}&action=${action}&user=${user}&page=${page}&pageSize=${pageSize}`);
  const [selected, setSelected] = useState<number | null>(null);
  const filter = (fn: () => void) => {
    fn();
    setPage(1);
    setSelected(null);
  };
  const pages = state.data ? Math.max(1, Math.ceil(state.data.total / state.data.pageSize)) : 1;
  return (
    <>
      <div className="filters audit-filters">
        <select value={table} onChange={(e) => filter(() => setTable(e.target.value))}>
          <option value="">{l(lang, "All tables", "Tüm tablolar")}</option>
          {(state.data?.tables || []).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={action} onChange={(e) => filter(() => setAction(e.target.value))}>
          <option value="">{l(lang, "All actions", "Tüm işlemler")}</option>
          <option>INSERT</option>
          <option>UPDATE</option>
          <option>DELETE</option>
        </select>
        <select value={user} onChange={(e) => filter(() => setUser(e.target.value))}>
          <option value="">{l(lang, "All users", "Tüm kullanıcılar")}</option>
          <option value="system">system</option>
          {(state.data?.users || []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <Button
          secondary
          onClick={() =>
            downloadCsv(
              `audit_log_page${page}.csv`,
              ["log_id", "time", "user", "table", "record", "action", "old", "new"],
              (state.data?.rows || []).map((r) => [r.log_id, r.log_time, r.user, r.table_name, r.record_id, r.action, JSON.stringify(r.old_value), JSON.stringify(r.new_value)]),
            )
          }
        >
          {l(lang, "Export CSV ↓", "CSV indir ↓")}
        </Button>
      </div>
      <Async state={state} lang={lang}>
        {({ rows, total }) => {
          const active = rows.find((r) => r.log_id === selected) || rows[0];
          const keys = active ? [...new Set([...Object.keys(active.old_value || {}), ...Object.keys(active.new_value || {})])] : [];
          const changed = keys.filter((k) => JSON.stringify(active?.old_value?.[k]) !== JSON.stringify(active?.new_value?.[k]));
          const show = (obj: Record<string, unknown> | null, kind: "old" | "new") =>
            obj
              ? keys.map((k) => (
                  <div key={k} className="diff-line">
                    <span>{k}:</span> {active.action === "UPDATE" && changed.includes(k) ? <mark className={kind}>{JSON.stringify(obj[k])}</mark> : JSON.stringify(obj[k])}
                  </div>
                ))
              : "—";
          return (
            <div className="audit-layout">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{l(lang, "TIME", "ZAMAN")}</th>
                      <th>{l(lang, "USER", "KULLANICI")}</th>
                      <th>{l(lang, "TABLE / RECORD", "TABLO / KAYIT")}</th>
                      <th>{l(lang, "ACTION", "İŞLEM")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.log_id} onClick={() => setSelected(r.log_id)} className={`clickable ${active?.log_id === r.log_id ? "selected-row" : ""}`}>
                        <td>{fmtTime(r.log_time, lang)}</td>
                        <td>{r.user}</td>
                        <td>
                          {r.table_name} / {r.record_id}
                        </td>
                        <td>
                          <span className={`audit-action ${r.action.toLowerCase()}`}>{r.action}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="table-footer pager">
                  <span>
                    {l(
                      lang,
                      `${total ? (page - 1) * pageSize + 1 : 0}–${(page - 1) * pageSize + rows.length} of ${total} · Read only`,
                      `${total} kayıttan ${total ? (page - 1) * pageSize + 1 : 0}–${(page - 1) * pageSize + rows.length} · Salt okunur`,
                    )}
                  </span>
                  <div>
                    <select value={pageSize} onChange={(e) => filter(() => setPageSize(Number(e.target.value)))} aria-label={l(lang, "Rows per page", "Sayfa başına satır")}>
                      {[25, 50, 100, 200].map((n) => (
                        <option key={n} value={n}>
                          {l(lang, `${n} / page`, `${n} / sayfa`)}
                        </option>
                      ))}
                    </select>
                    <button disabled={page <= 1} onClick={() => (setPage(1), setSelected(null))} aria-label="First">
                      «
                    </button>
                    <button disabled={page <= 1} onClick={() => (setPage(page - 1), setSelected(null))} aria-label="Previous">
                      ‹
                    </button>
                    {pageWindow(page, pages).map((p, i) =>
                      p === 0 ? (
                        <span key={`gap${i}`}>…</span>
                      ) : (
                        <button key={p} className={p === page ? "active" : ""} onClick={() => (setPage(p), setSelected(null))}>
                          {p}
                        </button>
                      ),
                    )}
                    <button disabled={page >= pages} onClick={() => (setPage(page + 1), setSelected(null))} aria-label="Next">
                      ›
                    </button>
                    <button disabled={page >= pages} onClick={() => (setPage(pages), setSelected(null))} aria-label="Last">
                      »
                    </button>
                  </div>
                </div>
              </div>
              {active && (
                <aside className="card audit-detail">
                  <h2>{l(lang, "Change detail", "Değişiklik detayı")}</h2>
                  <div>
                    <span className={`audit-action ${active.action.toLowerCase()}`}>{active.action}</span>
                    <span>
                      {active.table_name} / {active.record_id}
                    </span>
                  </div>
                  <p>
                    {fmtTime(active.log_time, lang)} · {active.user}
                  </p>
                  <hr />
                  <div className="diff-labels">
                    <small>{l(lang, "OLD VALUE", "ESKİ DEĞER")}</small>
                    <small>{l(lang, "NEW VALUE", "YENİ DEĞER")}</small>
                  </div>
                  <div className="diff-grid">
                    <pre>{show(active.old_value, "old")}</pre>
                    <pre>{show(active.new_value, "new")}</pre>
                  </div>
                  {active.action === "UPDATE" && <strong>{l(lang, `${changed.length} field(s) changed`, `${changed.length} alan değişti`)}</strong>}
                  <p>{l(lang, "Password hashes are never included in the audit log (fn_audit removes them).", "Parola hash'leri denetim kaydına asla girmez (fn_audit çıkarır).")}</p>
                  <small>{l(lang, "Read only · Entries cannot be changed or deleted.", "Salt okunur · Kayıtlar değiştirilemez veya silinemez.")}</small>
                </aside>
              )}
            </div>
          );
        }}
      </Async>
    </>
  );
}

// ------------------------------------------------------------------ profile
export function Profile() {
  const { lang, me } = useApp();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<unknown>(null);
  const strength = [next.length >= 12, /[A-Z]/.test(next), /\d/.test(next), /[^A-Za-z0-9]/.test(next)].filter(Boolean).length;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    setError(null);
    if (strength < 4) return setMessage(l(lang, "Your new password is not strong enough.", "Yeni parolanız yeterince güçlü değil."));
    if (next !== repeat) return setMessage(l(lang, "Passwords do not match.", "Parolalar eşleşmiyor."));
    try {
      await api("/me/password", { current, next });
      setMessage(l(lang, "Password updated successfully.", "Parola başarıyla güncellendi."));
      setCurrent("");
      setNext("");
      setRepeat("");
    } catch (e) {
      setError(e);
    }
  };
  const access: Record<number, [string, string]> = {
    1: ["Full administration, inventory operations, approvals and reports.", "Tam yönetim, envanter işlemleri, onaylar ve raporlar."],
    2: ["Catalogue management, approvals, alerts and reports.", "Katalog yönetimi, onaylar, uyarılar ve raporlar."],
    3: ["Stock receipts, issues, transfers, disposals and draft orders.", "Mal kabul, çıkış, transfer, imha ve taslak siparişler."],
    4: ["Read-only stock, lot and expiry information.", "Salt okunur stok, lot ve son kullanma bilgileri."],
  };
  return (
    <div className="profile-layout">
      <aside className="card profile-info">
        <h2>{me.fullName}</h2>
        <p>{me.username}</p>
        <span className="role-chip">{roleLabel(lang, me.roleId)}</span>
        <hr />
        <small>{l(lang, "E-MAIL", "E-POSTA")}</small>
        <strong>{me.email ?? "—"}</strong>
        <small>{l(lang, "DATABASE ROLE", "VERİTABANI ROLÜ")}</small>
        <strong>{["", "lab_admin", "lab_manager", "lab_technician", "lab_viewer"][me.roleId]}</strong>
        <small>{l(lang, "ACCESS", "ERİŞİM")}</small>
        <p>{l(lang, ...access[me.roleId])}</p>
        <footer>{l(lang, "Need to change your details? Contact your administrator.", "Bilgilerinizi değiştirmek mi istiyorsunuz? Yöneticinizle iletişime geçin.")}</footer>
      </aside>
      <form className="card password-card" onSubmit={submit}>
        <h2>{l(lang, "Change password", "Parola değiştir")}</h2>
        <p>{l(lang, "Choose a strong password you don't use elsewhere.", "Başka yerde kullanmadığınız güçlü bir parola seçin.")}</p>
        {message && <div className={`notice ${message.includes("success") || message.includes("başarı") ? "success" : "danger-note"}`}>{message}</div>}
        <ErrorNotice error={error} lang={lang} />
        <Field label={l(lang, "Current password *", "Mevcut parola *")}>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label={l(lang, "New password *", "Yeni parola *")}>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <div className="strength">
          <strong>{strength === 4 ? l(lang, "Strong", "Güçlü") : l(lang, "Password strength", "Parola gücü")}</strong>
          <div>
            {[1, 2, 3, 4].map((s) => (
              <i className={s <= strength ? "active" : ""} key={s} />
            ))}
          </div>
        </div>
        <p className="password-hint">{l(lang, "Use at least 12 characters, with letters, numbers and a symbol.", "En az 12 karakter; harf, rakam ve sembol kullanın.")}</p>
        <Field label={l(lang, "Repeat new password *", "Yeni parolayı tekrarla *")}>
          <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        {repeat && (
          <span className={next === repeat ? "match" : "mismatch"}>
            {next === repeat ? l(lang, "✓ Passwords match", "✓ Parolalar eşleşiyor") : l(lang, "Passwords do not match", "Parolalar eşleşmiyor")}
          </span>
        )}
        <div className="form-actions">
          <Button type="submit">{l(lang, "Update password", "Parolayı güncelle")}</Button>
        </div>
      </form>
    </div>
  );
}
