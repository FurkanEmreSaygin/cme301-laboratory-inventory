// Reagentry API server. Start with start.ps1 (it asks for the database password; nothing is stored).
// Connects as the limited login reagentry_app, never as the database owner.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  AppError,
  ROLE_NAME,
  asUser,
  hashPassword,
  locationPaths,
  pool,
  tempPassword,
  tryRows,
  userById,
  userNames,
  verifyPassword,
} from "./db.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const LOCK_AFTER = 5; // failed sign-ins before an account is locked
const IDLE_MINUTES = 30; // session idle timeout
const ALERT_REFRESH_MINUTES = 60; // expiry alerts must appear even when no stock moves

const app = express();
app.use(express.json({ limit: "200kb" }));

// ---------------------------------------------------------------- sessions (in memory, cookie rg_sid)
const sessions = new Map();
const readCookie = (req, name) =>
  (req.headers.cookie || "")
    .split(";")
    .map((p) => p.trim().split("="))
    .find(([k]) => k === name)?.[1];

function requireUser(req, _res, next) {
  const sid = readCookie(req, "rg_sid");
  const s = sid && sessions.get(sid);
  if (!s) return next(new AppError(401, "NO_SESSION", "Not signed in"));
  if (Date.now() - s.last > IDLE_MINUTES * 60_000) {
    sessions.delete(sid);
    return next(new AppError(401, "SESSION_EXPIRED", "Session expired"));
  }
  s.last = Date.now();
  req.user = s;
  next();
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const run = (req, fn, opts) => asUser(req.user.userId, fn, opts);
const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
const txt = (v) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());

// ---------------------------------------------------------------- auth
app.post(
  "/api/login",
  wrap(async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) throw new AppError(400, "LOGIN_REQUIRED", "Username and password are required");
    const { rows } = await pool.query("SELECT * FROM lab.fn_auth_lookup($1)", [String(username).trim()]);
    const u = rows[0];
    if (!u) throw new AppError(401, "BAD_CREDENTIALS", "Wrong username or password");
    if (!u.is_active) throw new AppError(403, "ACCOUNT_INACTIVE", "This account is inactive");
    // The attempt is counted first (and cleared on success), so parallel guesses cannot slip past the lock.
    const attempt = (await pool.query("SELECT lab.fn_auth_attempt($1, $2) AS n", [u.user_id, LOCK_AFTER])).rows[0].n;
    if (attempt === null) throw new AppError(423, "ACCOUNT_LOCKED", "This account is locked");
    if (!verifyPassword(String(password), u.password_hash)) {
      const left = LOCK_AFTER - attempt;
      if (left <= 0) throw new AppError(423, "ACCOUNT_LOCKED", "This account is now locked");
      throw new AppError(401, "BAD_CREDENTIALS", `Wrong username or password (${left} attempts left)`);
    }
    await pool.query("SELECT lab.fn_auth_success($1)", [u.user_id]);
    const sid = crypto.randomBytes(24).toString("base64url");
    sessions.set(sid, { userId: u.user_id, last: Date.now() });
    res.setHeader("Set-Cookie", `rg_sid=${sid}; HttpOnly; SameSite=Lax; Path=/`);
    res.json(profileOf(u));
  }),
);

app.post("/api/logout", (req, res) => {
  const sid = readCookie(req, "rg_sid");
  if (sid) sessions.delete(sid);
  res.setHeader("Set-Cookie", "rg_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
  res.json({ ok: true });
});

const profileOf = (u) => ({
  id: u.user_id,
  username: u.username,
  fullName: u.full_name,
  email: u.email,
  roleId: u.role_id,
  role: ROLE_NAME[u.role_id],
});

app.use("/api", requireUser);

app.get(
  "/api/me",
  wrap(async (req, res) => {
    const u = await run(req, (c) => userById(c, req.user.userId), { elevated: true });
    res.json(profileOf(u));
  }),
);

app.post(
  "/api/me/password",
  wrap(async (req, res) => {
    const { current, next } = req.body || {};
    if (!next || String(next).length < 12) throw new AppError(422, "WEAK_PASSWORD", "Use at least 12 characters");
    await run(
      req,
      async (c) => {
        const me = await userById(c, req.user.userId);
        if (!verifyPassword(String(current || ""), me.password_hash))
          throw new AppError(422, "WRONG_PASSWORD", "Current password is wrong");
        await c.query("SELECT fn_set_own_password($1, $2)", [req.user.userId, hashPassword(String(next))]);
      },
      { elevated: true },
    );
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- shared lookups
app.get(
  "/api/lookups",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const items = (
          await c.query(`SELECT i.item_id, i.catalog_no, i.name, i.item_type, i.unit, i.min_stock, i.storage_temp_c,
                                i.is_active, i.category_id, c.name AS category
                           FROM item i JOIN category c USING (category_id) ORDER BY i.catalog_no`)
        ).rows;
        const categories = (await c.query("SELECT category_id, name FROM category ORDER BY name")).rows;
        const suppliers = await tryRows(c, "SELECT supplier_id, name FROM supplier ORDER BY name");
        const loc = await locationPaths(c);
        const locations = loc.rows.map((r) => ({ ...r, path: loc.path(r.location_id) }));
        return { items, categories, suppliers, locations };
      }),
    );
  }),
);

