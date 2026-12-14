-- Run after 01-04 as postgres. All test mutations are rolled back. DBeaver compatible.
BEGIN;
SET LOCAL search_path=lab,pg_catalog;
CREATE TEMP TABLE res(id text, ok boolean NOT NULL, info text);
CREATE FUNCTION pg_temp.expect_err(id text, stmt text, expected_state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; INSERT INTO res VALUES (id,false,'no error raised');
  EXCEPTION WHEN OTHERS THEN INSERT INTO res VALUES (id,SQLSTATE = expected_state, SQLSTATE||': '||left(SQLERRM,70)); END;
END $$;
CREATE FUNCTION pg_temp.expect_ok(id text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; INSERT INTO res VALUES (id,true,'ok');
  EXCEPTION WHEN OTHERS THEN INSERT INTO res VALUES (id,false,left(SQLERRM,70)); END;
END $$;

-- ---- single-fault constraint tests (run as superuser: only the constraints are exercised)
SELECT pg_temp.expect_err('F01 duplicate catalog_no',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,storage_temp_c) VALUES ('TAQ-001','x','REAGENT',1,'mL',-20)$$,'23505');
SELECT pg_temp.expect_err('F02 NULL name',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,storage_temp_c) VALUES ('X1',NULL,'REAGENT',1,'mL',-20)$$,'23502');
SELECT pg_temp.expect_err('F03 unknown category (FK)',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,storage_temp_c) VALUES ('X2','x','REAGENT',99,'mL',-20)$$,'23503');
SELECT pg_temp.expect_err('F04 invalid item_type',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit) VALUES ('X3','x','TOY',1,'mL')$$,'23514');
SELECT pg_temp.expect_err('F05 reagent without temperature',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit) VALUES ('X4','x','REAGENT',1,'mL')$$,'23514');
SELECT pg_temp.expect_err('F06 CAS number on a reagent',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,storage_temp_c,cas_number) VALUES ('X5','x','REAGENT',1,'mL',4,'1-1-1')$$,'23514');
SELECT pg_temp.expect_err('F07 pack_size on a chemical',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,pack_size) VALUES ('X6','x','CHEMICAL',4,'L',10)$$,'23514');
SELECT pg_temp.expect_err('F08 negative min_stock',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit,min_stock,storage_temp_c) VALUES ('X7','x','REAGENT',1,'mL',-1,4)$$,'23514');
SELECT pg_temp.expect_err('F09 expiry before receipt',$$INSERT INTO lot(item_id,lot_no,received_date,expiry_date,initial_qty) VALUES (1,'BAD',current_date,current_date-1,5)$$,'23514');
SELECT pg_temp.expect_err('F10 duplicate lot number for item',$$INSERT INTO lot(item_id,lot_no,expiry_date,initial_qty) VALUES (1,'T-A1',current_date+100,5)$$,'23505');
SELECT pg_temp.expect_err('F11 zero initial quantity',$$INSERT INTO lot(item_id,lot_no,expiry_date,initial_qty) VALUES (1,'ZERO',current_date+100,0)$$,'23514');
SELECT pg_temp.expect_err('F12 negative stock',$$UPDATE stock SET quantity=-1 WHERE lot_id=1$$,'23514');
SELECT pg_temp.expect_err('F13 transfer without target',$$INSERT INTO stock_transaction(lot_id,location_id,txn_type,quantity,user_id) VALUES (1,2,'TRANSFER',1,3)$$,'23514');
SELECT pg_temp.expect_err('F14 PO approved by its creator',$$INSERT INTO purchase_order(supplier_id,created_by,approved_by) VALUES (1,2,2)$$,'23514');
SELECT pg_temp.expect_err('F15 delete item that has lots (FK)',$$DELETE FROM item WHERE item_id=1$$,'23503');
SELECT pg_temp.expect_err('F16 duplicate sibling location',$$INSERT INTO location(name,location_type,parent_id) VALUES ('Shelf 1','SHELF',2)$$,'23505');
SELECT pg_temp.expect_err('F17 alert without target',$$INSERT INTO alert(alert_type,message) VALUES ('EXPIRED','x')$$,'23514');
SELECT pg_temp.expect_err('F18 duplicate username',$$INSERT INTO app_user(username,password_hash,full_name,role_id) VALUES ('admin','h','x',1)$$,'23505');

