-- =====================================================================
-- COME301 Group 1 · Phase II lab · Part 2: security
-- Goal: create a role with limited rights and show that a forbidden action is refused.
-- Run as postgres in DBeaver, ONE statement at a time (Ctrl+Enter); take a screenshot of each ERROR.
-- =====================================================================
SET search_path = lab, pg_catalog;

-- ---------------------------------------------------------------------
-- 2.1  Who may do what (our four roles from 04_roles.sql)
--      Shows the table rights each role has; good to show before the demo.
-- ---------------------------------------------------------------------
SELECT grantee AS role, table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS rights
  FROM information_schema.role_table_grants
 WHERE table_schema = 'lab' AND grantee LIKE 'lab\_%'
 GROUP BY grantee, table_name
 ORDER BY grantee, table_name;

-- ---------------------------------------------------------------------
-- 2.2  NEW role with limited rights, created live in the lab:
--      lab_intern = a student intern who may only LOOK at the stock list
--      and expiry list (two views). No tables, no changes, no procedures.
-- ---------------------------------------------------------------------
-- Safe re-run: remove a lab_intern left over from an earlier try (its rights first, then the role).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lab_intern') THEN
    EXECUTE 'DROP OWNED BY lab_intern';
    EXECUTE 'DROP ROLE lab_intern';
  END IF;
END $$;
CREATE ROLE lab_intern NOLOGIN;
GRANT USAGE  ON SCHEMA lab TO lab_intern;
GRANT SELECT ON v_stock_by_location, v_expiring_lots TO lab_intern;

-- Its rights (only two SELECT rows):
SELECT grantee, table_name, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'lab_intern';

-- ---------------------------------------------------------------------
-- 2.3  Act as the intern. SET ROLE switches the rights of this session.
-- ---------------------------------------------------------------------
SET ROLE lab_intern;
SELECT current_user;                                      -- lab_intern

-- ALLOWED: read the stock view
SELECT * FROM v_stock_by_location;

-- REFUSED 1: read a table it was not given (supplier contacts and prices)
SELECT * FROM supplier;                                   -- ERROR: permission denied for table supplier (42501)

-- REFUSED 2: add data
INSERT INTO category (name) SELECT 'Intern test' WHERE false;       -- ERROR: permission denied for table category

-- REFUSED 3: change stock directly
UPDATE stock SET quantity = 999 WHERE lot_id = -1;          -- ERROR: permission denied for table stock

-- REFUSED 4: delete history
DELETE FROM stock_transaction WHERE txn_id = -1;                          -- ERROR: permission denied for table stock_transaction

-- REFUSED 5: run a stock procedure
CALL sp_issue_stock(1, 1, 3, 'intern');                   -- ERROR: permission denied for procedure sp_issue_stock

RESET ROLE;                                               -- back to postgres
SELECT current_user;

-- ---------------------------------------------------------------------
-- 2.4  The existing technician role: may NOT edit stock directly,
--      but MAY change it through the procedure (controlled path).
-- ---------------------------------------------------------------------
SET ROLE lab_technician;
UPDATE stock SET quantity = 0 WHERE lot_id = -1;         -- ERROR: permission denied for table stock
SELECT * FROM audit_log;                                  -- ERROR: permission denied for table audit_log
RESET ROLE;

-- Allowed path, rolled back (select from BEGIN to ROLLBACK and press Alt+X):
BEGIN;
SET LOCAL ROLE lab_technician;
CALL sp_issue_stock(1, 2, 3, 'tech-via-procedure');       -- works: user 3 is a technician
SELECT txn_type, quantity, reason FROM stock_transaction WHERE reason = 'tech-via-procedure';
ROLLBACK;

-- Viewer: read-only, cannot see suppliers or history
SET ROLE lab_viewer;
SELECT catalog_no, name, on_hand, min_stock FROM v_low_stock;   -- allowed
SELECT * FROM stock_transaction;                                -- ERROR: permission denied
RESET ROLE;

-- ---------------------------------------------------------------------
-- 2.5  (Optional) a real login for the intern, to connect from DBeaver
--      as a second connection. Use your own test password; delete afterwards.
-- ---------------------------------------------------------------------
-- CREATE ROLE intern1 LOGIN PASSWORD 'change-me-test-only' IN ROLE lab_intern;
-- GRANT CONNECT ON DATABASE cme301_lab TO intern1;
-- DBeaver: New connection > user intern1 > run SELECT * FROM lab.supplier;  -> permission denied
-- DROP ROLE intern1;

-- ---------------------------------------------------------------------
-- 2.6  Clean up after the lab (removes only the demo role)
-- ---------------------------------------------------------------------
RESET ROLE;
DROP OWNED BY lab_intern;   -- removes every right given to lab_intern in this database
DROP ROLE lab_intern;
SELECT count(*) AS lab_intern_left FROM pg_roles WHERE rolname = 'lab_intern';   -- 0
