// Run as the database owner (start.ps1 does): gives the server login the password chosen for this start.
import { pool } from "./db.js";

const password = process.env.REAGENTRY_APP_PASSWORD;
if (!password) throw new Error("REAGENTRY_APP_PASSWORD is not set");
const c = await pool.connect();
try {
  const { rows } = await c.query("SELECT to_regprocedure('lab.fn_auth_lookup(text)') IS NOT NULL AS installed");
  if (!rows[0].installed) {
    console.error("The database schema is older than this GUI. Reinstall it (lab_phase2/kur_database.bat).");
    process.exitCode = 1;
  } else {
    await c.query(`ALTER ROLE reagentry_app PASSWORD ${c.escapeLiteral(password)}`);
  }
} finally {
  c.release();
  await pool.end();
}
