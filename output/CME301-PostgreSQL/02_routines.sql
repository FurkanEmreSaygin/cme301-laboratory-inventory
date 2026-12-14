-- CME301 business rules, atomic stock operations, alerts and audit.
BEGIN;
SET LOCAL search_path=lab,pg_catalog;

CREATE FUNCTION fn_validate_qty(p_qty numeric) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
 IF p_qty IS NULL OR p_qty::text IN ('NaN','Infinity','-Infinity') OR p_qty<=0 OR round(p_qty,2)<>p_qty THEN
   RAISE EXCEPTION 'Quantity must be positive with at most two decimal places' USING ERRCODE='22023';
 END IF;
END $$;

-- Who may vouch for an application user number:
--   reagentry_app : the GUI server's limited login; it authenticates the user itself
--   database owner: maintenance and test scripts (postgres)
--   anyone else   : only the app_user row whose db_login equals the PostgreSQL login
CREATE FUNCTION fn_is_owner() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT session_user = pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database();
$$;

-- The user a change is attributed to. lab.actor_id is a plain setting that any session can write,
-- so it is trusted only from reagentry_app and the owner.
-- An individual login speaks for its app_user only while its PostgreSQL memberships do not exceed that user's role
-- (after a demotion the DBA must also REVOKE the old lab role from the login).
CREATE FUNCTION fn_login_fits(p_role_id smallint) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT NOT EXISTS(SELECT 1 FROM (VALUES (1,'lab_admin'),(2,'lab_manager'),(3,'lab_technician'),(4,'lab_viewer')) r(id,name)
   JOIN pg_roles g ON g.rolname=r.name WHERE r.id<>p_role_id AND pg_has_role(session_user,g.oid,'MEMBER'));
$$;

CREATE FUNCTION fn_current_actor() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE actor integer;
BEGIN
 IF session_user='reagentry_app' OR fn_is_owner() THEN
   actor:=NULLIF(current_setting('lab.actor_id',true),'')::integer;
   IF actor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app_user WHERE user_id=actor) THEN actor:=NULL; END IF;
 ELSE
   SELECT user_id INTO actor FROM app_user WHERE db_login=session_user AND is_active AND fn_login_fits(role_id);
 END IF;
 RETURN actor;
END $$;

