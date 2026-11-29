// Reagentry GUI shell: sign-in, role-based sidebar, top bar and page routing.
// Every screen reads and writes the cme301_lab database through the API in ../server.
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  ACCESS,
  Button,
  Ctx,
  ErrorNotice,
  Field,
  type Lang,
  type Me,
  type Page,
  type Theme,
  api,
  can,
  initials,
  l,
  roleLabel,
} from "./lib";
import { Dashboard, Dispose, History, Issue, Receive, Stock, Transfer } from "./pages/ops";
import { Categories, Items, Locations, Lots, Suppliers } from "./pages/catalog";
import { Alerts, EquipmentPage, Orders, Reports } from "./pages/workspace";
import { AuditLog, Profile, UsersRoles } from "./pages/admin";

const icon = (name: string) => `/assets/${name}.svg`;
const icons: Record<string, string> = {
  dashboard: icon("c5710"),
  dashboardActive: icon("0547e"),
  stock: icon("5fd68"),
  stockActive: icon("51f2d"),
  receive: icon("c13a5"),
  receiveActive: icon("14a08"),
  issue: icon("aa2e0"),
  issueActive: icon("101c9"),
  transfer: icon("bf733"),
  transferActive: icon("8990d"),
  dispose: icon("26fac"),
  disposeActive: icon("7d7b2"),
  history: icon("416eb"),
  historyActive: icon("55acd"),
  items: icon("ec075"),
  lots: icon("8a6cc"),
  categories: icon("c5710"),
  suppliers: icon("d5008"),
  locations: icon("2ae30"),
  alerts: icon("c4ea2"),
  orders: icon("0987d"),
  equipment: icon("e6751"),
  reports: icon("e249e"),
  users: icon("22d54"),
  usersActive: icon("dd5ca"),
  audit: icon("b610b"),
  auditActive: icon("9966d"),
  profile: icon("dd5ca"),
  search: icon("5f03a"),
};

const labels: Record<Lang, Record<Page, string>> = {
  en: {
    dashboard: "Dashboard",
    stock: "Stock",
    receive: "Receive",
    issue: "Issue",
    transfer: "Transfer",
    dispose: "Dispose",
    history: "History",
    items: "Items",
    lots: "Lots",
    categories: "Categories",
    suppliers: "Suppliers",
    locations: "Locations",
    alerts: "Alerts",
    orders: "Purchase orders",
    equipment: "Equipment",
    reports: "Reports",
    users: "Users & roles",
    audit: "Audit log",
    profile: "My profile",
  },
  tr: {
    dashboard: "Gösterge paneli",
    stock: "Stok",
    receive: "Mal kabul",
    issue: "Stok çıkışı",
    transfer: "Transfer",
    dispose: "İmha",
    history: "Geçmiş",
    items: "Ürünler",
    lots: "Lotlar",
    categories: "Kategoriler",
    suppliers: "Tedarikçiler",
    locations: "Konumlar",
    alerts: "Uyarılar",
    orders: "Satın alma",
    equipment: "Ekipman",
    reports: "Raporlar",
    users: "Kullanıcılar ve roller",
    audit: "Denetim kaydı",
    profile: "Profilim",
  },
};