app.get(
  "/api/alerts/count",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => (await c.query("SELECT count(*)::int AS open FROM alert WHERE status='OPEN'")).rows[0]),
    );
  }),
);

// ---------------------------------------------------------------- movements helper
async function movements(c, { type = null, limit = 200, lotId = null } = {}) {
  const rows = await tryRows(
    c,
    `SELECT t.txn_id, t.txn_type, t.quantity, t.txn_time, t.reason, t.user_id, t.location_id, t.to_location_id,
            l.lot_no, i.name AS item_name, i.catalog_no, i.unit
       FROM stock_transaction t JOIN lot l USING (lot_id) JOIN item i ON i.item_id = l.item_id
      WHERE ($1::text IS NULL OR t.txn_type = $1) AND ($3::int IS NULL OR t.lot_id = $3)
      ORDER BY t.txn_time DESC, t.txn_id DESC LIMIT $2`,
    [type, limit, lotId],
  );
  if (!rows) return null;
  const loc = await locationPaths(c);
  const names = await userNames(c);
  return rows.map((r) => ({
    ...r,
    from: loc.path(r.location_id),
    to: r.to_location_id ? loc.path(r.to_location_id) : null,
    user: names ? (names.get(r.user_id) ?? `#${r.user_id}`) : `#${r.user_id}`,
  }));
}

// ---------------------------------------------------------------- dashboard
app.get(
  "/api/dashboard",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const alerts = (
          await c.query("SELECT alert_type, count(*)::int AS n FROM alert WHERE status='OPEN' GROUP BY alert_type")
        ).rows;
        const expiring = (
          await c.query(`SELECT v.*, i.unit FROM v_expiring_lots v JOIN item i USING (catalog_no)
                          ORDER BY v.days_left, v.lot_no`)
        ).rows;
        const low = (
          await c.query(`SELECT v.*, i.unit FROM v_low_stock v JOIN item i USING (item_id)
                          ORDER BY v.on_hand / NULLIF(v.min_stock, 0), v.name`)
        ).rows;
        const expired = (await c.query("SELECT count(*)::int AS n FROM v_expired_lots")).rows[0].n;
        const recent = await movements(c, { limit: 5 });
        const today = await tryRows(
          c,
          "SELECT count(*)::int AS n FROM stock_transaction WHERE txn_time >= current_date",
        );
        // Chart data. Counts, not quantities: units differ (mL, kit, box) and cannot be added up.
        const movementsByDay = await tryRows(
          c,
          `SELECT to_char(d, 'YYYY-MM-DD') AS day, t.txn_type, count(t.txn_id)::int AS n
             FROM generate_series(current_date - 29, current_date, interval '1 day') d
             LEFT JOIN stock_transaction t ON t.txn_time >= d AND t.txn_time < d + interval '1 day'
            GROUP BY d, t.txn_type ORDER BY d`,
        );
        const expiryBuckets = (
          await c.query(
            `SELECT CASE WHEN expiry_date < current_date THEN 'expired'
                         WHEN expiry_date <= current_date + 30 THEN 'd30'
                         WHEN expiry_date <= current_date + 90 THEN 'd90'
                         WHEN expiry_date <= current_date + 365 THEN 'd365'
                         ELSE 'later' END AS bucket, count(*)::int AS n
               FROM v_stock_by_location GROUP BY 1`,
          )
        ).rows;
        const byCategory = (
          await c.query(
            `SELECT c.name, count(i.item_id) FILTER (WHERE i.is_active)::int AS items
               FROM category c LEFT JOIN item i USING (category_id) GROUP BY c.name ORDER BY 2 DESC, 1`,
          )
        ).rows;
        const byType = (
          await c.query(
            `SELECT t.item_type, count(i.item_id) FILTER (WHERE i.is_active)::int AS items
               FROM (VALUES ('REAGENT'), ('CHEMICAL'), ('CONSUMABLE')) t(item_type)
               LEFT JOIN item i USING (item_type) GROUP BY t.item_type`,
          )
        ).rows;
        return {
          alerts, expiring, low, expired, recent, today: today ? today[0].n : null,
          charts: { movementsByDay, expiryBuckets, byCategory, byType },
        };
      }),
    );
  }),
);