CREATE FUNCTION fn_actor(p_user_id integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE u app_user%ROWTYPE; v_role text; v_prev text;
BEGIN
 SELECT * INTO u FROM app_user WHERE user_id=p_user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown user %',p_user_id USING ERRCODE='23503'; END IF;
 IF NOT u.is_active THEN RAISE EXCEPTION 'Inactive user' USING ERRCODE='42501'; END IF;
 IF session_user<>'reagentry_app' AND NOT fn_is_owner() AND u.db_login IS DISTINCT FROM session_user THEN
   RAISE EXCEPTION 'Actor does not match database login' USING ERRCODE='42501';
 END IF;
 IF session_user<>'reagentry_app' AND NOT fn_is_owner() AND NOT fn_login_fits(u.role_id) THEN
   RAISE EXCEPTION 'Database login has more rights than the application role' USING ERRCODE='42501';
 END IF;
 -- One request of the application acts for one user only.
 v_prev:=NULLIF(current_setting('lab.actor_id',true),'');
 IF session_user='reagentry_app' AND v_prev IS NOT NULL AND v_prev<>p_user_id::text THEN
   RAISE EXCEPTION 'Actor cannot change inside a request' USING ERRCODE='42501';
 END IF;
 v_role:=current_setting('role',true);
 IF v_role IN ('lab_admin','lab_manager','lab_technician','lab_viewer') AND
    u.role_id<>(CASE v_role WHEN 'lab_admin' THEN 1 WHEN 'lab_manager' THEN 2 WHEN 'lab_technician' THEN 3 ELSE 4 END) THEN
   RAISE EXCEPTION 'Actor role mismatch' USING ERRCODE='42501';
 END IF;
 PERFORM set_config('lab.actor_id',p_user_id::text,true);
END $$;

CREATE FUNCTION fn_location_cycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 PERFORM pg_advisory_xact_lock(301,1);
 IF NEW.parent_id IS NOT NULL AND EXISTS(
   WITH RECURSIVE ancestors AS (
     SELECT location_id,parent_id FROM location WHERE location_id=NEW.parent_id
     UNION SELECT l.location_id,l.parent_id FROM location l JOIN ancestors a ON l.location_id=a.parent_id
   ) SELECT 1 FROM ancestors WHERE location_id=NEW.location_id
 ) THEN RAISE EXCEPTION 'Location hierarchy cannot contain a cycle' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_location_cycle BEFORE INSERT OR UPDATE OF parent_id ON location
 FOR EACH ROW EXECUTE FUNCTION fn_location_cycle();

CREATE FUNCTION fn_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE before_data jsonb; after_data jsonb; actor integer; rid text;
BEGIN
 IF TG_OP<>'INSERT' THEN before_data:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN after_data:=to_jsonb(NEW); END IF;
 -- Password hashes are deliberately excluded from audit payloads.
 before_data:=before_data-'password_hash'; after_data:=after_data-'password_hash';
 actor:=fn_current_actor();
 -- NULL ("system") is accepted only for owner maintenance and the application's timed alert refresh.
 IF actor IS NULL AND NOT fn_is_owner() AND NOT (session_user='reagentry_app' AND TG_TABLE_NAME='alert') THEN
   RAISE EXCEPTION 'Change cannot be attributed to an application user' USING ERRCODE='42501';
 END IF;
 SELECT string_agg(COALESCE(after_data,before_data)->>k,':') INTO rid FROM unnest(TG_ARGV) k;
 INSERT INTO audit_log(user_id,table_name,record_id,action,old_value,new_value)
 VALUES(actor,TG_TABLE_NAME,COALESCE(rid,'?'),TG_OP,before_data,after_data);
 RETURN NULL;
END $$;
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('role','role_id',NULL),('app_user','user_id',NULL),('category','category_id',NULL),
 ('item','item_id',NULL),('supplier','supplier_id',NULL),('item_supplier','item_id','supplier_id'),
 ('location','location_id',NULL),('lot','lot_id',NULL),('stock','lot_id','location_id'),
 ('stock_transaction','txn_id',NULL),('alert','alert_id',NULL),('purchase_order','po_id',NULL),
 ('po_line','po_id','line_no'),('equipment','equipment_id',NULL),('maintenance','maint_id',NULL)
 ) x(t,k1,k2) LOOP
 EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON lab.%I FOR EACH ROW EXECUTE FUNCTION lab.fn_audit(%L%s)',
 'tr_audit_'||r.t,r.t,r.k1,CASE WHEN r.k2 IS NULL THEN '' ELSE ','||quote_literal(r.k2) END);
 END LOOP;
END $$;

