-- =====================================================================
-- COME301 Group 1 · Phase II lab · Part 1: run the SQL file and report queries
-- Database: cme301_lab (PostgreSQL 15+), schema: lab. Run as postgres.
-- DBeaver: put the cursor on one statement and press Ctrl+Enter.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1.0  (Only if the lab schema already exists and you want a clean start)
--      This deletes every lab table and its data, then run 00_install_all.sql.
-- ---------------------------------------------------------------------
-- DROP SCHEMA lab CASCADE;
-- Then: File > Open File > output/CME301-PostgreSQL/00_install_all.sql > Execute SQL Script (Alt+X)

SET search_path = lab, pg_catalog;

-- ---------------------------------------------------------------------
-- 1.1  Check the installation: 16 tables, 5 views, 4 roles
-- ---------------------------------------------------------------------
SELECT count(*) AS tables FROM information_schema.tables
 WHERE table_schema = 'lab' AND table_type = 'BASE TABLE';           -- expected 16

SELECT table_name AS views FROM information_schema.views
 WHERE table_schema = 'lab' ORDER BY 1;                             -- expected 5

SELECT rolname FROM pg_roles WHERE rolname LIKE 'lab\_%' ORDER BY 1; -- lab_admin, lab_manager, lab_technician, lab_viewer

SELECT 'item' AS t, count(*) FROM item UNION ALL
SELECT 'lot', count(*) FROM lot UNION ALL
SELECT 'stock', count(*) FROM stock UNION ALL
SELECT 'location', count(*) FROM location UNION ALL
SELECT 'app_user', count(*) FROM app_user;                           -- sample data loaded

-- ---------------------------------------------------------------------
-- 1.2  Queries from the Phase I report (Section 3, relational algebra)
-- ---------------------------------------------------------------------

-- RA1 selection (σ): lots that expire in the next 30 days
SELECT lot_no, expiry_date, expiry_date - current_date AS days_left
  FROM lot
 WHERE expiry_date BETWEEN current_date AND current_date + 30
 ORDER BY expiry_date;

-- RA3 join (⋈): item - lot - stock - location
SELECT i.catalog_no, l.lot_no, loc.name AS location, s.quantity
  FROM item i
  JOIN lot l      USING (item_id)
  JOIN stock s    USING (lot_id)
  JOIN location loc USING (location_id)
 WHERE s.quantity > 0
 ORDER BY 1, 2;

-- RA4 grouping + outer join (γ, ⟕): items below their minimum (expired stock not counted)
SELECT i.catalog_no, COALESCE(SUM(s.quantity), 0) AS on_hand, i.min_stock
  FROM item i
  LEFT JOIN lot l   ON l.item_id = i.item_id AND l.expiry_date >= current_date
  LEFT JOIN stock s ON s.lot_id = l.lot_id
 GROUP BY i.item_id
HAVING COALESCE(SUM(s.quantity), 0) < i.min_stock
 ORDER BY 1;

-- RA6 union (∪): items that are low on stock OR have a lot expiring soon
SELECT catalog_no FROM v_low_stock
UNION
SELECT catalog_no FROM v_expiring_lots
 ORDER BY 1;

-- RA9 division (÷): suppliers that offer ALL required items (TAQ-001 and DNTP-010)
SELECT sp.name
  FROM supplier sp
 WHERE NOT EXISTS (
       SELECT 1 FROM item i
        WHERE i.catalog_no IN ('TAQ-001', 'DNTP-010')
          AND NOT EXISTS (SELECT 1 FROM item_supplier x
                           WHERE x.item_id = i.item_id AND x.supplier_id = sp.supplier_id))
 ORDER BY 1;

-- RA10 self-join: every location with its parent
SELECT c.name AS location, c.location_type, p.name AS parent
  FROM location c LEFT JOIN location p ON p.location_id = c.parent_id
 ORDER BY c.location_id;

-- Reconciliation: stock must equal the transaction ledger (expected: 0 rows)
SELECT * FROM v_stock_reconciliation WHERE difference <> 0;

-- ---------------------------------------------------------------------
-- 1.3  FEFO demonstration (Algorithm 1 in the report). Everything is rolled back.
--      Select the whole block from BEGIN to ROLLBACK and press Alt+X.
-- ---------------------------------------------------------------------
BEGIN;
SELECT l.lot_no, l.expiry_date, s.quantity AS before_qty
  FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;
CALL sp_issue_stock(1, 8, 3, 'lab-demo');          -- issue 8 mL of TAQ-001 as user 3 (tech1)
SELECT l.lot_no, l.expiry_date, s.quantity AS after_qty
  FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;  -- T-A1 5 -> 0, T-A2 15 -> 12
SELECT txn_type, lot_id, quantity FROM stock_transaction WHERE reason = 'lab-demo';    -- two ISSUE rows
ROLLBACK;
