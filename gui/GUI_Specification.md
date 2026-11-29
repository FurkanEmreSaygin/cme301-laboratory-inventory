# Reagentry – GUI Specification (Phase II)

Desktop interface for the PostgreSQL database `cme301_lab` (schema `lab`).
Every screen below is derived from the database: its tables, the four stored stock procedures,
the five views and the permission matrix of the four roles (report Table 3.21, script `04_roles.sql`).
The interface never writes STOCK or STOCK_TRANSACTION directly: all stock changes call the procedures.

Legend for each screen: **Who** = roles that see it (A Admin, M Lab Manager, T Technician, V Viewer),
**Data** = tables / views / procedures used, **MVP** = needed for the demo; **Optional** = optional module.

---

## 0. Global layout (app shell)

* Window size for the design: **1440 × 900** (desktop). Layout: left sidebar + top bar + main area.
* **Top bar:** Reagentry logo and name · page title · global search (item catalogue number, name or lot number)
  · alert bell with the number of OPEN alerts · signed-in user (full name) with a **role badge**
  (Admin / Lab Manager / Technician / Viewer) · menu: My profile, Change password, Sign out.
* **Sidebar:** menu items filtered by role (see the role matrix in section 23). Groups:
  *Overview* (Dashboard, Stock) · *Stock operations* (Receive, Issue, Transfer, Dispose, History) ·
  *Catalogue* (Items, Lots, Categories, Suppliers, Locations) · *Alerts* · *Purchasing* (optional) ·
  *Equipment* (optional) · *Reports* · *Administration* (Users, Audit log).
* **Common components:** data table (sort, filter, search, pagination, CSV export), form fields with inline
  validation, confirmation dialog, toast messages (success / error), empty state, loading state,
  status chips (colour per status), date picker, quantity field (max. 2 decimals), lookup/autocomplete fields.
* **Brand:** dark `#2C2C2A`, amber accent `#BA7517`, light amber `#FAC775`, teal `#0F6E56` (success / OK),
  light grey `#F3F3F1` backgrounds. Status colours: OPEN red/amber, ACKNOWLEDGED amber, RESOLVED grey,
  expired red, expiring within 30 days amber, OK teal.

---

## 1. Sign-in — MVP · Who: everyone

* Fields: username, password (masked, show/hide), **Sign in** button.
* Messages: wrong username or password (same message for both) · account inactive (`is_active = false`)
  · account locked after repeated failed attempts (`failed_logins`) · database not reachable.
* No "register" link: accounts are created by the Admin.
* Data: `app_user` (username, password_hash, is_active, failed_logins, role_id). Passwords are checked
  against an Argon2/bcrypt hash; the hash is never shown.

## 2. Dashboard — MVP · Who: A M T V (content by role)

* KPI cards: **open alerts** (by type: LOW_STOCK, EXPIRY_SOON, EXPIRED) · **lots expiring within 30 days**
  · **items below minimum** · **expired lots that still hold stock** · (A/M) **last stock movements today**.
* Panels: "Expiring soon" list (v_expiring_lots, sorted by days_left) · "Low stock" list (v_low_stock)
  · "Recent movements" (last 10 rows of stock_transaction; A M T) · quick-action buttons
  (T/M/A: Receive, Issue, Transfer, Dispose).
* Viewer sees only the lists, no action buttons.

## 3. Stock overview — MVP · Who: A M T V

* Table from **v_stock_by_location**: catalogue no, item name, lot no, expiry date, location, quantity, unit.
* Extra column: days until expiry with a colour chip (expired / ≤ 30 days / OK).
* Filters: item, category, location (tree picker), "expiring within 30 days", "hide expired".
* Group-by toggle: by item / by location / by lot. Row click → Item detail or Lot detail.
* Row actions (A M T): Issue, Transfer, Dispose (open the form with the lot prefilled).

## 4. Goods receipt — MVP · Who: A M T · Procedure `sp_receive_stock`

