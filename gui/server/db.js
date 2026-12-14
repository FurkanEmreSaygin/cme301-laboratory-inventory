// Database access for the Reagentry API.
// Connection model ("one application login"): the server connects as reagentry_app, a login that owns nothing
// and has no table rights of its own (NOINHERIT). Sign-in goes through the fn_auth_* functions. For every request it opens a transaction, checks the signed-in user with lab.fn_actor (which also
// records the user for the audit trigger) and then switches to that user's database role with SET LOCAL ROLE.
// From that point PostgreSQL itself enforces the GRANTs in 04_roles.sql; the server never re-implements them.
import crypto from "node:crypto";
import pg from "pg";

pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric -> number
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // bigint -> number
pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD' string (no time-zone shift)

export const pool = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || "reagentry_app",
  database: process.env.PGDATABASE || "cme301_lab",
  max: 10,
});

export const ROLE_DB = { 1: "lab_admin", 2: "lab_manager", 3: "lab_technician", 4: "lab_viewer" };
export const ROLE_NAME = { 1: "Admin", 2: "Lab Manager", 3: "Technician", 4: "Viewer" };

export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// The server login cannot read app_user, so statements that run before a role is taken are functions with EXECUTE granted to reagentry_app.
export async function userById(c, userId) {
  return (await c.query("SELECT * FROM lab.fn_auth_by_id($1)", [userId])).rows[0];
}

/**
 * Runs fn(client) in one transaction as the given user.
 * elevated = true takes no role (used only for the user's own profile and password, through fn_* functions),
 * but fn_actor still runs so the audit log records who made the change.
 */
export async function asUser(userId, fn, { elevated = false } = {}) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL search_path = lab, pg_catalog");
    const u = await userById(c, userId);
    if (!u) throw new AppError(401, "SESSION_EXPIRED", "User no longer exists");
    await c.query("SELECT lab.fn_actor($1)", [userId]); // raises 42501 for an inactive user
    if (!elevated) await c.query(`SET LOCAL ROLE ${ROLE_DB[u.role_id]}`);
    const result = await fn(c, u.role_id);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Runs a read that the current role may not be allowed to do. Returns null on 42501 instead of failing. */
export async function tryRows(c, sql, params = []) {
  await c.query("SAVEPOINT try_read");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT try_read");
    return r.rows;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT try_read");
    if (e.code === "42501") return null;
    throw e;
  }
}

/** Builds "Room / Freezer / Shelf" paths from the location hierarchy. */
export async function locationPaths(c) {
  const { rows } = await c.query(
    "SELECT location_id, name, location_type, temp_celsius, parent_id FROM location ORDER BY location_id",
  );
  const byId = new Map(rows.map((r) => [r.location_id, r]));
  const path = (id) => {
    const parts = [];
    let cur = byId.get(id);
    let guard = 0;
    while (cur && guard++ < 20) {
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : null;
    }
    return parts.join(" / ");
  };
  return { rows, byId, path };
}

/** Optional map user_id -> full_name; null when the role may not read app_user. */
export async function userNames(c) {
  const rows = await tryRows(c, "SELECT user_id, full_name FROM app_user");
  return rows ? new Map(rows.map((r) => [r.user_id, r.full_name])) : null;
}

// Passwords: scrypt with a random salt, stored as scrypt$<salt>$<hash>.
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || "").split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 32);
  const want = Buffer.from(hash, "hex");
  return want.length === test.length && crypto.timingSafeEqual(want, test);
}

export function tempPassword() {
  return "Rg-" + crypto.randomBytes(9).toString("base64url");
}
