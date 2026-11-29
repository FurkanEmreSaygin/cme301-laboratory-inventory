// Gives the sample users (03_sample.sql stores "sample-not-a-real-hash") real sign-in passwords.
// Only users without a scrypt hash are changed, unless --reset is given (then every user gets a new one).
// The generated test passwords are written to demo_credentials.local.txt next to this file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword, pool, tempPassword } from "./db.js";

const reset = process.argv.includes("--reset");
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "demo_credentials.local.txt");

const { rows } = await pool.query(
  "SELECT u.user_id, u.username, r.role_name, u.password_hash FROM lab.app_user u JOIN lab.role r USING (role_id) ORDER BY u.user_id",
);
const changed = [];
for (const u of rows) {
  if (!reset && String(u.password_hash).startsWith("scrypt$")) continue;
  const password = tempPassword();
  await pool.query("UPDATE lab.app_user SET password_hash = $2, failed_logins = 0 WHERE user_id = $1", [
    u.user_id,
    hashPassword(password),
  ]);
  changed.push(`${u.username.padEnd(12)} ${u.role_name.padEnd(12)} ${password}`);
}
if (changed.length) {
  const header = `Reagentry test sign-ins (generated ${new Date().toISOString()}). Test data only; do not reuse.\n`;
  fs.writeFileSync(out, header + changed.join("\n") + "\n", "utf8");
  console.log(`${changed.length} user password(s) set. See ${out}`);
} else {
  console.log("All users already have passwords. Use --reset to generate new ones.");
}
await pool.end();
