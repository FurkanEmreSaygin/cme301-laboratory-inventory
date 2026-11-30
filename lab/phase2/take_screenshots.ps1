# Runs every lab test for real with psql and saves its console output (statement, result, error, SQLSTATE)
# as a terminal-style PNG in lab_phase2\screenshots (backup evidence). Each image is labelled as an automatic
# psql capture with the time of the run. Asks for the postgres password once; it stays in this process.
# Nothing changes permanently: wrong-data tests are refused, demo blocks end with ROLLBACK, and the
# lab_intern demo role is created at the start and dropped at the end.
# Usage: powershell -ExecutionPolicy Bypass -File "F:\Projeler\Database Management\lab_phase2\take_screenshots.ps1"
$ErrorActionPreference = 'Stop'
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$db   = 'cme301_lab'
$dir  = $PSScriptRoot
$shots = Join-Path $dir 'screenshots'
$tmp   = Join-Path $env:TEMP 'cme301_shots'
New-Item -ItemType Directory -Force $shots, $tmp | Out-Null
Add-Type -AssemblyName System.Drawing
# -RenderOnly: redraw the PNGs from the psql output of the last run (no database access, no password).
$renderOnly = $args -contains '-RenderOnly'

if (-not $renderOnly) {
    $sec = Read-Host 'postgres password' -AsSecureString
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}
$env:PGCLIENTENCODING = 'UTF8'; $env:LC_MESSAGES = 'C'; $env:PGHOST = 'localhost'; $env:PGUSER = 'postgres'
$utf8 = New-Object Text.UTF8Encoding $false

function Invoke-Hidden([string]$sql) {
    if ($renderOnly) { return }
    $f = Join-Path $tmp 'hidden.sql'; [IO.File]::WriteAllText($f, $sql, $utf8)
    & $psql -d $db -X -q -v ON_ERROR_STOP=1 -f $f | Out-Null
}