// ---------------------------------------------------------------- stock
app.get(
  "/api/stock",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(`SELECT v.catalog_no, v.item_name, v.lot_no, v.expiry_date, v.location, v.quantity, v.unit,
                                (v.expiry_date - current_date) AS days_left, i.item_type, c.name AS category
                           FROM v_stock_by_location v JOIN item i USING (catalog_no) JOIN category c USING (category_id)
                          ORDER BY v.item_name, v.expiry_date, v.lot_no`)
        ).rows;
        const loc = await locationPaths(c);
        const byName = new Map();
        for (const r of loc.rows) byName.set(r.name, byName.has(r.name) ? null : r.location_id);
        return rows.map((r) => ({
          ...r,
          location_path: byName.get(r.location) ? loc.path(byName.get(r.location)) : r.location,
        }));
      }),
    );
  }),
);

app.get(
  "/api/positions",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(`SELECT s.lot_id, s.location_id, s.quantity, l.lot_no, l.expiry_date,
                                (l.expiry_date < current_date) AS expired, i.item_id, i.name AS item_name, i.catalog_no,
                                i.unit, i.storage_temp_c
                           FROM stock s JOIN lot l USING (lot_id) JOIN item i ON i.item_id = l.item_id
                          WHERE s.quantity > 0 ORDER BY i.name, l.expiry_date, l.lot_no, s.location_id`)
        ).rows;
        const loc = await locationPaths(c);
        return rows.map((r) => ({
          ...r,
          location: loc.path(r.location_id),
          location_temp: loc.byId.get(r.location_id)?.temp_celsius ?? null,
        }));
      }),
    );
  }),
);

app.post(
  "/api/receive",
  wrap(async (req, res) => {
    const b = req.body || {};
    res.json(
      await run(req, async (c) => {
        await c.query("CALL lab.sp_receive_stock($1, $2, $3, $4::date, $5, $6, $7)", [
          num(b.itemId),
          txt(b.lotNo),
          num(b.supplierId),
          txt(b.expiry),
          num(b.qty),
          num(b.locationId),
          req.user.userId,
        ]);
        const lot = (
          await c.query(
            `SELECT l.lot_id, l.lot_no, sum(s.quantity) AS lot_total
               FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id=$1 AND l.lot_no=$2 GROUP BY l.lot_id, l.lot_no`,
            [num(b.itemId), txt(b.lotNo)],
          )
        ).rows[0];
        return { ok: true, lot };
      }),
    );
  }),
);

/** Read-only FEFO preview with the same ordering as sp_issue_stock (expiry_date, lot_id, location_id). */
async function fefoPreview(c, itemId, qty) {
  const item = (
    await c.query("SELECT item_id, catalog_no, name, unit, min_stock, is_active FROM item WHERE item_id=$1", [itemId])
  ).rows[0];
  if (!item) throw new AppError(404, "23503", "Unknown item");
  const { rows } = await c.query(
    `SELECT s.lot_id, s.location_id, s.quantity, l.lot_no, l.expiry_date, (l.expiry_date < current_date) AS expired
       FROM stock s JOIN lot l USING (lot_id)
      WHERE l.item_id = $1 AND s.quantity > 0
      ORDER BY (l.expiry_date < current_date), l.expiry_date, l.lot_id, s.location_id`,
    [itemId],
  );
  const loc = await locationPaths(c);
  let left = qty;
  const lines = rows.map((r) => {
    const take = r.expired || left <= 0 ? 0 : Math.min(left, r.quantity);
    left = Math.round((left - take) * 100) / 100;
    return { ...r, location: loc.path(r.location_id), take, remaining: Math.round((r.quantity - take) * 100) / 100 };
  });
  const available = lines.filter((r) => !r.expired).reduce((a, r) => a + r.quantity, 0);
  const excluded = lines.filter((r) => r.expired).reduce((a, r) => a + r.quantity, 0);
  return { item, lines, available, excluded, shortage: Math.max(0, Math.round(left * 100) / 100) };
}

app.get(
  "/api/issue/preview",
  wrap(async (req, res) => {
    const itemId = num(req.query.itemId);
    const qty = num(req.query.qty) ?? 0;
    res.json(await run(req, (c) => fefoPreview(c, itemId, qty)));
  }),
);