-- weak entity cascade
INSERT INTO purchase_order(supplier_id,created_by) VALUES (1,3);
INSERT INTO po_line VALUES (currval(pg_get_serial_sequence('purchase_order','po_id')),1,1,5,10);
CREATE TEMP TABLE cascade_target AS SELECT max(po_id) AS po_id FROM purchase_order;
DELETE FROM purchase_order WHERE po_id=(SELECT po_id FROM cascade_target);
INSERT INTO res SELECT 'F19 PO line deleted with its PO (cascade)', NOT EXISTS(SELECT 1 FROM po_line WHERE po_id=(SELECT po_id FROM cascade_target)), 'target order removed';

-- ---- FEFO
SELECT pg_temp.expect_ok('P01 FEFO issue 8 of item 1',$$CALL sp_issue_stock(1,8,3,'test')$$);
INSERT INTO res SELECT 'P01b takes 5 from T-A1 first, then 3 from T-A2',
  (SELECT quantity FROM stock WHERE lot_id=1)=0 AND (SELECT quantity FROM stock WHERE lot_id=2)=12,
  'T-A1='||(SELECT quantity FROM stock WHERE lot_id=1)||' T-A2='||(SELECT quantity FROM stock WHERE lot_id=2);
INSERT INTO res SELECT 'P01c two ISSUE rows written', (SELECT count(*)=2 FROM stock_transaction WHERE reason='test'), '';
SELECT pg_temp.expect_err('P02 over-issue is refused',$$CALL sp_issue_stock(1,1000,3,'x')$$,'P0001');
INSERT INTO res SELECT 'P02b over-issue leaves stock unchanged (rollback)', (SELECT sum(quantity) FROM stock WHERE lot_id IN (1,2))=12, '';
SELECT pg_temp.expect_err('P03 expired lot is never issued',$$CALL sp_issue_stock(6,1,3,'x')$$,'P0001');
SELECT pg_temp.expect_err('P04 negative quantity',$$CALL sp_issue_stock(1,-5,3,'x')$$,'22023');
SELECT pg_temp.expect_err('P05 zero quantity',$$CALL sp_issue_stock(1,0,3,'x')$$,'22023');
SELECT pg_temp.expect_err('P06 unknown user',$$CALL sp_issue_stock(2,0.5,999,'x')$$,'23503');
SELECT pg_temp.expect_err('P07 unknown item (nothing to issue)',$$CALL sp_issue_stock(999,1,3,'x')$$,'23503');
SELECT pg_temp.expect_ok('P08 goods receipt',$$CALL sp_receive_stock(1,'T-A3',1,current_date+300,10,2,3)$$);
SELECT pg_temp.expect_err('P09 receipt with expired date',$$CALL sp_receive_stock(1,'T-OLD',1,current_date-1,10,2,3)$$,'22023');
-- compound fault: batch of three issues, third fails, all rolled back
DO $$ DECLARE done integer:=0; BEGIN
  BEGIN
    CALL sp_issue_stock(2,0.5,3,'batch'); done:=done+1;
    CALL sp_issue_stock(3,1,3,'batch');   done:=done+1;
    CALL sp_issue_stock(3,9999,3,'batch');
    INSERT INTO res VALUES ('C01 batch of 3, third fails',false,'no error');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO res VALUES ('C01 batch of 3, third fails: whole batch rolled back',
      done=2 AND SQLSTATE='P0001' AND (SELECT count(*)=0 FROM stock_transaction WHERE reason='batch'),
      'completed before failure: '||done||', batch rows left: '||(SELECT count(*) FROM stock_transaction WHERE reason='batch'));
  END; END $$;

DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='public_nobody') THEN CREATE ROLE public_nobody NOLOGIN; END IF; END $$;
GRANT USAGE ON SCHEMA lab TO public_nobody;
CREATE FUNCTION pg_temp.as_role(id text, r text, stmt text, expect_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ok boolean; msg text;
BEGIN
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', r); EXECUTE stmt; ok := true; msg := 'allowed';
  EXCEPTION WHEN insufficient_privilege THEN ok := false; msg := 'denied';
            WHEN OTHERS THEN RESET ROLE; INSERT INTO res VALUES(id,false,'unexpected '||SQLSTATE||': '||left(SQLERRM,70)); RETURN;
  END;
  RESET ROLE;
  INSERT INTO res VALUES (id, ok = expect_ok, r||': '||msg);
END $$;
SELECT pg_temp.as_role('R01 viewer reads item','lab_viewer','SELECT * FROM item',true);
SELECT pg_temp.as_role('R02 viewer reads stock table','lab_viewer','SELECT * FROM stock',false);
SELECT pg_temp.as_role('R03 viewer reads view','lab_viewer','SELECT * FROM v_stock_by_location',true);
SELECT pg_temp.as_role('R04 viewer cannot see suppliers','lab_viewer','SELECT * FROM supplier',false);
SELECT pg_temp.as_role('R05 viewer cannot insert item','lab_viewer',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit) VALUES ('V1','x','CONSUMABLE',3,'box')$$,false);
SELECT pg_temp.as_role('R06 viewer cannot issue','lab_viewer','CALL sp_issue_stock(2,1,3)',false);
SELECT pg_temp.as_role('R07 technician issues stock','lab_technician','CALL sp_issue_stock(2,1,3,''tech'')',true);
SELECT pg_temp.as_role('R08 technician cannot UPDATE stock directly','lab_technician','UPDATE stock SET quantity=999',false);
SELECT pg_temp.as_role('R09 technician cannot DELETE history','lab_technician','DELETE FROM stock_transaction',false);
SELECT pg_temp.as_role('R10 technician cannot read audit_log','lab_technician','SELECT * FROM audit_log',false);
SELECT pg_temp.as_role('R11 technician cannot read password hashes','lab_technician','SELECT password_hash FROM app_user',false);
SELECT pg_temp.as_role('R12 technician cannot create item','lab_technician',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit) VALUES ('V2','x','CONSUMABLE',3,'box')$$,false);
SELECT pg_temp.as_role('R13 technician creates DRAFT PO','lab_technician','INSERT INTO purchase_order(supplier_id,created_by) VALUES (1,3)',true);
SELECT pg_temp.as_role('R14 technician cannot set PO status','lab_technician',$$INSERT INTO purchase_order(supplier_id,created_by,status) VALUES (1,3,'APPROVED')$$,false);
SELECT pg_temp.as_role('R15 manager cannot read password hashes','lab_manager','SELECT password_hash FROM app_user',false);
SELECT pg_temp.as_role('R16 manager reads usernames','lab_manager','SELECT username FROM app_user',true);
UPDATE purchase_order SET status='SUBMITTED' WHERE status='DRAFT';
SELECT pg_temp.as_role('R17 manager approves PO','lab_manager','UPDATE purchase_order SET status=''APPROVED'', approved_by=2',true);
SELECT pg_temp.as_role('R18 manager adds an item','lab_manager',$$INSERT INTO item(catalog_no,name,item_type,category_id,unit) VALUES ('V3','x','CONSUMABLE',3,'box')$$,true);
SELECT pg_temp.as_role('R19 manager cannot UPDATE stock directly','lab_manager','UPDATE stock SET quantity=999',false);
SELECT pg_temp.as_role('R20 manager cannot UPDATE audit_log','lab_manager','UPDATE audit_log SET action=''X''',false);
SELECT pg_temp.as_role('R21 admin cannot DELETE audit_log','lab_admin','DELETE FROM audit_log',false);
SELECT pg_temp.as_role('R22 admin manages users','lab_admin',$$INSERT INTO app_user(username,password_hash,full_name,role_id) VALUES ('u9','h','n',3)$$,true);
SELECT pg_temp.as_role('R23 admin cannot UPDATE stock directly','lab_admin','UPDATE stock SET quantity=999',false);
SELECT pg_temp.as_role('R24 admin issues stock','lab_admin','CALL sp_issue_stock(2,0.5,1,''adm'')',true);
SELECT pg_temp.as_role('R25 PUBLIC cannot execute procedure','public_nobody','CALL sp_issue_stock(2,1,3)',false);

