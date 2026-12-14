-- Larger data set on top of 00_install_all.sql: more items, lots, movements, orders and equipment.
-- Optional. Run once, after the install, as the database owner. Dates are relative to today.
-- Run 05_tests.sql BEFORE this file: the tests expect the small sample set.
BEGIN;
SET LOCAL search_path = lab, pg_catalog;
SELECT set_config('lab.actor_id', '1', true);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM lab.item WHERE catalog_no = 'EXT-DNA-50') THEN
    RAISE EXCEPTION 'The extra data is already loaded';
  END IF;
END $$;

INSERT INTO category (name, description) VALUES
  ('Nucleic Acid Extraction', 'DNA and RNA isolation'),
  ('Cell Culture', 'Media, sera and supplements'),
  ('Electrophoresis', 'Gels, buffers and ladders'),
  ('Protective Equipment', 'Gloves, masks and clothing');

INSERT INTO supplier (name, contact_person, email, phone, lead_time_days) VALUES
  ('Delta Molecular Ltd', 'Selin Arslan', 'orders@delta-molecular.example', '+90 212 555 0141', 10),
  ('Anatolia Chemicals', 'Mert Kaya', 'sales@anatolia-chem.example', '+90 312 555 0188', 5),
  ('Nordic Cell Systems', 'Ingrid Berg', 'support@nordiccell.example', '+47 22 55 01 20', 21),
  ('Ege Medical Supply', 'Deniz Acar', 'info@egemedical.example', '+90 232 555 0107', 4);

-- ---- locations: a second lab and a chemical store
INSERT INTO location (name, location_type, temp_celsius, parent_id)
VALUES ('Lab Room B', 'ROOM', 22, NULL), ('Chemical Store', 'ROOM', 20, NULL);
INSERT INTO location (name, location_type, temp_celsius, parent_id)
SELECT v.name, v.kind, v.temp, p.location_id
FROM (VALUES
  ('Freezer -20 #2', 'FREEZER', -20, 'Lab Room B'),
  ('Freezer -80 #2', 'FREEZER', -80, 'Lab Room B'),
  ('Fridge +4 #2',   'FRIDGE',    4, 'Lab Room B'),
  ('Cabinet C2',     'CABINET',  22, 'Lab Room B'),
  ('Flammables Cabinet',     'CABINET', 20, 'Chemical Store'),
  ('Acids and Bases Cabinet','CABINET', 20, 'Chemical Store')
) v(name, kind, temp, parent)
JOIN location p ON p.name = v.parent AND p.parent_id IS NULL;

-- ---- items with their supplier, price and main storage place
CREATE TEMP TABLE new_item (
  catalog_no text, name text, kind text, category text, unit text, min_stock numeric, temp int,
  cas text, hazard text, pack int, supplier text, price numeric, place text, second_place text,
  lot_qty numeric, lots int, used numeric
) ON COMMIT DROP;