const descriptions: Record<Lang, Record<Page, [string, string]>> = {
  en: {
    dashboard: ["Dashboard", "Overview of your laboratory inventory."],
    stock: ["Stock overview", "Every item, lot and location. One reliable view."],
    receive: ["Goods receipt", "Receive a new lot or add stock to an existing one."],
    issue: ["Issue stock", "Request stock for a run. Lots are selected by earliest expiry."],
    transfer: ["Transfer stock", "Move stock between storage locations."],
    dispose: ["Dispose stock", "Remove expired, damaged or contaminated stock."],
    history: ["Transaction history", "A complete, read-only record of stock movements."],
    items: ["Item catalogue", "Manage reagents, chemicals, consumables and their stock rules."],
    lots: ["Lot catalogue", "Review all registered lots and their current status."],
    categories: ["Categories", "Organise catalogue items into laboratory groups."],
    suppliers: ["Suppliers", "Contacts, lead times and agreed item prices."],
    locations: ["Storage locations", "Rooms, freezers, fridges, cabinets and shelves."],
    alerts: ["Alerts", "Review exceptions and keep your inventory on track."],
    orders: ["Purchase orders", "Plan, review and approve laboratory purchases."],
    equipment: ["Equipment & maintenance", "Laboratory equipment and its service records."],
    reports: ["Reports", "Operational inventory reports straight from the database views."],
    users: ["Users & roles", "Manage access to your laboratory workspace."],
    audit: ["Audit log", "An immutable record of changes. Sensitive values are excluded."],
    profile: ["My profile", "Your account details and password."],
  },
  tr: {
    dashboard: ["Gösterge paneli", "Laboratuvar envanterinizin genel görünümü."],
    stock: ["Stok görünümü", "Tüm ürün, lot ve konumlar tek güvenilir görünümde."],
    receive: ["Mal kabul", "Yeni lot ekleyin veya mevcut stoğu artırın."],
    issue: ["Stok çıkışı", "Kullanım talebi oluşturun; lotlar FEFO ile seçilsin."],
    transfer: ["Stok transferi", "Stoğu depolama konumları arasında taşıyın."],
    dispose: ["Stok imhası", "Süresi dolmuş, hasarlı veya kontamine stoğu kaldırın."],
    history: ["İşlem geçmişi", "Tüm stok hareketlerinin salt okunur kaydı."],
    items: ["Ürün kataloğu", "Reaktif, kimyasal, sarf ve stok kurallarını yönetin."],
    lots: ["Lot kataloğu", "Kayıtlı lotları ve güncel durumlarını inceleyin."],
    categories: ["Kategoriler", "Katalog ürünlerini laboratuvar gruplarına ayırın."],
    suppliers: ["Tedarikçiler", "İletişim, teslim süreleri ve anlaşmalı fiyatlar."],
    locations: ["Depolama konumları", "Oda, dondurucu, buzdolabı, dolap ve raflar."],
    alerts: ["Uyarılar", "İstisnaları inceleyin, envanteri kontrol altında tutun."],
    orders: ["Satın alma siparişleri", "Laboratuvar alımlarını planlayın, inceleyin ve onaylayın."],
    equipment: ["Ekipman ve bakım", "Laboratuvar ekipmanı ve servis kayıtları."],
    reports: ["Raporlar", "Doğrudan veritabanı view'larından envanter raporları."],
    users: ["Kullanıcılar ve roller", "Laboratuvar çalışma alanı erişimini yönetin."],
    audit: ["Denetim kaydı", "Değişikliklerin değiştirilemez kaydı. Hassas değerler hariç tutulur."],
    profile: ["Profilim", "Hesap bilgileriniz ve parolanız."],
  },
};