SELECT id, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, info FROM res ORDER BY id;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed, count(*) AS total FROM res;
SELECT pg_temp.expect_err('E01 same-location transfer', $$CALL lab.sp_transfer_stock(2,2,2,1,3,'bad')$$, '22023');
SELECT pg_temp.expect_err('E02 mismatched receipt metadata', $$CALL lab.sp_receive_stock(1,'T-A1',NULL,current_date+99,1,2,3)$$, '22023');
SELECT pg_temp.expect_err('E03 self-parent location', $$UPDATE lab.location SET parent_id=location_id WHERE location_id=1$$, '23514');
SELECT pg_temp.expect_err('E04 multi-node location cycle', $$UPDATE lab.location SET parent_id=5 WHERE location_id=1$$, '23514');
SELECT pg_temp.expect_ok('E05 transfer', $$CALL lab.sp_transfer_stock(2,2,5,2,3,'transfer-test')$$);
INSERT INTO res SELECT 'E05b transfer updates both locations', (SELECT quantity=10 FROM stock WHERE lot_id=2 AND location_id=2) AND (SELECT quantity=2 FROM stock WHERE lot_id=2 AND location_id=5), '10 source / 2 target';
SELECT pg_temp.expect_ok('E06 disposal', $$CALL lab.sp_dispose_stock(2,5,1,3,'damaged')$$);
SELECT pg_temp.expect_err('E07 excessive disposal', $$CALL lab.sp_dispose_stock(2,5,99,3,'bad')$$,'P0001');
SELECT pg_temp.expect_err('E08 fractional precision', $$CALL lab.sp_issue_stock(1,0.001,3,'bad')$$,'22023');
UPDATE app_user SET is_active=false WHERE user_id=3;
SELECT pg_temp.expect_err('E09 inactive actor', $$CALL lab.sp_issue_stock(1,1,3,'bad')$$,'42501');
UPDATE app_user SET is_active=true WHERE user_id=3;
INSERT INTO res SELECT 'E10 stock matches complete ledger', NOT EXISTS(SELECT 1 FROM v_stock_reconciliation WHERE difference<>0), 'all lot / location balances';
CREATE TEMP TABLE alert_count AS SELECT count(*) AS n FROM alert WHERE status IN ('OPEN','ACKNOWLEDGED');
CALL lab.sp_refresh_alerts(); CALL lab.sp_refresh_alerts();
INSERT INTO res SELECT 'E11 alert refresh is idempotent', (SELECT count(*) FROM alert WHERE status IN ('OPEN','ACKNOWLEDGED'))=(SELECT n FROM alert_count), 'no duplicate active alerts';
-- remove a real alert and plant a stale one: the refresh must undo both
CREATE FUNCTION pg_temp.spoil_alerts() RETURNS void LANGUAGE sql AS $$
 DELETE FROM lab.alert WHERE alert_type='LOW_STOCK' AND item_id=5 AND status<>'RESOLVED';
 INSERT INTO lab.alert(alert_type,lot_id,message) VALUES ('EXPIRED',2,'stale') ON CONFLICT DO NOTHING;
$$;
CREATE TEMP VIEW alerts_right AS SELECT
 EXISTS(SELECT 1 FROM lab.alert WHERE alert_type='LOW_STOCK' AND item_id=5 AND status='OPEN')
 AND NOT EXISTS(SELECT 1 FROM lab.alert WHERE alert_type='EXPIRED' AND lot_id=2 AND status='OPEN') AS ok;
UPDATE item SET min_stock=1000 WHERE item_id=5;
INSERT INTO res SELECT 'E11b raising the minimum alerts at once',
 EXISTS(SELECT 1 FROM alert WHERE alert_type='LOW_STOCK' AND item_id=5 AND status='OPEN'), '';
SELECT pg_temp.spoil_alerts();
CALL lab.sp_refresh_alerts();
INSERT INTO res SELECT 'E11c refresh recreates and resolves alerts', ok, '' FROM alerts_right;
INSERT INTO res SELECT 'E12 audit trigger writes records', EXISTS(SELECT 1 FROM audit_log WHERE table_name='stock'), 'stock audit present';