INSERT INTO new_item VALUES
 ('EXT-DNA-50','Genomic DNA extraction kit (50 prep)','REAGENT','Nucleic Acid Extraction','kit',2,4,NULL,NULL,NULL,'Delta Molecular Ltd',1850,'Fridge +4 #2','Fridge +4 #1',6,2,0.45),
 ('EXT-PLS-50','Plasmid miniprep kit (50 prep)','REAGENT','Nucleic Acid Extraction','kit',2,4,NULL,NULL,NULL,'Delta Molecular Ltd',1420,'Fridge +4 #2','Fridge +4 #1',5,1,0.40),
 ('PRK-020','Proteinase K 20 mg/mL','REAGENT','Nucleic Acid Extraction','mL',3,-20,NULL,NULL,NULL,'Alpha Biotech',310,'Freezer -20 #2','Freezer -20 #1',8,2,0.55),
 ('RNASE-A','RNase A 10 mg/mL','REAGENT','Nucleic Acid Extraction','mL',2,-20,NULL,NULL,NULL,'Alpha Biotech',275,'Freezer -20 #2','Freezer -20 #1',5,1,0.35),
 ('TRIZ-100','Acid phenol RNA isolation reagent','REAGENT','Nucleic Acid Extraction','mL',100,4,NULL,NULL,NULL,'Delta Molecular Ltd',14,'Fridge +4 #2','Fridge +4 #1',200,2,0.60),
 ('RT-KIT-100','Reverse transcription kit (100 rxn)','REAGENT','PCR Reagents','kit',2,-20,NULL,NULL,NULL,'Alpha Biotech',3200,'Freezer -20 #2','Freezer -20 #1',5,2,0.55),
 ('QPCR-SG','qPCR green master mix 2x','REAGENT','PCR Reagents','mL',10,-20,NULL,NULL,NULL,'Alpha Biotech',420,'Freezer -20 #2','Freezer -20 #1',25,2,0.65),
 ('PRM-ACTB','ACTB primer pair 10 uM','REAGENT','PCR Reagents','mL',0.5,-20,NULL,NULL,NULL,'Delta Molecular Ltd',650,'Freezer -20 #2','Freezer -20 #1',2,1,0.50),
 ('H2O-NF','Nuclease-free water','REAGENT','PCR Reagents','mL',50,4,NULL,NULL,NULL,'Beta Scientific',3,'Fridge +4 #2','Fridge +4 #1',250,2,0.55),
 ('AB-ACTIN','Anti-beta-actin antibody','REAGENT','Antibodies','vial',1,-20,NULL,NULL,NULL,'Nordic Cell Systems',4100,'Freezer -20 #2','Freezer -20 #1',4,1,0.50),
 ('AB-HRP-M','Anti-mouse IgG HRP conjugate','REAGENT','Antibodies','vial',1,4,NULL,NULL,NULL,'Nordic Cell Systems',2650,'Fridge +4 #2','Fridge +4 #1',3,1,0.60),
 ('AB-GAPDH','Anti-GAPDH antibody','REAGENT','Antibodies','vial',1,-80,NULL,NULL,NULL,'Nordic Cell Systems',4300,'Freezer -80 #2','Freezer -80 #1',3,1,0.30),
 ('DMEM-500','DMEM high glucose medium','REAGENT','Cell Culture','mL',1000,4,NULL,NULL,NULL,'Nordic Cell Systems',0.9,'Fridge +4 #2','Fridge +4 #1',3000,2,0.70),
 ('FBS-500','Fetal bovine serum','REAGENT','Cell Culture','mL',200,-20,NULL,NULL,NULL,'Nordic Cell Systems',11,'Freezer -20 #2','Freezer -20 #1',500,2,0.55),
 ('TRY-EDTA','Trypsin-EDTA 0.25%','REAGENT','Cell Culture','mL',100,-20,NULL,NULL,NULL,'Nordic Cell Systems',2.4,'Freezer -20 #2','Freezer -20 #1',300,1,0.60),
 ('PS-100X','Penicillin-streptomycin 100x','REAGENT','Cell Culture','mL',40,-20,NULL,NULL,NULL,'Nordic Cell Systems',7,'Freezer -20 #2','Freezer -20 #1',100,1,0.45),
 ('PBS-10X','PBS buffer 10x','CHEMICAL','Cell Culture','L',2,NULL,NULL,NULL,NULL,'Beta Scientific',260,'Cabinet C2','Cabinet C1',6,2,0.50),
 ('AGAR-500','Agarose, molecular biology grade','CHEMICAL','Electrophoresis','g',150,NULL,'9012-36-6',NULL,NULL,'Beta Scientific',9,'Cabinet C2','Cabinet C1',500,1,0.55),
 ('TAE-50X','TAE buffer 50x','CHEMICAL','Electrophoresis','L',1,NULL,NULL,'Irritant',NULL,'Anatolia Chemicals',340,'Cabinet C2','Cabinet C1',4,1,0.50),
 ('LAD-1KB','DNA ladder 1 kb','REAGENT','Electrophoresis','mL',0.5,-20,NULL,NULL,NULL,'Alpha Biotech',2100,'Freezer -20 #2','Freezer -20 #1',1.5,1,0.45),
 ('LOAD-6X','DNA loading dye 6x','REAGENT','Electrophoresis','mL',2,4,NULL,NULL,NULL,'Alpha Biotech',180,'Fridge +4 #2','Fridge +4 #1',10,1,0.40),
 ('STAIN-GEL','Safe DNA gel stain 10000x','REAGENT','Electrophoresis','mL',0.5,4,NULL,NULL,NULL,'Beta Scientific',1900,'Fridge +4 #2','Fridge +4 #1',1,1,0.70),
 ('IPA-100','Isopropanol','CHEMICAL','Chemicals','L',5,NULL,'67-63-0','Flammable',NULL,'Anatolia Chemicals',190,'Flammables Cabinet',NULL,15,2,0.55),
 ('MEOH-100','Methanol','CHEMICAL','Chemicals','L',3,NULL,'67-56-1','Toxic',NULL,'Anatolia Chemicals',175,'Flammables Cabinet',NULL,10,1,0.60),
 ('HCL-37','Hydrochloric acid 37%','CHEMICAL','Chemicals','L',1,NULL,'7647-01-0','Corrosive',NULL,'Anatolia Chemicals',230,'Acids and Bases Cabinet',NULL,5,1,0.30),
 ('NACL-1KG','Sodium chloride','CHEMICAL','Chemicals','g',500,NULL,'7647-14-5',NULL,NULL,'Anatolia Chemicals',0.4,'Cabinet C2','Cabinet C1',2000,1,0.40),
 ('TRIS-1KG','Tris base','CHEMICAL','Chemicals','g',300,NULL,'77-86-1','Irritant',NULL,'Anatolia Chemicals',1.6,'Cabinet C2','Cabinet C1',1000,1,0.75),
 ('TIP-10','Filter tips 10 uL (box of 96)','CONSUMABLE','Plastic Consumables','box',15,NULL,NULL,NULL,96,'Ege Medical Supply',95,'Cabinet C2','Cabinet C1',60,2,0.60),
 ('TIP-1000','Filter tips 1000 uL (box of 96)','CONSUMABLE','Plastic Consumables','box',15,NULL,NULL,NULL,96,'Ege Medical Supply',110,'Cabinet C2','Cabinet C1',50,2,0.55),
 ('PCR-PLT96','PCR plate 96-well (pack of 25)','CONSUMABLE','Plastic Consumables','pack',4,NULL,NULL,NULL,25,'Gamma Lab Supply',780,'Cabinet C2','Cabinet C1',20,1,0.65),
 ('TUBE-50','Conical tubes 50 mL (bag of 50)','CONSUMABLE','Plastic Consumables','bag',5,NULL,NULL,NULL,50,'Gamma Lab Supply',160,'Cabinet C2','Cabinet C1',30,1,0.50),
 ('PIP-SER10','Serological pipettes 10 mL (case)','CONSUMABLE','Plastic Consumables','case',2,NULL,NULL,NULL,200,'Gamma Lab Supply',640,'Cabinet C2','Cabinet C1',10,1,0.85),
 ('GLV-NIT-M','Nitrile gloves, medium (box of 100)','CONSUMABLE','Protective Equipment','box',10,NULL,NULL,NULL,100,'Ege Medical Supply',120,'Cabinet C2','Cabinet C1',80,2,0.70),
 ('GLV-NIT-L','Nitrile gloves, large (box of 100)','CONSUMABLE','Protective Equipment','box',5,NULL,NULL,NULL,100,'Ege Medical Supply',120,'Cabinet C2','Cabinet C1',40,1,0.85),
 ('MASK-FFP2','FFP2 respirator (box of 20)','CONSUMABLE','Protective Equipment','box',5,NULL,NULL,NULL,20,'Ege Medical Supply',210,'Cabinet C2','Cabinet C1',25,1,0.40);

