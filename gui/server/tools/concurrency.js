// Two-session tests (no overselling; compound fault C4 of report 3.9).
// Usage (PowerShell, in gui/server):   $env:PGPASSWORD = Read-Host 'postgres password'; node tools/concurrency.js
import { connect, freshDatabase } from "./testdb.js";

const a = await freshDatabase();
const b = await connect();
let failed = 0;
const check = (name, ok, info) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (${info})`);
};
const one = async (sql) => (await a.query(sql)).rows[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pid = async (c) => (await c.query("SELECT pg_backend_pid() AS p")).rows[0].p;
const pidA = await pid(a);
const pidB = await pid(b);
const watcher = await connect();
/** True when session `waiter` is blocked by session `holder`. */
const blocks = async (holder, waiter) =>
  (await watcher.query("SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS yes", [holder, waiter])).rows[0].yes;

// ---- T1: item 1 has 20 usable units. Both sessions ask for 15; only one can get them.
await a.query("BEGIN");
await a.query("CALL sp_issue_stock(1, 15, 3, 'session-a')");
const second = b.query("CALL sp_issue_stock(1, 15, 3, 'session-b')").then(() => "ok", (e) => e.code);
await sleep(300);
check("T1 second session waits for the first", await blocks(pidA, pidB), "blocked by the first");
await a.query("COMMIT");
const result = await second;
const left = (await one("SELECT sum(s.quantity)::float AS q FROM stock s JOIN lot l USING (lot_id) WHERE l.item_id = 1")).q;
check("T1 second issue is refused, stock is 5", result === "P0001" && left === 5, `second=${result}, left=${left}`);

// ---- C4: another user is moving the lot's expiry date into the past while an issue starts.
await b.query("BEGIN");
await b.query("UPDATE lot SET received_date = current_date - 30, expiry_date = current_date - 1 WHERE item_id = 1 AND lot_no = 'T-A2'");
const issue = a.query("CALL sp_issue_stock(1, 2, 3, 'c4')").then(() => "ok", (e) => e.code);
await sleep(300);
check("C4 the issue waits for the expiry edit", await blocks(pidB, pidA), "blocked by the edit");
await b.query("COMMIT");
const issued = await issue;
const rows = (await one("SELECT count(*)::int AS n FROM stock_transaction WHERE reason = 'c4'")).n;
check("C4 the newly expired lot is not issued", issued === "P0001" && rows === 0, `issue=${issued}, rows=${rows}`);
const diff = (await one("SELECT count(*)::int AS n FROM v_stock_reconciliation WHERE difference <> 0")).n;
check("C4 stock still matches the ledger", diff === 0, `mismatches=${diff}`);

await a.end();
await b.end();
await watcher.end();
process.exit(failed ? 1 : 0);