# Draws the captured console text like a terminal window and saves it as PNG.
function Save-Png([string]$name, [string[]]$lines, [datetime]$when = (Get-Date)) {
    $font  = New-Object Drawing.Font 'Consolas', 13, ([Drawing.FontStyle]::Regular), ([Drawing.GraphicsUnit]::Pixel)
    $bold  = New-Object Drawing.Font 'Consolas', 13, ([Drawing.FontStyle]::Bold), ([Drawing.GraphicsUnit]::Pixel)
    $lh = 18; $pad = 14; $bar = 30
    $stamp = "psql capture  |  $name.png  |  run at " + $when.ToString('yyyy-MM-dd HH:mm:ss') + "  |  take_screenshots.ps1"
    # Width = widest line as DrawString really draws it (bold, so error lines also fit).
    $probe = New-Object Drawing.Bitmap 1, 1; $pg = [Drawing.Graphics]::FromImage($probe)
    $maxw = 700
    foreach ($ln in (@($stamp) + $lines)) { $maxw = [Math]::Max($maxw, $pg.MeasureString($ln, $bold).Width) }
    $pg.Dispose(); $probe.Dispose()
    $w = [int]($maxw + 2 * $pad + 10); $h = [int]($bar + $lines.Count * $lh + 2 * $pad)
    $bmp = New-Object Drawing.Bitmap $w, $h
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::ClearTypeGridFit
    $g.Clear([Drawing.Color]::FromArgb(12, 12, 12))
    $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(45, 45, 48))), 0, 0, $w, $bar)
    $g.DrawString($stamp, $font, (New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(200, 200, 200))), $pad, 7)
    $normal = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(204, 204, 204))
    $red    = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(241, 76, 76))
    $yellow = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(229, 192, 123))
    $cyan   = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(97, 214, 214))
    $y = $bar + $pad
    foreach ($ln in $lines) {
        $b = $normal; $f = $font
        if ($ln -match '(^|:\s*)ERROR:|^psql:.*ERROR') { $b = $red; $f = $bold }
        elseif ($ln -match '^SQLSTATE of the last statement') { $b = $yellow; $f = $bold }
        elseif ($ln -match '^(=+|COME301 Group 1|database:)') { $b = $cyan }
        $g.DrawString($ln, $f, $b, $pad, $y); $y += $lh
    }
    $g.Dispose(); $bmp.Save((Join-Path $shots "$name.png"), [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}

function Save-Shot([string]$name, [string]$title, [string]$sql, [string]$role = '', [int]$lines = 0) {
    $head = "\pset pager off`n\set VERBOSITY default`n\set SHOW_CONTEXT never`n"
    $head += "\echo '======================================================================'`n"
    $head += "\echo 'COME301 Group 1 - Reagentry | $title'`n"
    $head += "\echo 'database:' :DBNAME ' | login:' :USER ' | psql' :VERSION_NAME`n"
    $head += "\echo '======================================================================'`n"
    $head += "SET search_path = lab, pg_catalog;`n"
    if ($role) { $head += "SET ROLE $role;`n" }
    $body = $head + $sql + "`n\echo 'SQLSTATE of the last statement:' :LAST_ERROR_SQLSTATE`n"
    if ($role) { $body += "RESET ROLE;`n" }
    $f = Join-Path $tmp "$name.sql"; $o = Join-Path $tmp "$name.txt"
    [IO.File]::WriteAllText($f, $body, $utf8)
    # cmd merges stdout and stderr into one file so errors stay next to their statement.
    if (-not $renderOnly) { cmd /c "`"$psql`" -d $db -X -q -e -f `"$f`" > `"$o`" 2>&1" }
    $text = [IO.File]::ReadAllLines($o, [Text.Encoding]::UTF8) |
        ForEach-Object { $_ -replace [regex]::Escape("psql:$f"), 'psql' -replace [regex]::Escape(($f -replace '\\', '/')), '' }
    if ($lines -gt 0 -and $text.Count -gt $lines) { $text = @('...') + $text[($text.Count - $lines)..($text.Count - 1)] }
    Save-Png $name $text (Get-Item $o).LastWriteTime   # time stamp = when psql really ran
    Write-Host "  saved $name.png"
}

try {
    Write-Host '--- Part 1: installation check and report queries'
    Save-Shot '01_install_check' 'Part 1 - installation check' @"
SELECT count(*) AS tables FROM information_schema.tables WHERE table_schema = 'lab' AND table_type = 'BASE TABLE';
SELECT table_name AS views FROM information_schema.views WHERE table_schema = 'lab' ORDER BY 1;
SELECT rolname FROM pg_roles WHERE rolname IN ('lab_admin','lab_manager','lab_technician','lab_viewer') ORDER BY 1;
"@
    Save-Shot '02_ra1_selection' 'RA1 selection: lots expiring in 30 days' @"
SELECT lot_no, expiry_date, expiry_date - current_date AS days_left FROM lot
 WHERE expiry_date BETWEEN current_date AND current_date + 30 ORDER BY expiry_date;
"@
    Save-Shot '03_ra3_join' 'RA3 join: item - lot - stock - location' @"
SELECT i.catalog_no, l.lot_no, loc.name AS location, s.quantity
  FROM item i JOIN lot l USING (item_id) JOIN stock s USING (lot_id) JOIN location loc USING (location_id)
 WHERE s.quantity > 0 ORDER BY 1, 2;
"@
    Save-Shot '04_ra4_grouping' 'RA4 grouping + outer join: items below minimum' @"
SELECT i.catalog_no, COALESCE(SUM(s.quantity), 0) AS on_hand, i.min_stock
  FROM item i LEFT JOIN lot l ON l.item_id = i.item_id AND l.expiry_date >= current_date
  LEFT JOIN stock s ON s.lot_id = l.lot_id
 GROUP BY i.item_id HAVING COALESCE(SUM(s.quantity), 0) < i.min_stock ORDER BY 1;
"@
    Save-Shot '05_ra6_union' 'RA6 union: low stock or expiring' @"
SELECT catalog_no FROM v_low_stock UNION SELECT catalog_no FROM v_expiring_lots ORDER BY 1;
"@
    Save-Shot '06_ra9_division' 'RA9 division: suppliers offering all required items' @"
SELECT sp.name FROM supplier sp
 WHERE NOT EXISTS (SELECT 1 FROM item i WHERE i.catalog_no IN ('TAQ-001','DNTP-010')
   AND NOT EXISTS (SELECT 1 FROM item_supplier x WHERE x.item_id = i.item_id AND x.supplier_id = sp.supplier_id))
 ORDER BY 1;
"@
    Save-Shot '07_ra10_self_join' 'RA10 self-join: location and parent' @"
SELECT c.name AS location, c.location_type, p.name AS parent
  FROM location c LEFT JOIN location p ON p.location_id = c.parent_id ORDER BY c.location_id;
"@
    Save-Shot '08_reconciliation' 'Reconciliation: stock equals ledger (0 rows expected)' @"
SELECT * FROM v_stock_reconciliation WHERE difference <> 0;
"@
    Save-Shot '09_fefo_demo' 'FEFO demo: issue 8 of TAQ-001 (rolled back)' @"
BEGIN;
SELECT l.lot_no, l.expiry_date, s.quantity AS before_qty FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;
CALL sp_issue_stock(1, 8, 3, 'lab-demo');
SELECT l.lot_no, l.expiry_date, s.quantity AS after_qty FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;
SELECT txn_type, lot_id, quantity FROM stock_transaction WHERE reason = 'lab-demo';
ROLLBACK;
"@

    Write-Host '--- Part 2: security'
    Invoke-Hidden @"
DO `$`$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lab_intern') THEN
  EXECUTE 'DROP OWNED BY lab_intern'; EXECUTE 'DROP ROLE lab_intern'; END IF; END `$`$;
"@
    Save-Shot '10_create_lab_intern' 'Part 2 - new limited role lab_intern' @"
CREATE ROLE lab_intern NOLOGIN;
GRANT USAGE ON SCHEMA lab TO lab_intern;
GRANT SELECT ON v_stock_by_location, v_expiring_lots TO lab_intern;
SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'lab_intern';
"@
    Save-Shot '11_intern_allowed' 'lab_intern ALLOWED: read the stock view' @"
SELECT current_user;
SELECT catalog_no, lot_no, expiry_date, location, quantity FROM v_stock_by_location;
"@ -role 'lab_intern'
    $red = @(
        @('12_deny1_select_supplier', 'RED 1: lab_intern reads supplier', 'SELECT * FROM supplier;'),
        @('13_deny2_insert_category', 'RED 2: lab_intern adds a category', "INSERT INTO category (name) SELECT 'Intern test' WHERE false;"),
        @('14_deny3_update_stock', 'RED 3: lab_intern changes stock', 'UPDATE stock SET quantity = 999 WHERE lot_id = -1;'),
        @('15_deny4_delete_history', 'RED 4: lab_intern deletes history', 'DELETE FROM stock_transaction WHERE txn_id = -1;'),
        @('16_deny5_call_procedure', 'RED 5: lab_intern runs a stock procedure', "CALL sp_issue_stock(1, 1, 3, 'intern');")
    )
    foreach ($t in $red) { Save-Shot $t[0] $t[1] ("SELECT current_user;`n" + $t[2]) -role 'lab_intern' }
    Save-Shot '17_tech_deny_update_stock' 'Technician cannot UPDATE stock directly' "SELECT current_user;`nUPDATE stock SET quantity = 0 WHERE lot_id = -1;" -role 'lab_technician'
    Save-Shot '18_tech_deny_audit_log' 'Technician cannot read the audit log' "SELECT current_user;`nSELECT * FROM audit_log;" -role 'lab_technician'
    Save-Shot '19_tech_allowed_procedure' 'Technician CAN change stock through the procedure (rolled back)' @"
BEGIN;
SET LOCAL ROLE lab_technician;
SELECT current_user;
CALL sp_issue_stock(1, 2, 3, 'tech-via-procedure');
SELECT txn_type, quantity, reason FROM stock_transaction WHERE reason = 'tech-via-procedure';
ROLLBACK;
"@
    Save-Shot '20_viewer_deny_history' 'Viewer: read-only, no history' "SELECT current_user;`nSELECT catalog_no, on_hand, min_stock FROM v_low_stock;`nSELECT * FROM stock_transaction;" -role 'lab_viewer'

    Write-Host '--- Part 3: wrong data'
    $tests = @(
        @('T01_duplicate_primary_key', 'T01 duplicate primary key (role 1 exists)', "INSERT INTO role (role_id, role_name) VALUES (1, 'Second admin');"),
        @('T02_duplicate_catalog_no', 'T02 duplicate catalogue number', "INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c) VALUES ('TAQ-001', 'Copy of Taq', 'REAGENT', 1, 'mL', -20);"),
        @('T03_duplicate_username', 'T03 duplicate username', "INSERT INTO app_user (username, password_hash, full_name, role_id) VALUES ('admin', 'x', 'Another admin', 1);"),
        @('T04_duplicate_lot_no', 'T04 same lot number twice for one item', "INSERT INTO lot (item_id, lot_no, expiry_date, initial_qty) VALUES (1, 'T-A1', current_date + 100, 5);"),
        @('T05_hand_written_id', 'T05 hand-written ID into an identity column', "INSERT INTO item (item_id, catalog_no, name, item_type, category_id, unit, storage_temp_c) VALUES (1, 'NEW-01', 'Hand-made id', 'REAGENT', 1, 'mL', 4);"),
        @('T06_missing_name', 'T06 missing value: item without a name', "INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c) VALUES ('NONAME-1', NULL, 'REAGENT', 1, 'mL', 4);"),
        @('T07_missing_expiry', 'T07 missing value: lot without expiry date', "INSERT INTO lot (item_id, lot_no, initial_qty) VALUES (1, 'NO-EXP', 5);"),
        @('T08_missing_role', 'T08 missing value: user without a role', "INSERT INTO app_user (username, password_hash, full_name) VALUES ('norole', 'x', 'No role');"),
        @('T09_unknown_category', 'T09 foreign key: unknown category 99', "INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c) VALUES ('X-FK', 'Bad category', 'REAGENT', 99, 'mL', 4);"),
        @('T10_delete_item_with_lots', 'T10 foreign key: delete an item that has lots', 'DELETE FROM item WHERE item_id = 1;'),
        @('T11_invalid_item_type', 'T11 check: unknown item type', "INSERT INTO item (catalog_no, name, item_type, category_id, unit) VALUES ('X-TYPE', 'Toy', 'TOY', 1, 'pcs');"),
        @('T12_reagent_without_temp', 'T12 check: reagent without storage temperature', "INSERT INTO item (catalog_no, name, item_type, category_id, unit) VALUES ('X-TEMP', 'Reagent no temp', 'REAGENT', 1, 'mL');"),
        @('T13_negative_stock', 'T13 check: negative stock', 'UPDATE stock SET quantity = -1 WHERE lot_id = 1;'),
        @('T14_expiry_before_receipt', 'T14 check: expiry before receipt date', "INSERT INTO lot (item_id, lot_no, received_date, expiry_date, initial_qty) VALUES (1, 'BAD-DATE', current_date, current_date - 1, 5);"),
        @('T15_po_self_approval', 'T15 check: order approved by its creator', 'INSERT INTO purchase_order (supplier_id, created_by, approved_by) VALUES (1, 2, 2);'),
        @('T16_over_issue', 'T16 procedure: issue more than unexpired stock', "CALL sp_issue_stock(1, 1000, 3, 'lab-test');"),
        @('T17_three_decimals', 'T17 procedure: quantity with three decimals', "CALL sp_issue_stock(1, 1.234, 3, 'lab-test');"),
        @('T18_negative_quantity', 'T18 procedure: negative quantity', "CALL sp_issue_stock(1, -5, 3, 'lab-test');"),
        @('T19_expired_lot', 'T19 procedure: expired lot is never issued', "CALL sp_issue_stock(6, 1, 3, 'lab-test');"),
        @('T20_disposal_no_reason', 'T20 procedure: disposal without a reason', "CALL sp_dispose_stock(1, 2, 1, 3, '');"),
        @('T21_receipt_past_expiry', 'T21 procedure: receipt with past expiry date', "CALL sp_receive_stock(1, 'OLD-LOT', 1, current_date - 1, 10, 2, 3);")
    )
    foreach ($t in $tests) { Save-Shot $t[0] $t[1] $t[2] }
    Save-Shot '42_nothing_changed' 'After all tests: nothing changed' @"
SELECT * FROM v_stock_reconciliation WHERE difference <> 0;
SELECT lot_no, quantity FROM lot JOIN stock USING (lot_id) WHERE item_id = 1 ORDER BY lot_no;
"@
    Write-Host '--- 70 automatic tests'
    # The window shows the end of the run: the result table and the passed / failed / total summary.
    $testsPath = @((Join-Path $dir '..\db_hazir\05_tests.sql'), (Join-Path $dir '..\..\output\CME301-PostgreSQL\05_tests.sql')) |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    $testsFile = (Resolve-Path $testsPath).Path -replace '\\', '/'
    Save-Shot '43_all_70_tests' '05_tests.sql: 70 automatic tests (all rolled back)' "\i '$testsFile'" -lines 48
} finally {
    Invoke-Hidden "DO `$`$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lab_intern') THEN EXECUTE 'DROP OWNED BY lab_intern'; EXECUTE 'DROP ROLE lab_intern'; END IF; END `$`$;"
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
Write-Host "Done. Screenshots: $shots"