INSERT INTO item (catalog_no, barcode, name, item_type, category_id, unit, min_stock, storage_temp_c, cas_number, hazard_class, pack_size)
SELECT n.catalog_no, '869' || lpad((100000 + row_number() OVER (ORDER BY n.catalog_no))::text, 10, '0'),
       n.name, n.kind, c.category_id, n.unit, n.min_stock, n.temp, n.cas, n.hazard, n.pack
FROM new_item n JOIN category c ON c.name = n.category;

INSERT INTO item_supplier (item_id, supplier_id, supplier_item_code, unit_price)
SELECT i.item_id, s.supplier_id, 'S-' || n.catalog_no, n.price
FROM new_item n JOIN item i USING (catalog_no) JOIN supplier s ON s.name = n.supplier;

-- ---- lots and their movement history. Stock is always the sum of the movements.
DO $$
DECLARE
  n record; k int; g int := 0; j int; issues int;
  v_item int; v_supplier int; v_lot int; v_main int; v_second int;
  v_received date; v_expiry date; v_qty numeric; v_left numeric; v_take numeric; v_move numeric;
  v_end timestamptz; v_start timestamptz; v_step interval; v_user int; v_reason text;
BEGIN
  FOR n IN SELECT * FROM new_item ORDER BY catalog_no LOOP
    SELECT item_id INTO v_item FROM lab.item WHERE catalog_no = n.catalog_no;
    SELECT supplier_id INTO v_supplier FROM lab.supplier WHERE name = n.supplier;
    SELECT location_id INTO v_main FROM lab.location WHERE name = n.place;
    SELECT location_id INTO v_second FROM lab.location WHERE name = n.second_place;
    FOR k IN 1..n.lots LOOP
      g := g + 1;
      v_received := current_date - CASE WHEN k = 1 THEN 95 + (g * 17) % 80 ELSE 18 + (g * 7) % 40 END;
      -- a few lots are close to or past expiry, most are comfortably in date
      v_expiry := current_date + CASE
        WHEN k = 1 AND n.catalog_no IN ('PRK-020', 'GLV-NIT-M') THEN -(4 + g % 9)
        WHEN k = 1 AND n.catalog_no IN ('QPCR-SG', 'DMEM-500', 'EXT-DNA-50') THEN 9 + g % 18
        WHEN k = 1 THEN 70 + (g * 23) % 200
        ELSE 240 + (g * 31) % 420 END;
      v_qty := n.lot_qty;
      INSERT INTO lab.lot (item_id, supplier_id, lot_no, received_date, expiry_date, initial_qty)
      VALUES (v_item, v_supplier, upper(left(n.catalog_no, 3)) || '-' || to_char(v_received, 'YYMM') || '-' || k,
              v_received, v_expiry, v_qty)
      RETURNING lot_id INTO v_lot;

      v_start := v_received + time '09:15';
      INSERT INTO lab.stock_transaction (lot_id, location_id, txn_type, quantity, user_id, txn_time, reason)
      VALUES (v_lot, v_main, 'RECEIPT', v_qty, CASE WHEN g % 4 = 0 THEN 2 ELSE 3 END, v_start, 'goods receipt');

      -- usage between receipt and today (or expiry); newer lots are used less
      v_end := LEAST(now() - interval '1 day', v_expiry + time '00:00' - interval '1 day');
      issues := 2 + g % 4;
      v_step := (v_end - v_start) / (issues + 1);
      v_left := v_qty;
      v_take := round(v_qty * n.used / CASE WHEN k = 1 THEN 1 ELSE 2.5 END / issues, 2);
      IF n.unit IN ('kit', 'vial', 'box', 'pack', 'bag', 'case') THEN v_take := GREATEST(1, floor(v_take)); END IF;
      FOR j IN 1..issues LOOP
        EXIT WHEN v_left < v_take OR v_take <= 0;
        v_reason := (ARRAY['Routine diagnostics','PCR setup','Extraction run','Cell passage','Quality control','Method validation'])[1 + (g + j) % 6];
        v_user := CASE WHEN (g + j) % 7 = 0 THEN 2 ELSE 3 END;
        INSERT INTO lab.stock_transaction (lot_id, location_id, txn_type, quantity, user_id, txn_time, reason)
        VALUES (v_lot, v_main, 'ISSUE', v_take, v_user,
                date_trunc('day', v_start + v_step * j) + make_interval(hours => 8 + (g + j * 3) % 9, mins => (g * 13 + j * 7) % 60), v_reason);
        v_left := v_left - v_take;
      END LOOP;

      -- part of some lots is kept at a second place
      v_move := 0;
      IF v_second IS NOT NULL AND g % 3 = 0 AND v_left >= 2 THEN
        v_move := floor(v_left / 3);
        IF v_move > 0 THEN
          INSERT INTO lab.stock_transaction (lot_id, location_id, to_location_id, txn_type, quantity, user_id, txn_time, reason)
          VALUES (v_lot, v_main, v_second, 'TRANSFER', v_move, 3, now() - make_interval(days => 1 + g % 20), 'Moved to the working area');
          v_left := v_left - v_move;
        END IF;
      END IF;

      -- an expired lot is partly discarded; the rest waits for disposal
      IF v_expiry < current_date AND v_left >= 2 THEN
        v_take := floor(v_left / 2);
        INSERT INTO lab.stock_transaction (lot_id, location_id, txn_type, quantity, user_id, txn_time, reason)
        VALUES (v_lot, v_main, 'DISPOSAL', v_take, 2, now() - interval '1 day', 'Expired');
        v_left := v_left - v_take;
      END IF;

      INSERT INTO lab.stock (lot_id, location_id, quantity) VALUES (v_lot, v_main, v_left);
      IF v_move > 0 THEN
        INSERT INTO lab.stock (lot_id, location_id, quantity) VALUES (v_lot, v_second, v_move);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- ---- purchase orders in every state