// ------------------------------------------------------------------ sidebar
function Sidebar({ page, go, lang, me, badge }: { page: Page; go: (p: Page) => void; lang: Lang; me: Me; badge: number }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const groups: [string, string, Page[]][] = [
    ["OVERVIEW", "GENEL BAKIŞ", ["dashboard", "stock"]],
    ["STOCK OPERATIONS", "STOK İŞLEMLERİ", ["receive", "issue", "transfer", "dispose", "history"]],
    ["CATALOGUE", "KATALOG", ["items", "lots", "categories", "suppliers", "locations"]],
    ["WORKSPACE", "ÇALIŞMA ALANI", ["alerts", "orders", "equipment", "reports"]],
    ["ADMINISTRATION", "YÖNETİM", ["users", "audit"]],
  ];
  const open = (p: Page) => {
    go(p);
    setMobileOpen(false);
  };
  return (
    <>
      <button className={`mobile-menu-button ${mobileOpen ? "open" : ""}`} onClick={() => setMobileOpen((o) => !o)} aria-label="Menu">
        {mobileOpen ? "×" : "☰"}
      </button>
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="brand-lockup">
          <img src="/assets/reagentry-logo.svg" alt="" />
          <div className="brand">reagentry</div>
        </div>
        <div className="brand-sub">MOLECULAR DIAGNOSTICS</div>
        {groups.map(([en, tr, pages], gi) => {
          const visible = pages.filter((p) => can(me, p));
          if (!visible.length) return null;
          return (
            <div className={`nav-group ${gi > 1 ? "secondary-nav" : ""}`} key={en}>
              <p>{l(lang, en, tr)}</p>
              {visible.map((key) => {
                const active = key === page;
                return (
                  <button key={key} className={`nav-item ${active ? "active" : ""}`} onClick={() => open(key)}>
                    <img src={active ? icons[`${key}Active`] || icons[key] : icons[key]} alt="" />
                    <span>{labels[lang][key]}</span>
                    {key === "alerts" && badge > 0 && <b>{badge}</b>}
                  </button>
                );
              })}
            </div>
          );
        })}
        <div className="lab-footer">
          <strong>{l(lang, "Central laboratory", "Merkez laboratuvar")}</strong>
          <span>cme301_lab · PostgreSQL</span>
        </div>
      </aside>
      {mobileOpen && <button className="menu-backdrop" onClick={() => setMobileOpen(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ top bar
function Topbar({
  page,
  lang,
  setLang,
  theme,
  setTheme,
  go,
  signOut,
  me,
  badge,
  onSearch,
}: {
  page: Page;
  lang: Lang;
  setLang: (lang: Lang) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  go: (page: Page) => void;
  signOut: () => void;
  me: Me;
  badge: number;
  onSearch: (q: string) => void;
}) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [q, setQ] = useState("");
  const menu = (p: Page, title: string, sub: string) =>
    can(me, p) && (
      <button
        onClick={() => {
          go(p);
          setAccountOpen(false);
        }}
      >
        <strong>{title}</strong>
        <span>{sub}</span>
      </button>
    );
  return (
    <header className="topbar">
      <span className="top-title">{labels[lang][page]}</span>
      <form
        className="global-search"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch(q);
        }}
      >
        <img src={icons.search} alt="" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={l(lang, "Search catalogue no., item or lot...", "Katalog no., ürün veya lot ara...")} />
        <kbd>↵</kbd>
      </form>
      <div className="language-switch" aria-label="Language">
        <button className={lang === "tr" ? "active" : ""} onClick={() => setLang("tr")}>
          TR
        </button>
        <button className={lang === "en" ? "active" : ""} onClick={() => setLang("en")}>
          EN
        </button>
      </div>
      <button className="theme-toggle" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={l(lang, "Change theme", "Temayı değiştir")}>
        <i aria-hidden="true" />
        <span>{theme === "light" ? l(lang, "Dark", "Koyu") : l(lang, "Light", "Açık")}</span>
      </button>
      <div className="account">
        <button className="alert-bell" onClick={() => go("alerts")} aria-label={l(lang, "Open alerts", "Açık uyarılar")}>
          <img src={icons.alerts} alt="" />
          {badge > 0 && <b>{badge}</b>}
        </button>
        <button className={`account-summary ${accountOpen ? "open" : ""}`} onClick={() => setAccountOpen((o) => !o)} aria-expanded={accountOpen}>
          <span className="account-avatar">{initials(me.fullName)}</span>
          <span className="account-copy">
            <strong>{me.fullName}</strong>
            <small>{roleLabel(lang, me.roleId)}</small>
          </span>
          <i>⌄</i>
        </button>
        {accountOpen && (
          <>
            <button className="account-popover-backdrop" onClick={() => setAccountOpen(false)} aria-label="Close" />
            <div className="account-menu">
              <div className="account-menu-head">
                <span className="account-avatar">{initials(me.fullName)}</span>
                <div>
                  <strong>{me.fullName}</strong>
                  <span>{me.email ?? me.username}</span>
                </div>
              </div>
              <hr />
              {menu("profile", l(lang, "My profile", "Profilim"), l(lang, "Personal details and access", "Kişisel bilgiler ve erişim"))}
              {menu("profile", l(lang, "Change password", "Parola değiştir"), l(lang, "Update account security", "Hesap güvenliğini güncelle"))}
              {(can(me, "users") || can(me, "audit")) && <div className="account-menu-label">{l(lang, "ADMINISTRATION", "YÖNETİM")}</div>}
              {menu("users", l(lang, "Users & roles", "Kullanıcılar ve roller"), l(lang, "Manage workspace access", "Çalışma alanı erişimini yönet"))}
              {menu("audit", l(lang, "Audit log", "Denetim kaydı"), l(lang, "Review system changes", "Sistem değişikliklerini incele"))}
              <hr />
              <button className="signout" onClick={signOut}>
                <strong>{l(lang, "Sign out", "Çıkış yap")}</strong>
                <span>{l(lang, "End this secure session", "Güvenli oturumu sonlandır")}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ sign-in
function SignIn({
  onSignIn,
  theme,
  setTheme,
  lang,
  setLang,
  notice,
}: {
  onSignIn: (me: Me) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lang: Lang;
  setLang: (lang: Lang) => void;
  notice: string;
}) {
  const [show, setShow] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className="signin">
      <button className="theme-toggle signin-theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")} type="button">
        <i aria-hidden="true" />
        <span>{theme === "light" ? l(lang, "Dark theme", "Koyu tema") : l(lang, "Light theme", "Açık tema")}</span>
      </button>
      <div className="language-switch signin-language">
        <button className={lang === "tr" ? "active" : ""} onClick={() => setLang("tr")}>
          TR
        </button>
        <button className={lang === "en" ? "active" : ""} onClick={() => setLang("en")}>
          EN
        </button>
      </div>
      <section className="brand-panel">
        <div className="signin-logo">
          <img src="/assets/reagentry-logo.svg" alt="" />
          <span>reagentry</span>
        </div>
        <div className="hero-copy">
          <span>{l(lang, "LABORATORY INVENTORY, IN ORDER", "LABORATUVAR ENVANTERİ, DÜZEN İÇİNDE")}</span>
          <h1>
            {l(lang, "Confidence in", "Her reaksiyonda")}
            <br />
            {l(lang, "every reaction.", "güven.")}
          </h1>
          <p>
            {l(lang, "From the first receipt to the last microlitre.", "İlk kabulden son mikrolitreye kadar.")}
            <br />
            {l(lang, "Know what you have, where it is, and when to use it.", "Neye sahip olduğunuzu, nerede olduğunu ve ne zaman kullanacağınızı bilin.")}
          </p>
          <hr />
          {[
            ["01", l(lang, "Trace every lot", "Her lotu izleyin"), l(lang, "A complete chain of custody.", "Eksiksiz bir gözetim zinciri.")],
            ["02", l(lang, "Use the right stock first", "Doğru stoğu önce kullanın"), l(lang, "Expiry-led allocation with FEFO.", "FEFO ile son kullanma odaklı dağılım.")],
            ["03", l(lang, "Stay one step ahead", "Bir adım önde olun"), l(lang, "Actionable alerts, not surprises.", "Sürprizler değil, eyleme dönük uyarılar.")],
          ].map((x) => (
            <div className="benefit" key={x[0]}>
              <b>{x[0]}</b>
              <div>
                <strong>{x[1]}</strong>
                <span>{x[2]}</span>
              </div>
            </div>
          ))}
        </div>
        <small>{l(lang, "BUILT FOR MOLECULAR DIAGNOSTICS", "MOLEKÜLER TANI İÇİN GELİŞTİRİLDİ")}</small>
      </section>
      <form
        className="signin-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            onSignIn(await api<Me>("/login", { username, password }));
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <span>{l(lang, "Central laboratory", "Merkez laboratuvar")}</span>
        <h2>{l(lang, "Welcome back", "Tekrar hoş geldiniz")}</h2>
        <p>{l(lang, "Sign in to your laboratory workspace.", "Laboratuvar çalışma alanınıza giriş yapın.")}</p>
        {notice && (
          <div className="notice warning">
            <strong>{notice}</strong>
          </div>
        )}
        <ErrorNotice error={error} lang={lang} />
        <Field label={l(lang, "Username", "Kullanıcı adı")}>
          <input autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label={l(lang, "Password", "Parola")}>
          <div className="password">
            <input autoComplete="current-password" required type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={() => setShow(!show)}>
              {show ? l(lang, "Hide", "Gizle") : l(lang, "Show", "Göster")}
            </button>
          </div>
        </Field>
        <Button type="submit" disabled={busy}>
          {busy ? l(lang, "Signing in…", "Giriş yapılıyor…") : `${l(lang, "Sign in", "Giriş yap")} →`}
        </Button>
        <p>
          {l(lang, "Access is managed by your laboratory administrator.", "Erişim, laboratuvar yöneticiniz tarafından yönetilir.")}
          <br />
          {l(lang, "Accounts lock after 5 failed sign-ins.", "Hesaplar 5 hatalı girişten sonra kilitlenir.")}
        </p>
        <hr />
        <b>{l(lang, "Secure workspace", "Güvenli çalışma alanı")}</b>
        <p>{l(lang, "Authorised laboratory personnel only.", "Yalnızca yetkili laboratuvar personeli.")}</p>
        <small>{l(lang, "Reagentry / Laboratory inventory system", "Reagentry / Laboratuvar envanter sistemi")}</small>
      </form>
    </main>
  );
}

// ------------------------------------------------------------------ app
export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState<Page>("dashboard");
  const [pageKey, setPageKey] = useState(0);
  const [badge, setBadge] = useState(0);
  const [search, setSearch] = useState("");
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem("reagentry-lang") === "en" ? "en" : "tr";
    } catch {
      return "tr";
    }
  });
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem("reagentry-theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      /* storage unavailable */
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("reagentry-theme", theme);
      localStorage.setItem("reagentry-lang", lang);
    } catch {
      /* storage unavailable */
    }
  }, [theme, lang]);
  useEffect(() => {
    api<Me>("/me")
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setChecking(false));
    const onSession = (e: Event) => {
      setMe(null);
      if ((e as CustomEvent).detail === "SESSION_EXPIRED")
        setNotice(l(lang, "Your session expired. Please sign in again.", "Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın."));
    };
    window.addEventListener("rg-session", onSession);
    return () => window.removeEventListener("rg-session", onSession);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const refreshBadge = useCallback(() => {
    api<{ open: number }>("/alerts/count")
      .then((r) => setBadge(r.open))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!me) return;
    refreshBadge();
    const t = setInterval(refreshBadge, 60_000);
    return () => clearInterval(t);
  }, [me, refreshBadge]);
  const go = useCallback((next: Page) => {
    setPage(next);
    setPageKey((k) => k + 1); // re-mount so the page reloads its data
    window.scrollTo(0, 0);
  }, []);
  const ctx = useMemo(() => (me ? { me, lang, go, refreshBadge, search } : null), [me, lang, go, refreshBadge, search]);

  if (checking) return null;
  if (!me || !ctx)
    return (
      <SignIn
        onSignIn={(u) => {
          setMe(u);
          setNotice("");
          setPage("dashboard");
        }}
        theme={theme}
        setTheme={setTheme}
        lang={lang}
        setLang={setLang}
        notice={notice}
      />
    );

  const allowed = ACCESS[page].includes(me.roleId) ? page : "dashboard";
  const screens: Record<Page, () => ReactNode> = {
    dashboard: () => <Dashboard />,
    stock: () => <Stock />,
    receive: () => <Receive />,
    issue: () => <Issue />,
    transfer: () => <Transfer />,
    dispose: () => <Dispose />,
    history: () => <History />,
    items: () => <Items />,
    lots: () => <Lots />,
    categories: () => <Categories />,
    suppliers: () => <Suppliers />,
    locations: () => <Locations />,
    alerts: () => <Alerts />,
    orders: () => <Orders />,
    equipment: () => <EquipmentPage />,
    reports: () => <Reports />,
    users: () => <UsersRoles />,
    audit: () => <AuditLog />,
    profile: () => <Profile />,
  };
  const section = ["items", "lots", "categories", "suppliers", "locations"].includes(allowed)
    ? l(lang, "CATALOGUE", "KATALOG")
    : ["users", "audit"].includes(allowed)
      ? l(lang, "ADMINISTRATION", "YÖNETİM")
      : l(lang, "WORKSPACE", "ÇALIŞMA ALANI");
  return (
    <Ctx.Provider value={ctx}>
      <div className="app-shell">
        <Sidebar page={allowed} go={go} lang={lang} me={me} badge={badge} />
        <Topbar
          page={allowed}
          lang={lang}
          setLang={setLang}
          theme={theme}
          setTheme={setTheme}
          go={go}
          me={me}
          badge={badge}
          onSearch={(q) => {
            setSearch(q);
            go("stock");
          }}
          signOut={() => {
            api("/logout", {}).finally(() => {
              setMe(null);
              setPage("dashboard");
            });
          }}
        />
        <main className="content">
          <div className="page-heading">
            <span>
              {section} / {labels[lang][allowed].toUpperCase()}
            </span>
            <h1>{descriptions[lang][allowed][0]}</h1>
            <p>{descriptions[lang][allowed][1]}</p>
          </div>
          <div key={pageKey}>{screens[allowed]()}</div>
          <footer>
            <span>{l(lang, "Central laboratory　/　Secure workspace", "Merkez laboratuvar　/　Güvenli çalışma alanı")}</span>
            <span>
              {new Date().toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "2-digit", month: "short", year: "numeric" })}　·
              {l(lang, "All times local", "Yerel saat")}
            </span>
          </footer>
        </main>
      </div>
    </Ctx.Provider>
  );
}