app.post(
  "/api/issue",
  wrap(async (req, res) => {
    const b = req.body || {};
    res.json(
      await run(req, async (c) => {
        const before = (await c.query("SELECT COALESCE(max(txn_id), 0) AS m FROM stock_transaction")).rows[0].m;
        await c.query("CALL lab.sp_issue_stock($1, $2, $3, $4)", [num(b.itemId), num(b.qty), req.user.userId, txt(b.reason)]);
        const loc = await locationPaths(c);
        const txns = (
          await c.query(
            `SELECT t.txn_id, t.quantity, t.location_id, t.txn_time, l.lot_no
               FROM stock_transaction t JOIN lot l USING (lot_id)
              WHERE t.txn_id > $1 AND t.user_id = $2 AND t.txn_type = 'ISSUE' ORDER BY t.txn_id`,
            [before, req.user.userId],
          )
        ).rows.map((t) => ({ ...t, location: loc.path(t.location_id) }));
        const after = await fefoPreview(c, num(b.itemId), 0);
        const lowAlert = (
          await c.query("SELECT 1 FROM alert WHERE alert_type='LOW_STOCK' AND item_id=$1 AND status='OPEN'", [num(b.itemId)])
        ).rows.length > 0;
        return { txns, remaining: after.available, minStock: after.item.min_stock, unit: after.item.unit, lowAlert };
      }),
    );
  }),
);

app.post(
  "/api/transfer",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query("CALL lab.sp_transfer_stock($1, $2, $3, $4, $5, $6)", [
        num(b.lotId),
        num(b.from),
        num(b.to),
        num(b.qty),
        req.user.userId,
        txt(b.reason),
      ]),
    );
    res.json({ ok: true });
  }),
);

app.post(
  "/api/dispose",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query("CALL lab.sp_dispose_stock($1, $2, $3, $4, $5)", [
        num(b.lotId),
        num(b.locationId),
        num(b.qty),
        req.user.userId,
        txt(b.reason),
      ]),
    );
    res.json({ ok: true });
  }),
);

app.get(
  "/api/history",
  wrap(async (req, res) => {
    const rows = await run(req, (c) => movements(c, { type: txt(req.query.type), limit: 500 }));
    if (!rows) throw new AppError(403, "42501", "permission denied for table stock_transaction");
    res.json(rows);
  }),
);

// ---------------------------------------------------------------- alerts
app.get(
  "/api/alerts",
  wrap(async (req, res) => {
    const status = txt(req.query.status) || "OPEN";
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(
            `SELECT a.alert_id, a.alert_type, a.status, a.message, a.created_at, a.resolved_at, a.resolved_by,
                    a.item_id, a.lot_id, COALESCE(i.name, li.name) AS item_name, COALESCE(i.unit, li.unit) AS unit,
                    i.min_stock, l.lot_no, l.expiry_date, (l.expiry_date - current_date) AS days_left
               FROM alert a LEFT JOIN item i ON i.item_id = a.item_id
               LEFT JOIN lot l ON l.lot_id = a.lot_id LEFT JOIN item li ON li.item_id = l.item_id
              WHERE a.status = $1 ORDER BY a.created_at DESC, a.alert_id DESC`,
            [status],
          )
        ).rows;
        const onHand = new Map(
          (await c.query("SELECT item_id, on_hand FROM v_low_stock")).rows.map((r) => [r.item_id, r.on_hand]),
        );
        const counts = (await c.query("SELECT status, count(*)::int AS n FROM alert GROUP BY status")).rows;
        return { rows: rows.map((r) => ({ ...r, on_hand: onHand.get(r.item_id) ?? null })), counts };
      }),
    );
  }),
);

app.post(
  "/api/alerts/:id/status",
  wrap(async (req, res) => {
    const status = req.body?.status;
    if (!["ACKNOWLEDGED", "RESOLVED"].includes(status)) throw new AppError(400, "22023", "Unknown status");
    await run(req, async (c) => {
      const r = await c.query(
        `UPDATE alert SET status = $2::varchar,
                resolved_by = CASE WHEN $2::varchar = 'RESOLVED' THEN $3::int ELSE resolved_by END,
                resolved_at = CASE WHEN $2::varchar = 'RESOLVED' THEN now() ELSE resolved_at END
          WHERE alert_id = $1 AND status <> 'RESOLVED'`,
        [num(req.params.id), status, req.user.userId],
      );
      if (!r.rowCount) throw new AppError(409, "P0001", "Alert is already resolved");
    });
    res.json({ ok: true });
  }),
);

app.post(
  "/api/alerts/refresh",
  wrap(async (req, res) => {
    await run(req, (c) => c.query("CALL lab.sp_refresh_alerts()"));
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- catalogue
app.get(
  "/api/items",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(`SELECT i.*, c.name AS category FROM item i JOIN category c USING (category_id) ORDER BY i.catalog_no`)
        ).rows;
        const totals = await tryRows(
          c,
          `SELECT l.item_id, sum(s.quantity) AS on_hand FROM stock s JOIN lot l USING (lot_id)
            WHERE l.expiry_date >= current_date GROUP BY l.item_id`,
        );
        const low = new Set((await c.query("SELECT item_id FROM v_low_stock")).rows.map((r) => r.item_id));
        const t = totals ? new Map(totals.map((r) => [r.item_id, r.on_hand])) : null;
        return rows.map((r) => ({ ...r, on_hand: t ? (t.get(r.item_id) ?? 0) : null, low: low.has(r.item_id) }));
      }),
    );
  }),
);