DO $$
DECLARE
  o record; v_po int; v_line int; r record;
BEGIN
  FOR o IN SELECT * FROM (VALUES
      ('Delta Molecular Ltd', 'RECEIVED', 74), ('Ege Medical Supply', 'RECEIVED', 41),
      ('Nordic Cell Systems', 'APPROVED', 12), ('Anatolia Chemicals', 'SUBMITTED', 4),
      ('Gamma Lab Supply', 'DRAFT', 1),        ('Beta Scientific', 'CANCELLED', 33)
    ) v(supplier, status, days_ago) LOOP
    INSERT INTO lab.purchase_order (supplier_id, created_by, order_date, expected_date)
    SELECT supplier_id, 3, current_date - o.days_ago, current_date - o.days_ago + lead_time_days
    FROM lab.supplier WHERE name = o.supplier RETURNING po_id INTO v_po;
    v_line := 0;
    FOR r IN SELECT i.item_id, n.price, n.lot_qty FROM new_item n JOIN lab.item i USING (catalog_no)
             WHERE n.supplier = o.supplier ORDER BY n.catalog_no LIMIT 3 LOOP
      v_line := v_line + 1;
      INSERT INTO lab.po_line (po_id, line_no, item_id, quantity, unit_price) VALUES (v_po, v_line, r.item_id, r.lot_qty, r.price);
    END LOOP;
    IF o.status IN ('SUBMITTED', 'APPROVED', 'RECEIVED') THEN
      UPDATE lab.purchase_order SET status = 'SUBMITTED' WHERE po_id = v_po;
    END IF;
    IF o.status IN ('APPROVED', 'RECEIVED') THEN
      UPDATE lab.purchase_order SET status = 'APPROVED', approved_by = 2 WHERE po_id = v_po;
    END IF;
    IF o.status = 'RECEIVED' THEN UPDATE lab.purchase_order SET status = 'RECEIVED' WHERE po_id = v_po; END IF;
    IF o.status = 'CANCELLED' THEN UPDATE lab.purchase_order SET status = 'CANCELLED' WHERE po_id = v_po; END IF;
  END LOOP;
