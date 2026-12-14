// Shared by benchmark.js and concurrency.js: builds a throw-away database from db_hazir/00_install_all.sql.
// Only the database "cme301_bench" is ever dropped or created; cme301_lab is never touched.
// Connection: PGHOST, PGPORT, PGUSER (default postgres), PGPASSWORD.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export const DB = "cme301_bench";
const here = path.dirname(fileURLToPath(import.meta.url));

const config = (database) => ({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || "postgres",
  database,
});

export async function connect(database = DB) {
  const client = new pg.Client(config(database));
  await client.connect();
  await client.query("SET search_path = lab, pg_catalog");
  return client;
}

export async function freshDatabase() {
  const admin = await connect("postgres");
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DB}`);
  await admin.end();
  const c = await connect();
  // db_hazir in the working folder, output/CME301-PostgreSQL in the team repository.
  const root = path.join(here, "..", "..", "..");
  const file = ["db_hazir", "output/CME301-PostgreSQL"].map((d) => path.join(root, d, "00_install_all.sql")).find((f) => fs.existsSync(f));
  if (!file) throw new Error("00_install_all.sql not found");
  const sql = fs.readFileSync(file, "utf8");
  await c.query(sql.replace(/^﻿/, ""));
  await c.query("SET search_path = lab, pg_catalog");
  return c;
}