app.post(
  "/api/items",
  wrap(async (req, res) => {
    const b = req.body || {};
    const type = b.itemType;
    res.json(
      await run(req, async (c) =>
        (
          await c.query(
            `INSERT INTO item (catalog_no, barcode, name, item_type, category_id, unit, min_stock, reorder_qty,
                               storage_temp_c, cas_number, hazard_class, pack_size, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,0),$8,$9,$10,$11,$12,COALESCE($13,true)) RETURNING item_id`,
            [
              txt(b.catalogNo),
              txt(b.barcode),
              txt(b.name),
              type,
              num(b.categoryId),
              txt(b.unit),
              num(b.minStock),
              num(b.reorderQty),
              num(b.storageTemp),
              type === "CHEMICAL" ? txt(b.casNumber) : null,
              type === "CHEMICAL" ? txt(b.hazardClass) : null,
              type === "CONSUMABLE" ? num(b.packSize) : null,
              b.isActive,
            ],
          )
        ).rows[0],
      ),
    );
  }),
);

app.patch(
  "/api/items/:id",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query(
        `UPDATE item SET is_active = COALESCE($2, is_active), min_stock = COALESCE($3, min_stock),
                         reorder_qty = COALESCE($4, reorder_qty) WHERE item_id = $1`,
        [num(req.params.id), typeof b.isActive === "boolean" ? b.isActive : null, num(b.minStock), num(b.reorderQty)],
      ),
    );
    res.json({ ok: true });
  }),
);

app.get(
  "/api/lots",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(`SELECT l.*, i.name AS item_name, i.catalog_no, i.unit, (l.expiry_date - current_date) AS days_left
                           FROM lot l JOIN item i USING (item_id) ORDER BY l.expiry_date, l.lot_no`)
        ).rows;
        const qty = await tryRows(c, "SELECT lot_id, sum(quantity) AS qty FROM stock GROUP BY lot_id");
        const sup = await tryRows(c, "SELECT supplier_id, name FROM supplier");
        const q = qty ? new Map(qty.map((r) => [r.lot_id, r.qty])) : null;
        const s = sup ? new Map(sup.map((r) => [r.supplier_id, r.name])) : null;
        return rows.map((r) => ({
          ...r,
          quantity: q ? (q.get(r.lot_id) ?? 0) : null,
          supplier: r.supplier_id ? (s ? s.get(r.supplier_id) : `#${r.supplier_id}`) : null,
        }));
      }),
    );
  }),
);

app.get(
  "/api/lots/:id/timeline",
  wrap(async (req, res) => {
    res.json(await run(req, (c) => movements(c, { lotId: num(req.params.id), limit: 200 })));
  }),
);

app.get(
  "/api/categories",
  wrap(async (req, res) => {
    res.json(
      await run(
        req,
        async (c) =>
          (
            await c.query(`SELECT c.category_id, c.name, c.description, count(i.item_id)::int AS items
                             FROM category c LEFT JOIN item i USING (category_id) GROUP BY c.category_id ORDER BY c.name`)
          ).rows,
      ),
    );
  }),
);

app.post(
  "/api/categories",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query("INSERT INTO category (name, description) VALUES ($1, $2)", [txt(b.name), txt(b.description)]),
    );
    res.json({ ok: true });
  }),
);

app.get(
  "/api/suppliers",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (await c.query("SELECT * FROM supplier ORDER BY name")).rows;
        const lots = (await c.query("SELECT supplier_id, count(*)::int AS n FROM lot GROUP BY supplier_id")).rows;
        const prices = await tryRows(c, "SELECT supplier_id, count(*)::int AS n FROM item_supplier GROUP BY supplier_id");
        const L = new Map(lots.map((r) => [r.supplier_id, r.n]));
        const P = prices ? new Map(prices.map((r) => [r.supplier_id, r.n])) : null;
        return { rows: rows.map((r) => ({ ...r, lots: L.get(r.supplier_id) ?? 0, items: P ? (P.get(r.supplier_id) ?? 0) : null })), pricesVisible: !!prices };
      }),
    );
  }),
);

app.get(
  "/api/suppliers/:id/detail",
  wrap(async (req, res) => {
    const id = num(req.params.id);
    res.json(
      await run(req, async (c) => {
        const prices = await tryRows(
          c,
          `SELECT s.item_id, i.catalog_no, i.name, s.supplier_item_code, s.unit_price, s.currency
             FROM item_supplier s JOIN item i USING (item_id) WHERE s.supplier_id = $1 ORDER BY i.name`,
          [id],
        );
        const lots = (
          await c.query(
            `SELECT l.lot_no, i.name AS item_name, l.received_date, l.expiry_date FROM lot l JOIN item i USING (item_id)
              WHERE l.supplier_id = $1 ORDER BY l.received_date DESC`,
            [id],
          )
        ).rows;
        const orders = (
          await c.query("SELECT po_id, status, order_date, expected_date FROM purchase_order WHERE supplier_id=$1 ORDER BY po_id DESC", [id])
        ).rows;
        return { prices, lots, orders };
      }),
    );
  }),
);

