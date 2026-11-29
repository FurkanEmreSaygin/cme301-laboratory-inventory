// Shared types, API client, formatting and small UI pieces for the Reagentry GUI.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Page =
  | "dashboard"
  | "stock"
  | "receive"
  | "issue"
  | "transfer"
  | "dispose"
  | "history"
  | "items"
  | "lots"
  | "categories"
  | "suppliers"
  | "locations"
  | "alerts"
  | "orders"
  | "equipment"
  | "reports"
  | "users"
  | "audit"
  | "profile";
export type Lang = "en" | "tr";
export type Theme = "light" | "dark";
export type RoleId = 1 | 2 | 3 | 4; // 1 Admin, 2 Lab Manager, 3 Technician, 4 Viewer

export type Me = { id: number; username: string; fullName: string; email: string | null; roleId: RoleId; role: string };

/** Which roles see each screen. Mirrors the GRANTs in 04_roles.sql (the database still enforces them). */
export const ACCESS: Record<Page, RoleId[]> = {
  dashboard: [1, 2, 3, 4],
  stock: [1, 2, 3, 4],
  receive: [1, 2, 3],
  issue: [1, 2, 3],
  transfer: [1, 2, 3],
  dispose: [1, 2, 3],
  history: [1, 2, 3],
  items: [1, 2, 3, 4],
  lots: [1, 2, 3, 4],
  categories: [1, 2, 3, 4],
  suppliers: [1, 2, 3],
  locations: [1, 2, 3, 4],
  alerts: [1, 2, 3, 4],
  orders: [1, 2, 3],
  equipment: [1, 2, 3, 4],
  reports: [1, 2, 3, 4],
  users: [1],
  audit: [1, 2],
  profile: [1, 2, 3, 4],
};
export const can = (me: Me, page: Page) => ACCESS[page].includes(me.roleId);
export const isManager = (me: Me) => me.roleId === 1 || me.roleId === 2;

// ------------------------------------------------------------------ app context
export type AppCtx = {
  me: Me;
  lang: Lang;
  go: (page: Page) => void;
  refreshBadge: () => void;
  search: string;
};
export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

// ------------------------------------------------------------------ API
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: method || (body === undefined ? "GET" : "POST"),
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Cannot reach the Reagentry server");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(res.status, data.code || "ERROR", data.message || res.statusText);
    if (res.status === 401 && path !== "/login") window.dispatchEvent(new CustomEvent("rg-session", { detail: err.code }));
    throw err;
  }
  return data as T;
}

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

const ERRORS: Record<string, [string, string]> = {
  "22023": ["Invalid input", "Geçersiz giriş"],
  "22P02": ["Invalid number or value", "Geçersiz sayı veya değer"],
  "22007": ["Invalid date", "Geçersiz tarih"],
  "22008": ["Invalid date", "Geçersiz tarih"],
  "23502": ["A required field is missing", "Zorunlu bir alan eksik"],
  "23503": ["A linked record does not exist or is inactive", "Bağlı kayıt yok ya da pasif"],
  "23505": ["This value already exists", "Bu değer zaten kayıtlı"],
  "23514": ["A data rule was violated", "Bir veri kuralı ihlal edildi"],
  "42501": ["You do not have permission for this action", "Bu işlem için yetkiniz yok"],
  P0001: ["The operation was rejected", "İşlem reddedildi"],
  NETWORK: ["Cannot reach the server", "Sunucuya ulaşılamıyor"],
  BAD_CREDENTIALS: ["Wrong username or password", "Kullanıcı adı veya parola hatalı"],
  ACCOUNT_INACTIVE: ["This account is inactive", "Bu hesap pasif"],
  ACCOUNT_LOCKED: ["This account is locked", "Bu hesap kilitli"],
  WRONG_PASSWORD: ["Current password is wrong", "Mevcut parola hatalı"],
  WEAK_PASSWORD: ["The new password is too short", "Yeni parola çok kısa"],
};