-- ---- storage temperature (item 1 needs -20; location 1 is a 22 C room, 3 a -80 freezer)
SELECT pg_temp.expect_err('S01 receipt into a warm room', $$CALL lab.sp_receive_stock(1,'T-HOT',1,current_date+90,1,1,3)$$, '23514');
INSERT INTO res SELECT 'S01b refused receipt leaves no lot', NOT EXISTS(SELECT 1 FROM lot WHERE lot_no='T-HOT'), '';
SELECT pg_temp.expect_err('S02 transfer -20 reagent to -80', $$CALL lab.sp_transfer_stock(2,2,3,1,3,'bad')$$, '23514');
SELECT pg_temp.expect_err('S03 warm a freezer that holds stock', $$UPDATE lab.location SET temp_celsius=22 WHERE location_id=2$$, '23514');
SELECT pg_temp.expect_err('S04 change item temperature away from stock', $$UPDATE lab.item SET storage_temp_c=4 WHERE item_id=1$$, '23514');
SELECT pg_temp.expect_ok('S05 within 5 degrees is accepted', $$UPDATE lab.location SET temp_celsius=-18 WHERE location_id=2$$);

-- ---- purchase order life cycle
INSERT INTO purchase_order(supplier_id,created_by) VALUES (1,3);
CREATE TEMP TABLE flow_po AS SELECT max(po_id) AS po_id FROM purchase_order;
SELECT pg_temp.expect_err('O01 new order cannot be APPROVED', $$INSERT INTO lab.purchase_order(supplier_id,created_by,status) VALUES (1,3,'APPROVED')$$, '23514');
SELECT pg_temp.expect_err('O02 DRAFT cannot jump to APPROVED', $$UPDATE lab.purchase_order SET status='APPROVED',approved_by=2 WHERE po_id=(SELECT po_id FROM flow_po)$$, '23514');
SELECT pg_temp.expect_ok('O03 DRAFT to SUBMITTED', $$UPDATE lab.purchase_order SET status='SUBMITTED' WHERE po_id=(SELECT po_id FROM flow_po)$$);
SELECT pg_temp.expect_err('O04 approval without approver', $$UPDATE lab.purchase_order SET status='APPROVED' WHERE po_id=(SELECT po_id FROM flow_po)$$, '23514');
SELECT pg_temp.expect_err('O05 line added after submit', $$INSERT INTO lab.po_line SELECT po_id,1,1,1,1 FROM flow_po$$, '23514');
SELECT pg_temp.expect_ok('O06 SUBMITTED to APPROVED', $$UPDATE lab.purchase_order SET status='APPROVED',approved_by=2 WHERE po_id=(SELECT po_id FROM flow_po)$$);
SELECT pg_temp.expect_err('O07 APPROVED cannot go back', $$UPDATE lab.purchase_order SET status='DRAFT' WHERE po_id=(SELECT po_id FROM flow_po)$$, '23514');

-- ---- compound faults C2, C3, C5 of report section 3.9 (C4 needs two sessions: gui/server/tools/concurrency.js)
CALL lab.sp_receive_stock(6,'TU-2',3,current_date+100,2,6,3);
SELECT pg_temp.expect_err('C02 expired lot would cover, unexpired does not', $$CALL lab.sp_issue_stock(6,10,3,'c2')$$, 'P0001');
INSERT INTO res SELECT 'C02b expired and new lot untouched',
  (SELECT sum(s.quantity) FILTER (WHERE l.lot_no='TU-1')=30 AND sum(s.quantity) FILTER (WHERE l.lot_no='TU-2')=2
     FROM stock s JOIN lot l USING(lot_id) WHERE l.item_id=6), '';
SELECT pg_temp.as_role('C03 no right AND invalid quantity','lab_viewer','CALL sp_issue_stock(1,-5,4,''c3'')',false);
SELECT pg_temp.expect_err('C05 unknown user AND too much', $$CALL lab.sp_issue_stock(1,100000,999,'c5')$$, '23503');
INSERT INTO res SELECT 'C05b compound faults wrote nothing', NOT EXISTS(SELECT 1 FROM stock_transaction WHERE reason IN ('c2','c3','c5')), '';

