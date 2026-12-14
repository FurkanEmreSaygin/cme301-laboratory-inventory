// Index and size experiment (report 3.7-3.8 and 4.4).
// Usage (PowerShell, in gui/server):   $env:PGPASSWORD = Read-Host 'postgres password'; node tools/benchmark.js 10000
// Argument: number of movement rows to add (default 10000; try 100000 and 1000000 too).
// Each query: 1 warm-up + 15 measured runs of EXPLAIN ANALYZE, the median is reported.
// "Without index" drops the index inside a transaction that is rolled back.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { freshDatabase } from "./testdb.js";

const ROWS = Number(process.argv[2] || 10000);
if (!Number.isInteger(ROWS) || ROWS < 1000) throw new Error("Row count must be a whole number, at least 1000");
const RUNS = 15;
const outDir = process.env.BENCH_OUT || path.join(path.dirname(fileURLToPath(import.meta.url)), "results");

const c = await freshDatabase();

// ---- data: 500 items, 5000 lots, ROWS movements in receipt/issue pairs (net zero, so stock still reconciles).
// Triggers are off only while loading.
await c.query("BEGIN");
await c.query("SET LOCAL session_replication_role = replica");
await c.query(`INSERT INTO item (catalog_no, name, item_type, category_id, unit, min_stock)
               SELECT 'BENCH-' || g, 'Bench item ' || g, 'CONSUMABLE', 3, 'box', 0 FROM generate_series(1, 500) g`);
await c.query(`INSERT INTO lot (item_id, lot_no, received_date, expiry_date, initial_qty)
               SELECT i.item_id, 'L' || g, current_date - 400, current_date - 100 + (random() * 700)::int, 100
                 FROM item i CROSS JOIN generate_series(1, 10) g WHERE i.catalog_no LIKE 'BENCH-%'`);
await c.query(
  `INSERT INTO stock_transaction (lot_id, location_id, txn_type, quantity, user_id, txn_time, reason)
   SELECT b.first + (p % 5000), 6, t.type, 1, 1 + (p % 3),
          now() - ((p % 525600) || ' minutes')::interval, 'bench'
     FROM generate_series(0, $1::int / 2 - 1) p
     CROSS JOIN (VALUES ('RECEIPT'), ('ISSUE')) t(type)
     CROSS JOIN (SELECT min(lot_id) AS first FROM lot WHERE lot_no = 'L1' AND lot_id > 9) b`,
  [ROWS],
);
await c.query(`INSERT INTO stock (lot_id, location_id, quantity)
               SELECT lot_id, 6, 100 FROM lot WHERE lot_id > 9`);
await c.query(`INSERT INTO stock_transaction (lot_id, location_id, txn_type, quantity, user_id, reason)
               SELECT lot_id, 6, 'RECEIPT', 100, 3, 'bench-opening' FROM lot WHERE lot_id > 9`);
await c.query("COMMIT");
await c.query("ANALYZE");

const lot = (await c.query("SELECT lot_id FROM lot ORDER BY lot_id OFFSET 100 LIMIT 1")).rows[0].lot_id;
const item = (await c.query("SELECT item_id FROM lot WHERE lot_id = $1", [lot])).rows[0].item_id;

const queries = [
  ["lot history", "idx_txn_lot_time", `SELECT * FROM stock_transaction WHERE lot_id = ${lot} ORDER BY txn_time DESC`],
  ["FEFO candidates", "idx_lot_item_expiry",
    `SELECT s.lot_id, s.quantity FROM stock s JOIN lot l USING (lot_id)
      WHERE l.item_id = ${item} AND s.quantity > 0 AND l.expiry_date >= current_date ORDER BY l.expiry_date, l.lot_id`],
  ["expiry scan 30 days", "idx_lot_expiry", "SELECT * FROM lot WHERE expiry_date BETWEEN current_date AND current_date + 30"],
  ["movements of one user", "idx_txn_user", "SELECT count(*) FROM stock_transaction WHERE user_id = 1"],
];

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function measure(sql) {
  const times = [];
  let plan;
  for (let i = 0; i <= RUNS; i++) {
    const r = (await c.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`)).rows[0]["QUERY PLAN"][0];
    if (i > 0) times.push(r["Execution Time"]);
    plan = r.Plan;
  }
  const nodes = [];
  const walk = (n) => {
    nodes.push(n["Node Type"]);
    (n.Plans || []).forEach(walk);
  };
  walk(plan);
  return { ms: median(times), plan: nodes.join(" > ") };
}

const timing = [["query", "index", "with_index_ms", "without_index_ms", "plan_with", "plan_without"]];
for (const [name, index, sql] of queries) {
  const withIdx = await measure(sql);
  await c.query("BEGIN");
  await c.query(`DROP INDEX ${index}`);
  const without = await measure(sql);
  await c.query("ROLLBACK");
  timing.push([name, index, withIdx.ms, without.ms, withIdx.plan, without.plan]);
}

// Whole FEFO issue (procedure + triggers + audit + alert refresh), rolled back every time.
const issue = [];
for (let i = 0; i <= RUNS; i++) {
  await c.query("BEGIN");
  const start = process.hrtime.bigint();
  await c.query("CALL sp_issue_stock($1, 5, 3, 'bench-issue')", [item]);
  if (i > 0) issue.push(Number(process.hrtime.bigint() - start) / 1e6);
  await c.query("ROLLBACK");
}
timing.push(["sp_issue_stock (round trip)", "-", median(issue), "-", "-", "-"]);

const sizes = [["table", "rows", "table_bytes", "index_bytes"]];
for (const t of ["item", "lot", "stock", "stock_transaction", "alert", "audit_log"]) {
  const r = (await c.query(
    `SELECT (SELECT count(*) FROM ${t}) AS rows, pg_relation_size('lab.${t}') AS tb, pg_indexes_size('lab.${t}') AS ib`,
  )).rows[0];
  sizes.push([t, r.rows, r.tb, r.ib]);
}
const version = (await c.query("SHOW server_version")).rows[0].server_version;
await c.end();

fs.mkdirSync(outDir, { recursive: true });
const csv = (rows) => rows.map((r) => r.map((v) => `"${v}"`).join(",")).join("\n") + "\n";
fs.writeFileSync(path.join(outDir, `timing_${ROWS}.csv`), csv(timing));
fs.writeFileSync(path.join(outDir, `size_${ROWS}.csv`), csv(sizes));
console.log(`PostgreSQL ${version}, ${ROWS} movement rows, median of ${RUNS} runs`);
console.table(timing.slice(1).map(([query, , withMs, withoutMs]) => ({ query, withMs, withoutMs })));
console.table(sizes.slice(1).map(([table, rows, tableBytes, indexBytes]) => ({ table, rows, tableBytes, indexBytes })));
console.log(`CSV files: ${outDir}`);