export function ErrorNotice({ error, lang }: { error: unknown; lang: Lang }) {
  if (!error) return null;
  const e = error as ApiError;
  const t = ERRORS[e.code];
  return (
    <div className="notice danger-note">
      <strong>
        {t ? l(lang, t[0], t[1]) : l(lang, "Something went wrong", "Bir sorun oluştu")}
        {e.code && /^[0-9A-Z]{5}$/.test(e.code) ? ` · SQLSTATE ${e.code}` : ""}
      </strong>
      <span>{e.message}</span>
    </div>
  );
}

// ------------------------------------------------------------------ formatting
export const l = (lang: Lang, en: string, tr: string) => (lang === "tr" ? tr : en);
export const qty = (n: number | null | undefined, unit?: string) =>
  n === null || n === undefined ? "—" : `${Number(n).toFixed(2)}${unit ? ` ${unit}` : ""}`;
export function fmtDate(v: string | null | undefined, lang: Lang) {
  if (!v) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00`) : new Date(v);
  return d.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
export function fmtTime(v: string | null | undefined, lang: Lang) {
  if (!v) return "—";
  const d = new Date(v);
  return `${d.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "2-digit", month: "short" })} · ${d.toLocaleTimeString(
    lang === "tr" ? "tr-TR" : "en-GB",
    { hour: "2-digit", minute: "2-digit" },
  )}`;
}
export const today = () => new Date().toISOString().slice(0, 10);
export function expiryTone(days: number | null | undefined): "danger" | "warning" | "safe" {
  if (days === null || days === undefined) return "safe";
  if (days < 0) return "danger";
  if (days <= 30) return "warning";
  return "safe";
}
export function expiryText(days: number | null | undefined, lang: Lang) {
  if (days === null || days === undefined) return "—";
  if (days < 0) return l(lang, "Expired", "Süresi dolmuş");
  if (days === 0) return l(lang, "Today", "Bugün");
  return l(lang, `${days} days`, `${days} gün`);
}
export const roleLabel = (lang: Lang, roleId: number) =>
  lang === "tr"
    ? ["", "Yönetici", "Laboratuvar Yöneticisi", "Teknisyen", "Görüntüleyici"][roleId]
    : ["", "Admin", "Lab Manager", "Technician", "Viewer"][roleId];
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

export function downloadCsv(name: string, header: string[], rows: unknown[][]) {
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
}

// ------------------------------------------------------------------ UI pieces
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Button({
  children,
  secondary,
  danger,
  onClick,
  type = "button",
  disabled,
}: {
  children: ReactNode;
  secondary?: boolean;
  danger?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`button ${secondary ? "secondary" : ""} ${danger ? "danger" : ""}`}
    >
      {children}
    </button>
  );
}

export function Loading({ lang }: { lang: Lang }) {
  return <div className="card loading-card">{l(lang, "Loading from the database…", "Veritabanından yükleniyor…")}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-row">{children}</div>;
}

/** Wraps a page: shows loading / error states of a useApi call. */
export function Async<T>({
  state,
  lang,
  children,
}: {
  state: { data: T | null; error: ApiError | null; loading: boolean };
  lang: Lang;
  children: (data: T) => ReactNode;
}) {
  if (state.error && !state.data) return <ErrorNotice error={state.error} lang={lang} />;
  if (!state.data) return <Loading lang={lang} />;
  return <>{children(state.data)}</>;
}

export function Tabs<K extends string>({
  value,
  onChange,
  tabs,
}: {
  value: K;
  onChange: (k: K) => void;
  tabs: [K, string][];
}) {
  return (
    <div className="tab-row">
      {tabs.map(([k, label]) => (
        <button key={k} className={value === k ? "active" : ""} onClick={() => onChange(k)} type="button">
          {label}
        </button>
      ))}
    </div>
  );
}