-- ---- real logins: the owner shortcut does not apply to them
CREATE ROLE lab_test_tech LOGIN IN ROLE lab_technician;
CREATE ROLE lab_test_mgr LOGIN IN ROLE lab_manager;
CREATE ROLE lab_test_none LOGIN IN ROLE lab_manager;
UPDATE app_user SET db_login='lab_test_tech' WHERE user_id=3;
UPDATE app_user SET db_login='lab_test_mgr' WHERE user_id=2;
CREATE FUNCTION pg_temp.as_login(id text, login text, r text, stmt text, expected_state text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text:='ok';
BEGIN
 PERFORM set_config('lab.actor_id','',true);
 BEGIN
  EXECUTE format('SET LOCAL SESSION AUTHORIZATION %I', login);
  IF r IS NOT NULL THEN EXECUTE format('SET LOCAL ROLE %I', r); END IF;
  EXECUTE stmt;
 EXCEPTION WHEN OTHERS THEN got:=SQLSTATE; END;
 RESET ROLE;
 RESET SESSION AUTHORIZATION;
 INSERT INTO res VALUES (id, got=expected_state, login||': '||got);
END $$;
SELECT pg_temp.as_login('L01 own login and number','lab_test_tech',NULL,$$CALL lab.sp_issue_stock(1,0.5,3,'l01')$$,'ok');
SELECT pg_temp.as_login('L02 another user number','lab_test_tech',NULL,$$CALL lab.sp_issue_stock(1,0.5,1,'l02')$$,'42501');
SELECT pg_temp.as_login('L03 selected role does not match the user','reagentry_app','lab_manager',$$CALL lab.sp_issue_stock(1,0.5,3,'l03')$$,'42501');
SELECT pg_temp.as_login('L03b matching role is accepted','reagentry_app','lab_technician',$$CALL lab.sp_issue_stock(1,0.5,3,'l03b')$$,'ok');
SELECT pg_temp.as_login('L04 manager adds category with a forged actor','lab_test_mgr',NULL,
  $$SELECT set_config('lab.actor_id','1',true); INSERT INTO lab.category(name) VALUES ('l04')$$,'ok');
INSERT INTO res SELECT 'L04b audit names the real login, not the forged number',
  (SELECT user_id=2 FROM audit_log WHERE table_name='category' AND new_value->>'name'='l04'), '';
SELECT pg_temp.as_login('L05 unmapped login cannot write','lab_test_none',NULL,$$INSERT INTO lab.category(name) VALUES ('l05')$$,'42501');
SELECT pg_temp.as_login('L06 app login alone reads no table','reagentry_app',NULL,$$SELECT * FROM lab.item$$,'42501');
SELECT pg_temp.as_login('L07 app login cannot write anonymously','reagentry_app','lab_manager',$$INSERT INTO lab.category(name) VALUES ('l07')$$,'42501');
SELECT pg_temp.as_login('L08 second fn_actor for another user is refused','reagentry_app',NULL,$$SELECT lab.fn_actor(1); SELECT lab.fn_actor(2)$$,'42501');
SELECT set_config('lab.actor_id','',true);
SELECT pg_temp.spoil_alerts();
CREATE TEMP TABLE audit_mark AS SELECT max(log_id) AS id FROM audit_log;
SELECT pg_temp.as_login('L09 app timed alert refresh','reagentry_app',NULL,$$CALL lab.sp_refresh_alerts()$$,'ok');
INSERT INTO res SELECT 'L09b timed refresh works and is audited as system', (SELECT ok FROM alerts_right)
 AND (SELECT count(*)>=2 AND bool_and(user_id IS NULL) FROM audit_log WHERE table_name='alert' AND log_id>(SELECT id FROM audit_mark)), '';
SELECT pg_temp.as_login('L10 creator of an order cannot be faked','reagentry_app','lab_technician',
  $$SELECT set_config('lab.actor_id','3',true); INSERT INTO lab.purchase_order(supplier_id,created_by) VALUES (1,2)$$,'42501');
GRANT lab_manager TO lab_test_tech;
SELECT pg_temp.as_login('L11 login holding more than its app role is refused','lab_test_tech',NULL,$$INSERT INTO lab.category(name) VALUES ('l11')$$,'42501');
SELECT pg_temp.expect_err('S06 lot cannot move to another item', $$UPDATE lab.lot SET item_id=4 WHERE lot_id=1$$, '23514');
SELECT pg_temp.expect_err('S07 extreme temperatures are rejected, not overflow', $$UPDATE lab.location SET temp_celsius=32000 WHERE location_id=2$$, '23514');
INSERT INTO res SELECT 'E13 stock still matches the ledger', NOT EXISTS(SELECT 1 FROM v_stock_reconciliation WHERE difference<>0), '';
SELECT id, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, info FROM res ORDER BY id;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed, count(*) AS total FROM res;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM res WHERE NOT ok) THEN RAISE EXCEPTION 'Test suite failed'; END IF; END $$;
ROLLBACK;