app.post(
  "/api/suppliers",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query(
        "INSERT INTO supplier (name, contact_person, email, phone, lead_time_days) VALUES ($1,$2,$3,$4,COALESCE($5,7))",
        [txt(b.name), txt(b.contact), txt(b.email), txt(b.phone), num(b.leadTime)],
      ),
    );
    res.json({ ok: true });
  }),
);

app.put(
  "/api/suppliers/:id/prices/:itemId",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query(
        `INSERT INTO item_supplier (item_id, supplier_id, supplier_item_code, unit_price, currency)
         VALUES ($1, $2, $3, $4, COALESCE($5, 'TRY'))
         ON CONFLICT (item_id, supplier_id) DO UPDATE
           SET supplier_item_code = EXCLUDED.supplier_item_code, unit_price = EXCLUDED.unit_price, currency = EXCLUDED.currency`,
        [num(req.params.itemId), num(req.params.id), txt(b.code), num(b.price), txt(b.currency)],
      ),
    );
    res.json({ ok: true });
  }),
);

app.get(
  "/api/locations",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const loc = await locationPaths(c);
        const counts = await tryRows(
          c,
          "SELECT location_id, count(DISTINCT lot_id)::int AS lots, sum(quantity) AS qty FROM stock WHERE quantity > 0 GROUP BY location_id",
        );
        const C = counts ? new Map(counts.map((r) => [r.location_id, r])) : null;
        return loc.rows.map((r) => ({
          ...r,
          path: loc.path(r.location_id),
          lots: C ? (C.get(r.location_id)?.lots ?? 0) : null,
        }));
      }),
    );
  }),
);

app.post(
  "/api/locations",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query("INSERT INTO location (name, location_type, temp_celsius, parent_id) VALUES ($1,$2,$3,$4)", [
        txt(b.name),
        b.type,
        num(b.temp),
        num(b.parentId),
      ]),
    );
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- purchase orders
app.get(
  "/api/orders",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const rows = (
          await c.query(`SELECT p.*, s.name AS supplier FROM purchase_order p JOIN supplier s USING (supplier_id)
                          ORDER BY p.po_id DESC`)
        ).rows;
        const lines = (
          await c.query(`SELECT pl.*, i.name AS item_name, i.unit FROM po_line pl JOIN item i USING (item_id)
                          ORDER BY pl.po_id, pl.line_no`)
        ).rows;
        const names = await userNames(c);
        return rows.map((p) => {
          const ls = lines.filter((l) => l.po_id === p.po_id);
          return {
            ...p,
            lines: ls,
            total: ls.reduce((a, l) => a + l.quantity * l.unit_price, 0),
            created_name: names ? (names.get(p.created_by) ?? `#${p.created_by}`) : `#${p.created_by}`,
            approved_name: p.approved_by ? (names ? names.get(p.approved_by) : `#${p.approved_by}`) : null,
          };
        });
      }),
    );
  }),
);

app.post(
  "/api/orders",
  wrap(async (req, res) => {
    const b = req.body || {};
    const lines = Array.isArray(b.lines) ? b.lines : [];
    res.json(
      await run(req, async (c) => {
        const po = (
          await c.query(
            "INSERT INTO purchase_order (supplier_id, created_by, expected_date) VALUES ($1, $2, $3::date) RETURNING po_id",
            [num(b.supplierId), req.user.userId, txt(b.expectedDate)],
          )
        ).rows[0];
        let n = 0;
        for (const l of lines)
          await c.query("INSERT INTO po_line (po_id, line_no, item_id, quantity, unit_price) VALUES ($1,$2,$3,$4,$5)", [
            po.po_id,
            ++n,
            num(l.itemId),
            num(l.qty),
            num(l.unitPrice),
          ]);
        return po;
      }),
    );
  }),
);