-- p_item_id limits the work to one item (used after a stock movement); NULL scans everything.
CREATE PROCEDURE sp_refresh_alerts_for(p_item_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 INSERT INTO alert(alert_type,item_id,message)
 SELECT 'LOW_STOCK',item_id,'Available stock below minimum: '||catalog_no FROM v_low_stock
 WHERE p_item_id IS NULL OR item_id=p_item_id
 ON CONFLICT DO NOTHING;
 INSERT INTO alert(alert_type,lot_id,message)
 SELECT CASE WHEN l.expiry_date<current_date THEN 'EXPIRED' ELSE 'EXPIRY_SOON' END,l.lot_id,
        'Expiry check: lot '||l.lot_no||' / '||l.expiry_date
 FROM lot l WHERE (p_item_id IS NULL OR l.item_id=p_item_id) AND l.expiry_date<=current_date+30
   AND EXISTS(SELECT 1 FROM stock s WHERE s.lot_id=l.lot_id AND s.quantity>0)
 ON CONFLICT DO NOTHING;
 UPDATE alert a SET status='RESOLVED',resolved_at=now()
 WHERE a.status IN ('OPEN','ACKNOWLEDGED')
  AND (p_item_id IS NULL OR a.item_id=p_item_id OR a.lot_id IN (SELECT lot_id FROM lot WHERE item_id=p_item_id))
  AND (
  (a.alert_type='LOW_STOCK' AND NOT EXISTS(SELECT 1 FROM v_low_stock v WHERE v.item_id=a.item_id)) OR
  (a.alert_type='EXPIRY_SOON' AND NOT EXISTS(SELECT 1 FROM lot l JOIN stock s USING(lot_id) WHERE l.lot_id=a.lot_id AND l.expiry_date BETWEEN current_date AND current_date+30 AND s.quantity>0)) OR
  (a.alert_type='EXPIRED' AND NOT EXISTS(SELECT 1 FROM lot l JOIN stock s USING(lot_id) WHERE l.lot_id=a.lot_id AND l.expiry_date<current_date AND s.quantity>0))
 );
END $$;

CREATE PROCEDURE sp_refresh_alerts()
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 CALL sp_refresh_alerts_for(NULL);
END $$;

CREATE PROCEDURE sp_issue_stock(p_item_id integer,p_qty numeric,p_user_id integer,p_reason text DEFAULT NULL)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE r record; remaining numeric:=p_qty; take_qty numeric;
BEGIN
 PERFORM fn_validate_qty(p_qty); PERFORM fn_actor(p_user_id);
 PERFORM 1 FROM item WHERE item_id=p_item_id AND is_active FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive item %',p_item_id USING ERRCODE='23503'; END IF;
 FOR r IN SELECT s.lot_id,s.location_id,s.quantity FROM stock s JOIN lot l USING(lot_id)
   WHERE l.item_id=p_item_id AND s.quantity>0 AND l.expiry_date>=current_date
   ORDER BY l.expiry_date,l.lot_id,s.location_id FOR UPDATE OF s FOR SHARE OF l LOOP
   take_qty:=LEAST(remaining,r.quantity);
   UPDATE stock SET quantity=quantity-take_qty WHERE lot_id=r.lot_id AND location_id=r.location_id;
   INSERT INTO stock_transaction(lot_id,location_id,txn_type,quantity,user_id,reason)
     VALUES(r.lot_id,r.location_id,'ISSUE',take_qty,p_user_id,p_reason);
   remaining:=remaining-take_qty; EXIT WHEN remaining=0;
 END LOOP;
 IF remaining>0 THEN RAISE EXCEPTION 'Insufficient unexpired stock: short by %',remaining; END IF;
 CALL sp_refresh_alerts_for(p_item_id);
END $$;

CREATE PROCEDURE sp_receive_stock(p_item_id integer,p_lot_no varchar,p_supplier_id integer,p_expiry date,
 p_qty numeric,p_location_id integer,p_user_id integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE r lot%ROWTYPE; v_lot integer;
BEGIN
 PERFORM fn_validate_qty(p_qty); PERFORM fn_actor(p_user_id);
 IF p_expiry IS NULL OR p_expiry<=current_date OR p_lot_no IS NULL OR btrim(p_lot_no)='' THEN
   RAISE EXCEPTION 'Receipt requires a nonempty lot number and future expiry date' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM item WHERE item_id=p_item_id AND is_active FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive item' USING ERRCODE='23503'; END IF;
 SELECT * INTO r FROM lot WHERE item_id=p_item_id AND lot_no=p_lot_no FOR NO KEY UPDATE;
 IF FOUND THEN
   IF r.expiry_date IS DISTINCT FROM p_expiry OR r.supplier_id IS DISTINCT FROM p_supplier_id THEN
     RAISE EXCEPTION 'Existing lot expiry or supplier differs' USING ERRCODE='22023'; END IF;
   v_lot:=r.lot_id;
 ELSE
   INSERT INTO lot(item_id,supplier_id,lot_no,expiry_date,initial_qty)
     VALUES(p_item_id,p_supplier_id,p_lot_no,p_expiry,p_qty) RETURNING lot_id INTO v_lot;
 END IF;
 INSERT INTO stock(lot_id,location_id,quantity) VALUES(v_lot,p_location_id,p_qty)
 ON CONFLICT(lot_id,location_id) DO UPDATE SET quantity=stock.quantity+EXCLUDED.quantity;
 INSERT INTO stock_transaction(lot_id,location_id,txn_type,quantity,user_id,reason)
 VALUES(v_lot,p_location_id,'RECEIPT',p_qty,p_user_id,'goods receipt');
 CALL sp_refresh_alerts_for(p_item_id);
END $$;

CREATE PROCEDURE sp_transfer_stock(p_lot_id integer,p_from integer,p_to integer,p_qty numeric,p_user_id integer,p_reason text DEFAULT NULL)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE v_item integer; v_qty numeric;
BEGIN
 PERFORM fn_validate_qty(p_qty); PERFORM fn_actor(p_user_id);
 IF p_from IS NULL OR p_to IS NULL OR p_from=p_to THEN RAISE EXCEPTION 'Transfer locations must differ' USING ERRCODE='22023'; END IF;
 SELECT item_id INTO v_item FROM lot WHERE lot_id=p_lot_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown lot' USING ERRCODE='23503'; END IF;
 PERFORM 1 FROM item WHERE item_id=v_item FOR NO KEY UPDATE;
 SELECT quantity INTO v_qty FROM stock WHERE lot_id=p_lot_id AND location_id=p_from FOR UPDATE;
 IF v_qty IS NULL OR v_qty<p_qty THEN RAISE EXCEPTION 'Insufficient source stock'; END IF;
 UPDATE stock SET quantity=quantity-p_qty WHERE lot_id=p_lot_id AND location_id=p_from;
 INSERT INTO stock(lot_id,location_id,quantity) VALUES(p_lot_id,p_to,p_qty)
 ON CONFLICT(lot_id,location_id) DO UPDATE SET quantity=stock.quantity+EXCLUDED.quantity;
 INSERT INTO stock_transaction(lot_id,location_id,to_location_id,txn_type,quantity,user_id,reason)
 VALUES(p_lot_id,p_from,p_to,'TRANSFER',p_qty,p_user_id,p_reason);
 CALL sp_refresh_alerts_for(v_item);
END $$;

CREATE PROCEDURE sp_dispose_stock(p_lot_id integer,p_location integer,p_qty numeric,p_user_id integer,p_reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE v_item integer; v_qty numeric;
BEGIN
 PERFORM fn_validate_qty(p_qty); PERFORM fn_actor(p_user_id);
 IF p_reason IS NULL OR btrim(p_reason)='' THEN RAISE EXCEPTION 'Disposal reason is required' USING ERRCODE='22023'; END IF;
 SELECT item_id INTO v_item FROM lot WHERE lot_id=p_lot_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown lot' USING ERRCODE='23503'; END IF;
 PERFORM 1 FROM item WHERE item_id=v_item FOR NO KEY UPDATE;
 SELECT quantity INTO v_qty FROM stock WHERE lot_id=p_lot_id AND location_id=p_location FOR UPDATE;
 IF v_qty IS NULL OR v_qty<p_qty THEN RAISE EXCEPTION 'Insufficient stock for disposal'; END IF;
 UPDATE stock SET quantity=quantity-p_qty WHERE lot_id=p_lot_id AND location_id=p_location;
 INSERT INTO stock_transaction(lot_id,location_id,txn_type,quantity,user_id,reason)
 VALUES(p_lot_id,p_location,'DISPOSAL',p_qty,p_user_id,p_reason);
 CALL sp_refresh_alerts_for(v_item);
END $$;

-- Storage temperature: an item with a required temperature may only be placed where the
-- location temperature is within 5 degrees of it. Taking stock out is always allowed.
CREATE FUNCTION fn_temp_ok(p_required smallint,p_actual smallint) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
 SELECT p_required IS NULL OR (p_actual IS NOT NULL AND abs(p_actual::integer-p_required)<=5);
$$;

CREATE FUNCTION fn_stock_temp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE v_req smallint; v_act smallint; v_catalog text; v_location text;
BEGIN
 IF NEW.quantity<=0 THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW.lot_id=OLD.lot_id AND NEW.location_id=OLD.location_id AND NEW.quantity<=OLD.quantity THEN RETURN NEW; END IF;
 END IF;
 SELECT i.storage_temp_c,i.catalog_no INTO v_req,v_catalog
   FROM lot l JOIN item i USING(item_id) WHERE l.lot_id=NEW.lot_id FOR SHARE OF i;
 SELECT temp_celsius,name INTO v_act,v_location FROM location WHERE location_id=NEW.location_id FOR SHARE;
 IF NOT fn_temp_ok(v_req,v_act) THEN
   RAISE EXCEPTION '% needs % C but % is at % C (allowed difference 5 C)',v_catalog,v_req,v_location,COALESCE(v_act::text,'unknown')
     USING ERRCODE='23514', CONSTRAINT='ck_storage_temp';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_stock_temp BEFORE INSERT OR UPDATE ON stock FOR EACH ROW EXECUTE FUNCTION fn_stock_temp();

CREATE FUNCTION fn_location_temp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 PERFORM pg_advisory_xact_lock(301,2);  -- one temperature edit at a time (item or location)
 IF EXISTS(SELECT 1 FROM stock s JOIN lot l USING(lot_id) JOIN item i USING(item_id)
   WHERE s.location_id=NEW.location_id AND s.quantity>0 AND NOT fn_temp_ok(i.storage_temp_c,NEW.temp_celsius)) THEN
   RAISE EXCEPTION 'Stock stored here needs a different temperature; move it first' USING ERRCODE='23514', CONSTRAINT='ck_storage_temp';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_location_temp BEFORE UPDATE OF temp_celsius ON location FOR EACH ROW EXECUTE FUNCTION fn_location_temp();

CREATE FUNCTION fn_item_temp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 PERFORM pg_advisory_xact_lock(301,2);
 IF EXISTS(SELECT 1 FROM stock s JOIN lot l USING(lot_id) JOIN location loc USING(location_id)
   WHERE l.item_id=NEW.item_id AND s.quantity>0 AND NOT fn_temp_ok(NEW.storage_temp_c,loc.temp_celsius)) THEN
   RAISE EXCEPTION 'Current stock of this item is stored at another temperature; move it first' USING ERRCODE='23514', CONSTRAINT='ck_storage_temp';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_item_temp BEFORE UPDATE OF storage_temp_c ON item FOR EACH ROW EXECUTE FUNCTION fn_item_temp();

-- A lot keeps its item: moving it would rewrite history and bypass the temperature rule.
CREATE FUNCTION fn_lot_item_fixed() RETURNS trigger
LANGUAGE plpgsql SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 IF NEW.item_id<>OLD.item_id THEN RAISE EXCEPTION 'The item of a lot cannot be changed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_lot_item_fixed BEFORE UPDATE OF item_id ON lot FOR EACH ROW EXECUTE FUNCTION fn_lot_item_fixed();

-- Alerts follow edits of their inputs at once, not only at the next timed scan.
CREATE FUNCTION fn_alert_inputs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 -- Owner bulk loads (no actor) refresh once at the end instead.
 IF TG_OP='INSERT' AND fn_current_actor() IS NULL THEN RETURN NULL; END IF;
 CALL sp_refresh_alerts_for(NEW.item_id);
 RETURN NULL;
END $$;
CREATE TRIGGER tr_item_alerts AFTER INSERT OR UPDATE OF min_stock,is_active ON item FOR EACH ROW EXECUTE FUNCTION fn_alert_inputs();
CREATE TRIGGER tr_lot_alerts AFTER UPDATE OF expiry_date ON lot FOR EACH ROW EXECUTE FUNCTION fn_alert_inputs();

-- Purchase order life cycle: DRAFT -> SUBMITTED -> APPROVED -> RECEIVED, or CANCELLED before receipt.
CREATE FUNCTION fn_po_flow() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE actor integer:=fn_current_actor(); owner_session boolean:=fn_is_owner();
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'DRAFT' OR (NEW.approved_by IS NOT NULL AND NEW.approved_by<>NEW.created_by) THEN
     RAISE EXCEPTION 'A new purchase order starts as an unapproved DRAFT' USING ERRCODE='23514'; END IF;
   IF NOT owner_session AND NEW.created_by IS DISTINCT FROM actor THEN
     RAISE EXCEPTION 'created_by must be the signed-in user' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.status<>OLD.status AND NOT (
      (OLD.status='DRAFT'     AND NEW.status IN ('SUBMITTED','CANCELLED')) OR
      (OLD.status='SUBMITTED' AND NEW.status IN ('APPROVED','CANCELLED'))  OR
      (OLD.status='APPROVED'  AND NEW.status IN ('RECEIVED','CANCELLED'))) THEN
   RAISE EXCEPTION 'Purchase order cannot go from % to %',OLD.status,NEW.status USING ERRCODE='23514'; END IF;
 IF NEW.created_by<>OLD.created_by OR (OLD.status<>'DRAFT' AND NEW.supplier_id<>OLD.supplier_id) THEN
   RAISE EXCEPTION 'Creator and supplier of a submitted order are fixed' USING ERRCODE='23514'; END IF;
 IF OLD.status='SUBMITTED' AND NEW.status='APPROVED' THEN
   IF NEW.approved_by IS NULL THEN
     RAISE EXCEPTION 'Approval needs approved_by' USING ERRCODE='23514'; END IF;
   IF NOT owner_session AND NEW.approved_by IS DISTINCT FROM actor THEN
     RAISE EXCEPTION 'approved_by must be the signed-in user' USING ERRCODE='42501'; END IF;
 ELSIF NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
   RAISE EXCEPTION 'approved_by is set only when a submitted order is approved' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_po_flow BEFORE INSERT OR UPDATE ON purchase_order FOR EACH ROW EXECUTE FUNCTION fn_po_flow();

CREATE FUNCTION fn_po_line_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE v_status text; v_po integer;
BEGIN
 FOREACH v_po IN ARRAY CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.po_id] WHEN 'DELETE' THEN ARRAY[OLD.po_id]
                            ELSE ARRAY[OLD.po_id,NEW.po_id] END LOOP
   -- A missing parent means the whole order is being deleted (cascade).
   SELECT status INTO v_status FROM purchase_order WHERE po_id=v_po FOR SHARE;
   IF FOUND AND v_status<>'DRAFT' THEN
     RAISE EXCEPTION 'Order lines can change only while the order is a DRAFT' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tr_po_line_lock BEFORE INSERT OR UPDATE OR DELETE ON po_line FOR EACH ROW EXECUTE FUNCTION fn_po_line_lock();

-- Sign-in functions: the only way reagentry_app reads or changes app_user without taking a role.
CREATE FUNCTION fn_auth_lookup(p_username text)
RETURNS TABLE(user_id integer,username varchar,full_name varchar,email varchar,role_id smallint,is_active boolean,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
 SELECT user_id,username,full_name,email,role_id,is_active,password_hash FROM app_user WHERE username=p_username;
$$;

CREATE FUNCTION fn_auth_by_id(p_user_id integer)
RETURNS TABLE(user_id integer,username varchar,full_name varchar,email varchar,role_id smallint,is_active boolean,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
 SELECT user_id,username,full_name,email,role_id,is_active,password_hash FROM app_user WHERE user_id=p_user_id;
$$;

-- Counts the attempt BEFORE the password is checked, so parallel guesses cannot pass the lock.
-- Returns the new counter, or NULL when the account is already locked.
CREATE FUNCTION fn_auth_attempt(p_user_id integer,p_lock_after integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$
DECLARE n integer;
BEGIN
 PERFORM set_config('lab.actor_id',p_user_id::text,true);
 UPDATE app_user SET failed_logins=failed_logins+1
  WHERE user_id=p_user_id AND failed_logins<p_lock_after RETURNING failed_logins INTO n;
 RETURN n;
END $$;

CREATE FUNCTION fn_auth_success(p_user_id integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 PERFORM set_config('lab.actor_id',p_user_id::text,true);
 UPDATE app_user SET failed_logins=0 WHERE user_id=p_user_id;
END $$;

-- Own password only: the caller must already act as that user (fn_actor).
CREATE FUNCTION fn_set_own_password(p_user_id integer,p_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=lab,pg_catalog,pg_temp AS $$ BEGIN
 IF fn_current_actor() IS DISTINCT FROM p_user_id THEN
   RAISE EXCEPTION 'A user may change only their own password' USING ERRCODE='42501'; END IF;
 UPDATE app_user SET password_hash=p_hash WHERE user_id=p_user_id;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA lab FROM PUBLIC;
REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA lab FROM PUBLIC;
COMMIT;