* Fields: item (autocomplete on catalogue no / name) · **lot number** (required) · supplier (optional;
  list of all suppliers — the technician cannot read item_supplier, so the list is not narrowed by item)
  · **expiry date** (required, must be in the future)
  · quantity (> 0, max. 2 decimals, shows the item's unit) · storage location (tree picker).
* Helper texts: item type, required storage temperature of a reagent, temperature of the chosen location
  (warning if they differ — the database check for this is planned for Phase II).
* If the lot number already exists for the item, show its expiry date and supplier; they must match
  (otherwise the procedure refuses: "Existing lot expiry or supplier differs").
* Buttons: **Receive** · Cancel. Result: success toast + the new RECEIPT row.

## 5. Issue stock (FEFO) — MVP, key demo screen · Who: A M T · Procedure `sp_issue_stock`

* Step 1 – request: item · quantity · reason (optional, e.g. run or test name).
* Step 2 – **FEFO preview** before confirming: the unexpired lots of the item in expiry order with their
  location and quantity, and how much will be taken from each (e.g. "T-A1: 5 of 5, T-A2: 3 of 15").
  Expired lots are listed greyed out with "not issued (expired)". Show total available vs. requested;
  if available < requested, show the shortage and disable the button.
* Step 3 – **Confirm issue** → result panel: the ISSUE rows written (lot, location, quantity) and any new alert.
* Errors to show in plain words: insufficient unexpired stock (shows the shortage) · invalid quantity
  · unknown or inactive item · no permission.

## 6. Transfer — MVP · Who: A M T · Procedure `sp_transfer_stock`

* Fields: lot (search by lot no or item) · from location (only locations that hold this lot, with quantity)
  · to location (tree picker; must differ) · quantity · reason.
* Errors: same location · insufficient source stock.

## 7. Disposal — MVP · Who: A M T · Procedure `sp_dispose_stock`

* Fields: lot · location · quantity · **reason (required)**, e.g. expired, damaged, contaminated.
* Shortcut from the Expired lots report: "Dispose all expired stock of this lot".
* Confirmation dialog (cannot be undone). Errors: reason missing · insufficient stock.

## 8. Transaction history — MVP · Who: A M T

* Table from stock_transaction: time, type (RECEIPT / ISSUE / TRANSFER / DISPOSAL chips), item, lot,
  from location, to location, quantity, user, reason.
* Filters: date range, type, item, lot, location, user. Read-only (history is never edited or deleted).

## 9. Items (catalogue) — MVP · Who: list A M T V; create/edit A M; delete A

* List: catalogue no, name, type (REAGENT / CONSUMABLE / CHEMICAL), category, unit, min. stock,
  on-hand (unexpired) quantity, active flag. Filters: type, category, active, "below minimum".
* **Item form (create/edit)** with fields that change by **item type** (ISA rules):
  common: catalogue no (unique), barcode (unique, optional), name, category, unit, min. stock, reorder qty,
  active · REAGENT: storage temperature (required) · CHEMICAL: CAS number, hazard class ·
  CONSUMABLE: pack size. Fields of the other types are hidden, so the CHECK rules cannot be broken.
* **Item detail:** header with key facts · tabs: Stock by lot and location · Lots · Suppliers and prices
  (item_supplier; A M only) · Movement history (A M T) · Alerts. A viewer reads stock only through the views.
* Deactivate instead of delete (keeps history); hard delete only for Admin and only without lots.

## 10. Lots — MVP · Who: list A M T V; edit A M

* List: lot no, item, supplier, received date, expiry date, days left, initial qty, quantity on hand.
* **Lot detail:** stock per location · full movement timeline (receipt → issues/transfers/disposals)
  · alerts of this lot.
* Manager may edit only **supplier** and **expiry date** (column-level right). Lots are created only by Receive.

## 11. Categories — MVP · Who: list A M T V; create/edit A M; delete A

* Simple list + dialog: name (unique), description.

## 12. Suppliers — MVP · Who: list A M T (viewer has no access); prices A M only

* List: name, contact person, e-mail, phone, lead time (days). Create/edit (A M).
* Supplier detail: items offered with supplier code, unit price and currency (item_supplier; view, add,
  edit, remove: A M — the technician has no right on item_supplier, so this tab is hidden for T)
  · lots delivered · purchase orders (optional module).

## 13. Storage locations — MVP · Who: view A M T V; create/edit A M

* **Tree view** room → cabinet / fridge / freezer → shelf, with type icon and set temperature.
* Side panel: what is stored in the selected place (v_stock_by_location filtered) and equipment there.
* Form: name, type (ROOM, CABINET, FRIDGE, FREEZER, SHELF), temperature, parent.
  Errors: name already used under the same parent · cycle in the tree.

## 14. Alerts — MVP · Who: view A M T V; acknowledge/resolve A M; refresh A M

* Tabs or filter: OPEN · ACKNOWLEDGED · RESOLVED. Columns: type chip, item or lot, message, created, resolved by/at.
* Actions (A M): **Acknowledge**, **Resolve** (writes status, resolved_by, resolved_at).
  Button **Refresh alerts now** calls `sp_refresh_alerts` (A M).
* Technician and viewer see alerts read-only (no update right on ALERT).
* Link from each alert to the item or lot.

## 15. Purchase orders — Optional · Who: A M T (viewer none)

* List: order no, supplier, status chip (DRAFT, SUBMITTED, APPROVED, RECEIVED, CANCELLED), created by,
  approved by, order date, expected date.
* **New order (draft):** supplier · expected date · lines (item, quantity, unit price). For A M the price is
  prefilled from item_supplier; a technician cannot read prices and types the price in.
  A technician can create only DRAFT orders and their lines.
* **Order detail (A M):** Submit, **Approve** (approver must be a different user than the creator),
  Mark as received (links to Goods receipt), Cancel.

## 16. Equipment and maintenance — Optional · Who: view A M T V; edit A M; add maintenance A M T

* Equipment list: name, serial no (unique), location, status (ACTIVE, MAINTENANCE, RETIRED), purchase date.
* Equipment detail: maintenance history and next due date.
* **Maintenance record form:** type (MAINTENANCE, CALIBRATION, REPAIR), due date, done date, performed by,
  notes (a done date requires "performed by").
* "Maintenance due" list on the dashboard for A M.

## 17. Reports — MVP · Who: by report

* Low stock (v_low_stock) · Expiring lots (v_expiring_lots) · Expired lots with stock (v_expired_lots)
  — A M T V.
* Stock by category and unit (RA8) · Items with no movement in 30 days (RA5) — A M T.
* Reorder-point report (optional; average daily use × lead time + safety stock) — A M.
* **Stock reconciliation check** (v_stock_reconciliation; expected result "0 differences") — A M.
* Each report: filters, table, CSV/PDF export, print view.

## 18. Users and roles — MVP · Who: Admin only

* User list: username, full name, e-mail, role, active, failed logins, created.
* Create / edit user: username (unique), full name, e-mail (unique), role, active,
  database login (optional, only for the individual-login connection model).
* Actions: Reset password, Unlock (set failed logins to 0), Deactivate (no delete; history keeps the user).
* Role list (read-only names and descriptions of the four roles).

## 19. Audit log — MVP · Who: A M (read-only for both; nobody can edit it)

* Table: time, user, table, record id, action (INSERT / UPDATE / DELETE).
* Detail drawer: old value and new value side by side (JSON diff with changed fields highlighted).
  Password hashes never appear (they are removed by the trigger).
* Filters: table, action, user, date range.

## 20. My profile / change password — MVP · Who: everyone

* Shows name, username, role. Change password: current, new, repeat (strength hint).

## 21. Feedback states needed for every screen

* Success toast after each procedure call ("8 units issued from 2 lots").
* Error banner with a plain-language message mapped from the PostgreSQL error code:
  `22023` invalid value (quantity, lot number, expiry date, disposal reason, same location) ·
  `23503` unknown item, lot or user · `23505` duplicate (catalogue no, lot no, username) ·
  `23514` rule broken (CHECK, location cycle) · `42501` no permission / inactive user ·
  `P0001` insufficient stock.
* Empty states ("No open alerts"), loading skeletons, confirmation dialogs for dispose, deactivate,
  cancel order.
* Session timeout / signed-out screen.

## 22. Demo flow (2–3 minute video)

1. Sign in as Technician → dashboard with alerts.
2. Goods receipt of a new lot.
3. **FEFO issue**: preview shows the earliest-expiring lot first → confirm → result rows.
4. Rejected false input (e.g. issue more than is in stock, or a past expiry date on receipt).
5. Alert appears (low stock or expiring) → sign in as Lab Manager → acknowledge it.
6. (Optional) Viewer: read-only screens without action buttons.

## 23. Role matrix for menu items and buttons

| Screen / action | Admin | Lab Manager | Technician | Viewer |
|---|---|---|---|---|
| Dashboard, Stock overview | ✓ | ✓ | ✓ | ✓ (no actions) |
| Receive, Issue, Transfer, Dispose | ✓ | ✓ | ✓ | – |
| Transaction history | ✓ | ✓ | ✓ | – |
| Items: view / create, edit / delete | ✓ / ✓ / ✓ | ✓ / ✓ / – | ✓ / – / – | ✓ / – / – |
| Lots: view / edit supplier, expiry | ✓ / ✓ | ✓ / ✓ | ✓ / – | ✓ / – |
| Categories, Locations: view / edit | ✓ / ✓ | ✓ / ✓ | ✓ / – | ✓ / – |
| Suppliers: list / edit | ✓ / ✓ | ✓ / ✓ | ✓ / – | – |
| Supplier prices (item_supplier) | edit | edit | – | – |
| Alerts: view / acknowledge, resolve / refresh | ✓ / ✓ / ✓ | ✓ / ✓ / ✓ | ✓ / – / – | ✓ / – / – |
| Purchase orders (optional) | all | create, approve, cancel | create draft | – |
| Equipment (optional): view / edit / add maintenance | ✓ / ✓ / ✓ | ✓ / ✓ / ✓ | ✓ / – / ✓ | ✓ / – / – |
| Reports: low stock, expiring, expired | ✓ | ✓ | ✓ | ✓ |
| Reports: category, no movement | ✓ | ✓ | ✓ | – |
| Reconciliation check, reorder-point report | ✓ | ✓ | – | – |
| Users and roles | ✓ | – | – | – |
| Audit log | ✓ | ✓ | – | – |

## 24. Points the team must decide (found while mapping the database to the screens)

1. **Who submits a purchase order?** A technician can create only a DRAFT and has no UPDATE right, so a
   technician cannot move it to SUBMITTED. Either the manager submits and approves, or the technician
   gets a narrow right / procedure for "submit".
2. **Alerts for technicians** are read-only. If technicians should acknowledge alerts, a right or procedure is needed.
3. **Prices for technicians.** The technician cannot read item_supplier, so the receipt form cannot narrow
   the supplier list by item and a draft order cannot prefill prices. Decide whether this is intended.
4. **Temperature check** on receipt and transfer is not enforced by the database yet (planned for Phase II);
   the GUI can only warn until then.
5. **Connection model** (individual database login per user, or one application login) decides how the
   GUI calls `fn_actor`; it is the Week 9 decision in the report (Section 4.2).
6. **Framework**: Streamlit is listed "to be confirmed with the instructor". The design above uses a
   sidebar + main area layout that Streamlit, PyQt or a web framework can all reproduce.

---

## Prompt for Figma (paste as is)

Design a desktop web application (1440×900) called **Reagentry**, an inventory system for reagents,
consumables, chemicals and equipment in a molecular diagnostic laboratory. Clean, professional,
light theme; colours: dark #2C2C2A, amber accent #BA7517, light amber #FAC775, teal #0F6E56 for success,
background #F3F3F1. Layout: left sidebar with role-filtered menu, top bar with global search, alert bell
with count, user name and a role badge (Admin, Lab Manager, Technician, Viewer).
Screens: (1) Sign-in; (2) Dashboard with KPI cards (open alerts, lots expiring in 30 days, items below
minimum, expired lots with stock) and lists of expiring lots, low stock and recent movements;
(3) Stock overview table by item, lot and location with expiry colour chips and filters;
(4) Goods receipt form (item, lot number, supplier, expiry date, quantity, location tree picker);
(5) Issue stock with a FEFO preview that shows which lots will be used, earliest expiry first, and how much
from each, then a confirmation result; (6) Transfer form; (7) Disposal form with required reason;
(8) Transaction history with filters; (9) Item catalogue list, item detail with tabs and an item form
whose fields change by item type (reagent: storage temperature; chemical: CAS number and hazard class;
consumable: pack size); (10) Lot detail with a movement timeline; (11) Storage location tree
(room > freezer > shelf); (12) Suppliers with item prices; (13) Alerts list with OPEN / ACKNOWLEDGED /
RESOLVED tabs and acknowledge / resolve buttons; (14) Purchase orders (optional) with status chips and
approve action; (15) Equipment and maintenance records (optional); (16) Reports (low stock, expiring,
expired, stock by category, reconciliation check) with export; (17) User management for the admin;
(18) Audit log with old/new value comparison; (19) Change password. Include empty, loading, error and
success states and a confirmation dialog.