const NEXT = { DRAFT: ["SUBMITTED", "CANCELLED"], SUBMITTED: ["APPROVED", "CANCELLED"], APPROVED: ["RECEIVED", "CANCELLED"] };
app.post(
  "/api/orders/:id/status",
  wrap(async (req, res) => {
    const status = req.body?.status;
    await run(req, async (c) => {
      const cur = (await c.query("SELECT status FROM purchase_order WHERE po_id=$1", [num(req.params.id)])).rows[0];
      if (!cur) throw new AppError(404, "23503", "Unknown purchase order");
      if (!(NEXT[cur.status] || []).includes(status))
        throw new AppError(422, "22023", `Cannot change ${cur.status} to ${status}`);
      // The old status is part of the condition: someone else may have changed the order meanwhile.
      const done = await c.query(
        `UPDATE purchase_order SET status = $2::varchar,
                approved_by = CASE WHEN $2::varchar = 'APPROVED' THEN $3::int ELSE approved_by END
          WHERE po_id = $1 AND status = $4`,
        [num(req.params.id), status, req.user.userId, cur.status],
      );
      if (!done.rowCount) throw new AppError(409, "P0001", "The order was changed by someone else; reload it");
    });
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- equipment
app.get(
  "/api/equipment",
  wrap(async (req, res) => {
    res.json(
      await run(req, async (c) => {
        const loc = await locationPaths(c);
        const rows = (await c.query("SELECT * FROM equipment ORDER BY name")).rows;
        const maint = (await c.query("SELECT * FROM maintenance ORDER BY due_date DESC")).rows;
        const names = await userNames(c);
        return rows.map((e) => ({
          ...e,
          location: e.location_id ? loc.path(e.location_id) : null,
          maintenance: maint
            .filter((m) => m.equipment_id === e.equipment_id)
            .map((m) => ({ ...m, performed_name: m.performed_by ? (names?.get(m.performed_by) ?? `#${m.performed_by}`) : null })),
        }));
      }),
    );
  }),
);

app.post(
  "/api/equipment",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query("INSERT INTO equipment (name, serial_no, location_id, purchase_date) VALUES ($1,$2,$3,$4::date)", [
        txt(b.name),
        txt(b.serial),
        num(b.locationId),
        txt(b.purchaseDate),
      ]),
    );
    res.json({ ok: true });
  }),
);