END $$;

-- ---- equipment and its maintenance plan
INSERT INTO equipment (name, serial_no, location_id, status, purchase_date)
SELECT v.name, v.serial, l.location_id, v.status, current_date - v.age
FROM (VALUES
  ('Thermal cycler',            'TC-2041',  'Lab Room B', 'ACTIVE',       820),
  ('Spectrophotometer',         'SP-0318',  'Lab Room B', 'ACTIVE',       600),
  ('Biosafety cabinet class II','BSC-1107', 'Lab Room B', 'ACTIVE',       1100),
  ('CO2 incubator',             'INC-0552', 'Lab Room B', 'ACTIVE',       940),
  ('Gel documentation system',  'GD-0077',  'Lab Room A', 'MAINTENANCE',  1500),
  ('Analytical balance',        'BAL-3390', 'Lab Room A', 'ACTIVE',       420),
  ('Autoclave',                 'AC-0093',  'Chemical Store', 'RETIRED',  3200)
) v(name, serial, room, status, age)
JOIN location l ON l.name = v.room AND l.parent_id IS NULL;

INSERT INTO maintenance (equipment_id, maint_type, due_date, done_date, performed_by, notes)
SELECT e.equipment_id, v.kind, current_date + v.due,
       CASE WHEN v.done THEN current_date + v.due + 1 END, CASE WHEN v.done THEN 3 END, v.notes
FROM (VALUES
  ('TC-2041',  'CALIBRATION', -60, true,  'Block temperature verified'),
  ('TC-2041',  'CALIBRATION', 120, false, NULL),
  ('SP-0318',  'CALIBRATION',  14, false, 'Annual wavelength check'),
  ('BSC-1107', 'MAINTENANCE', -30, true,  'HEPA filter test passed'),
  ('BSC-1107', 'MAINTENANCE', 150, false, NULL),
  ('INC-0552', 'MAINTENANCE',  -5, false, 'Water tray and sensor service'),
  ('GD-0077',  'REPAIR',       -2, false, 'UV lamp replacement ordered'),
  ('BAL-3390', 'CALIBRATION',  45, false, NULL)
) v(serial, kind, due, done, notes)
JOIN equipment e ON e.serial_no = v.serial;

CALL lab.sp_refresh_alerts();
COMMIT;

SELECT (SELECT count(*) FROM lab.item)              AS items,
       (SELECT count(*) FROM lab.lot)               AS lots,
       (SELECT count(*) FROM lab.stock_transaction) AS movements,
       (SELECT count(*) FROM lab.location)          AS locations,
       (SELECT count(*) FROM lab.equipment)         AS equipment,
       (SELECT count(*) FROM lab.purchase_order)    AS orders,
       (SELECT count(*) FROM lab.v_stock_reconciliation WHERE difference <> 0) AS stock_mismatches;
SELECT alert_type, count(*) FROM lab.alert WHERE status = 'OPEN' GROUP BY 1 ORDER BY 1;