app.post(
  "/api/equipment/:id/maintenance",
  wrap(async (req, res) => {
    const b = req.body || {};
    const done = txt(b.doneDate);
    await run(req, (c) =>
      c.query(
        `INSERT INTO maintenance (equipment_id, maint_type, due_date, done_date, performed_by, notes)
         VALUES ($1, $2, $3::date, $4::date, $5, $6)`,
        [num(req.params.id), b.type, txt(b.dueDate), done, done ? req.user.userId : null, txt(b.notes)],
      ),
    );
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- reports
const REPORTS = {
  "low-stock": "SELECT catalog_no, name, on_hand, min_stock FROM v_low_stock ORDER BY name",
  expiring: "SELECT catalog_no, item_name, lot_no, expiry_date, days_left, quantity FROM v_expiring_lots ORDER BY days_left",
  expired: "SELECT catalog_no, item_name, lot_no, expiry_date, quantity FROM v_expired_lots ORDER BY expiry_date",
  reconciliation: `SELECT r.lot_id, l.lot_no, r.location_id, r.stock_qty, r.ledger_qty, r.difference
                     FROM v_stock_reconciliation r JOIN lot l USING (lot_id) ORDER BY abs(r.difference) DESC, r.lot_id`,
  "by-category": `SELECT c.name AS category, count(DISTINCT i.item_id)::int AS items, COALESCE(sum(s.quantity),0) AS units_in_stock
                    FROM category c LEFT JOIN item i USING (category_id) LEFT JOIN lot l ON l.item_id = i.item_id
                    LEFT JOIN stock s ON s.lot_id = l.lot_id GROUP BY c.name ORDER BY c.name`,
};
app.get(
  "/api/reports/:name",
  wrap(async (req, res) => {
    const sql = REPORTS[req.params.name];
    if (!sql) throw new AppError(404, "NOT_FOUND", "Unknown report");
    res.json(await run(req, async (c) => (await c.query(sql)).rows));
  }),
);

// ---------------------------------------------------------------- users (admin)
app.get(
  "/api/users",
  wrap(async (req, res) => {
    res.json(
      await run(
        req,
        async (c) =>
          (
            await c.query(`SELECT user_id, username, full_name, email, role_id, is_active, failed_logins, db_login, created_at
                             FROM app_user ORDER BY user_id`)
          ).rows,
      ),
    );
  }),
);

app.post(
  "/api/users",
  wrap(async (req, res) => {
    const b = req.body || {};
    const password = tempPassword();
    await run(req, (c) =>
      c.query(
        `INSERT INTO app_user (username, password_hash, full_name, email, role_id, is_active, db_login)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6, true), $7)`,
        [txt(b.username), hashPassword(password), txt(b.fullName), txt(b.email), num(b.roleId), b.isActive, txt(b.dbLogin)],
      ),
    );
    res.json({ ok: true, tempPassword: password });
  }),
);

app.patch(
  "/api/users/:id",
  wrap(async (req, res) => {
    const b = req.body || {};
    await run(req, (c) =>
      c.query(
        `UPDATE app_user SET full_name = COALESCE($2, full_name), email = COALESCE($3, email),
                role_id = COALESCE($4, role_id), is_active = COALESCE($5, is_active) WHERE user_id = $1`,
        [num(req.params.id), txt(b.fullName), txt(b.email), num(b.roleId), typeof b.isActive === "boolean" ? b.isActive : null],
      ),
    );
    res.json({ ok: true });
  }),
);

app.post(
  "/api/users/:id/unlock",
  wrap(async (req, res) => {
    await run(req, (c) => c.query("UPDATE app_user SET failed_logins = 0 WHERE user_id = $1", [num(req.params.id)]));
    res.json({ ok: true });
  }),
);

app.post(
  "/api/users/:id/reset-password",
  wrap(async (req, res) => {
    const password = tempPassword();
    await run(req, (c) =>
      c.query("UPDATE app_user SET password_hash = $2, failed_logins = 0 WHERE user_id = $1", [
        num(req.params.id),
        hashPassword(password),
      ]),
    );
    res.json({ ok: true, tempPassword: password });
  }),
);

// ---------------------------------------------------------------- audit log
app.get(
  "/api/audit",
  wrap(async (req, res) => {
    // Server-side paging: only one page of rows (and their JSON payloads) leaves the database.
    const pageSize = Math.min(200, Math.max(10, num(req.query.pageSize) || 50));
    const page = Math.max(1, num(req.query.page) || 1);
    const userId = txt(req.query.user) === "system" ? 0 : num(req.query.user);
    const filters = [txt(req.query.table), txt(req.query.action), userId];
    const where = `WHERE ($1::text IS NULL OR table_name = $1) AND ($2::text IS NULL OR action = $2)
                     AND ($3::int IS NULL OR ($3 = 0 AND user_id IS NULL) OR user_id = $3)`;
    res.json(
      await run(req, async (c) => {
        const total = (await c.query(`SELECT count(*)::int AS n FROM audit_log ${where}`, filters)).rows[0].n;
        const rows = (
          await c.query(
            `SELECT log_id, user_id, table_name, record_id, action, old_value, new_value, log_time FROM audit_log
              ${where} ORDER BY log_id DESC LIMIT $4 OFFSET $5`,
            [...filters, pageSize, (page - 1) * pageSize],
          )
        ).rows;
        // The audited table names are a fixed list (the audit triggers in 02_routines.sql), so no DISTINCT scan.
        const tables = [
          "alert", "app_user", "category", "equipment", "item", "item_supplier", "location", "lot",
          "maintenance", "po_line", "purchase_order", "role", "stock", "stock_transaction", "supplier",
        ];
        const names = await userNames(c);
        return {
          rows: rows.map((r) => ({ ...r, user: r.user_id ? (names?.get(r.user_id) ?? `#${r.user_id}`) : "system" })),
          tables,
          users: names ? [...names].map(([id, name]) => ({ id, name })) : [],
          total,
          page,
          pageSize,
        };
      }),
    );
  }),
);

// ---------------------------------------------------------------- errors and static files
app.use("/api", (_req, _res, next) => next(new AppError(404, "NOT_FOUND", "Unknown API path")));

const STATUS = {
  "42501": 403, "23505": 409, "23503": 409, "23514": 422, "23502": 422,
  "22023": 422, "22P02": 422, "22007": 422, "22008": 422, "P0001": 422,
};
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || STATUS[err.code] || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ code: err.code || "ERROR", message: err.message, constraint: err.constraint });
});

const dist = path.join(here, "..", "web", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// ---------------------------------------------------------------- start
try {
  const { rows } = await pool.query(
    `SELECT current_database() AS db, session_user AS login,
            to_regprocedure('lab.fn_auth_lookup(text)') IS NOT NULL AS installed
       FROM pg_database WHERE datname = current_database()`,
  );
  const info = rows[0];
  console.log(`Connected to ${info.db} as ${info.login}`);
  if (!info.installed)
    throw new Error("The database schema is older than this server. Reinstall it (lab_phase2/kur_database.bat).");
  if (info.login !== "reagentry_app") console.warn("WARNING: start the server with start.ps1 so it uses the limited login.");
} catch (e) {
  console.error("Cannot start:", e.message);
  process.exit(1);
}

// Expiry depends on the calendar, not on stock movements, so the full scan also runs on a timer.
const refreshAlerts = () =>
  pool.query("CALL lab.sp_refresh_alerts()").catch((e) => console.error("Alert refresh failed:", e.message));
await refreshAlerts();
setInterval(refreshAlerts, ALERT_REFRESH_MINUTES * 60_000).unref();
app.listen(PORT, () => console.log(`Reagentry is running at http://localhost:${PORT}`));
