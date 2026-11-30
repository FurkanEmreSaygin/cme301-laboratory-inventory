# COME301 Grup 1 · Faz II Lab Rehberi (30 Kasım 2026)

Hocanın istedikleri ve karşılıkları:

| Hocanın istediği | Bu rehberde | Dosya |
|---|---|---|
| SQL dosyasını ve rapordaki birkaç sorguyu çalıştırmak | Bölüm 1 | `lab_01_install_and_queries.sql` |
| Sınırlı yetkili bir rol oluşturup yasak işlemin reddedildiğini göstermek | Bölüm 2 | `lab_02_security.sql` |
| Yanlış veriyle test (tekrarlanan ID, eksik değer…) ve her testin ekran görüntüsü | Bölüm 3 | `lab_03_wrong_data.sql` |
| "Kim neyi görebilir, ekleyebilir, değiştirebilir, silebilir?" | Bölüm 0 | — |

Bütün kodlar 29 Kasım akşamı `cme301_lab` veritabanında çalıştırılıp denendi (sonuçlar `outputs/` klasöründe). Hiçbir test veriyi kalıcı olarak değiştirmiyor.

---

## Laba gitmeden önce (kontrol listesi)

- [ ] Laptopta PostgreSQL 17 ve DBeaver açılıyor, `cme301_lab` veritabanına bağlanılıyor.
- [ ] `output/CME301-PostgreSQL/00_install_all.sql` ve bu klasör (`lab_phase2/`) laptopta.
- [ ] Faz I raporu (PDF) yanında.
- [ ] DBeaver'da otomatik commit açık (araç çubuğunda "Auto" yazar). Bizim testlerin hepsi reddedileceği için veri değişmez.

**Lab bilgisayarında hızlı kurulum:** `kur_database.bat` dosyasına çift tıkla. Dosya şunları yapar:
- psql'i bulur;
- sunucu, port, kullanıcı ve şifreyi sorar (Enter'a basarsan `localhost`, `5432`, `postgres`);
- `cme301_lab` veritabanı yoksa oluşturur;
- `lab` şeması zaten varsa silmeden önce E/H diye onay ister;
- kurulumu yapar ve 70 testi çalıştırır.

Bunun çalışması için `.bat` dosyası ya bu klasörde (`output/CME301-PostgreSQL` ile aynı repo içinde) ya GitHub reposunda (`lab/phase2/`) ya da `00_install_all.sql` ile aynı klasörde olmalı.

**DBeaver'da üç kural:**
1. **Üst çubukta şema `lab@cme301_lab` olsun** (`public@cme301_lab` değil). Kutuya tıklayıp `lab`'ı seç. Böylece tablo adlarının altındaki sarı uyarılar kaybolur ve sorgular doğru şemada çalışır.
2. `Ctrl+Enter`: imlecin olduğu **tek** komutu çalıştırır. İmleç komutun **yazısının üstünde** olsun, boş satırda ya da `--` yorumunda değil. Yoksa DBeaver yalnızca yorumu çalıştırır ve sonuç "Updated Rows 0" görünür. Hata testlerinde bunu kullan; her hata ayrı görünsün, ekran görüntüsü alınsın.
3. `Alt+X`: seçili bloğu ya da bütün dosyayı **script** olarak çalıştırır. Yalnızca `BEGIN … ROLLBACK` bloklarında kullan. **Bölüm 2'yi (güvenlik) `Alt+X` ile toplu çalıştırma.** Satırları tek tek çalıştır ve `SELECT current_user;` sonucunun `lab_intern` olduğunu gör.

`CALL sp_issue_stock(...)` satırındaki sarı üçgen DBeaver'ın editör uyarısıdır; prosedürü tanımadığı için çıkar. Prosedür veritabanında yine çalışır.

> **Tarih notu:** Örnek verideki tarihler kurulum gününe göre hesaplanıyor. Bizim veritabanında T-A1 lotunun son kullanma tarihi **1 Aralık 2026**. Yarın (30 Kasım) FEFO sonucu yine **5 + 3** çıkar. 1 Aralıktan sonra T-A1'in süresi dolacağı için sonuç değişir. Lab başka bir laptopta yapılacaksa ve şema orada yeniden kurulursa tarihler yeniden hesaplanır, sorun olmaz.

---

## 0. Kullanıcılar: kim neyi yapabilir? (labdan önce düşünmemizi istediği madde)

Sistemimizde dört kullanıcı tipi var. Her biri PostgreSQL'de bir rol (`04_roles.sql`):

| Rol | Görebilir (SELECT) | Ekleyebilir / değiştirebilir | Silebilir | Yapamaz |
|---|---|---|---|---|
| **lab_admin** (Yönetici) | Her şey, denetim kaydı dahil | Kullanıcılar, katalog, tedarikçi, konum, sipariş | Katalog kayıtları | Stoğu ve hareket geçmişini **doğrudan** değiştiremez; yalnızca prosedürlerle |
| **lab_manager** (Laboratuvar yöneticisi) | Her şey (parola hash'i hariç) | Ürün, kategori, konum, tedarikçi, fiyat; sipariş onayı; uyarı kapatma | Yalnızca tedarikçi fiyatı (`item_supplier`) | Kullanıcı yönetimi; stoğa doğrudan yazmak |
| **lab_technician** (Teknisyen) | Katalog, lot, stok, geçmiş, uyarı | Stok hareketleri (**yalnızca prosedürlerle**), taslak sipariş, bakım kaydı | Hiçbir şey | Fiyatlar, kullanıcılar, denetim kaydı; stoğa doğrudan yazmak |
| **lab_viewer** (Görüntüleyici) | Katalog, lot, uyarı ve stok view'ları | Hiçbir şey | Hiçbir şey | Tedarikçi, fiyat, geçmiş, denetim kaydı |

Ana fikir: **stok tablosuna kimse doğrudan yazamaz.** Stok yalnızca `sp_receive_stock`, `sp_issue_stock`, `sp_transfer_stock` ve `sp_dispose_stock` prosedürleriyle değişir. Böylece her hareket geçmişe ve denetim kaydına yazılır ve stok her zaman hareket defteriyle tutarlı kalır (`v_stock_reconciliation` = 0 satır).

---

## 1. SQL dosyasını ve rapordaki sorguları çalıştırma

### 1.0 Kurulum (gerekirse)

Laptopta şema zaten kuruluysa bu adımı atla. Temiz kurulum için:

```sql
-- cme301_lab veritabanına postgres ile bağlı olarak:
DROP SCHEMA IF EXISTS lab CASCADE;   -- bütün lab tablolarını ve verisini siler
```

Sonra DBeaver'da **File > Open File > `output/CME301-PostgreSQL/00_install_all.sql`** dosyasını aç ve `Alt+X` ile çalıştır. Bu dosya şunları kurar:
- 16 tablo ve 5 view;
- fonksiyonlar, trigger'lar ve prosedürler;
- örnek veri;
- 4 rol ve yetkileri.

### 1.1 Kurulum kontrolü

```sql
SET search_path = lab, pg_catalog;

SELECT count(*) AS tables FROM information_schema.tables
 WHERE table_schema = 'lab' AND table_type = 'BASE TABLE';           -- 16

SELECT table_name AS views FROM information_schema.views
 WHERE table_schema = 'lab' ORDER BY 1;                             -- 5 view

SELECT rolname FROM pg_roles WHERE rolname LIKE 'lab\_%' ORDER BY 1; -- 4 rol

SELECT 'item' AS t, count(*) FROM item UNION ALL
SELECT 'lot', count(*) FROM lot UNION ALL
SELECT 'stock', count(*) FROM stock UNION ALL
SELECT 'location', count(*) FROM location UNION ALL
SELECT 'app_user', count(*) FROM app_user;                           -- 9, 9, 9, 6, 4
```

Beklenen: 16 tablo; view'lar `v_expired_lots`, `v_expiring_lots`, `v_low_stock`, `v_stock_by_location`, `v_stock_reconciliation`; roller `lab_admin`, `lab_manager`, `lab_technician`, `lab_viewer`.

### 1.2 Rapordaki sorgular (Bölüm 3, ilişkisel cebir)

Raporu açıp "bu sorgu raporda Şekil 3.32/3.33'te" diyerek göstermek iyi olur.

**RA1, seçme (σ):** 30 gün içinde süresi dolacak lotlar.

```sql
SELECT lot_no, expiry_date, expiry_date - current_date AS days_left
  FROM lot
 WHERE expiry_date BETWEEN current_date AND current_date + 30
 ORDER BY expiry_date;
```

Beklenen (29 Kasım): `T-A1` (2 gün), `B-1` (12 gün).

**RA3, birleştirme (⋈):** ürün, lot, stok ve konum.

```sql
SELECT i.catalog_no, l.lot_no, loc.name AS location, s.quantity
  FROM item i
  JOIN lot l        USING (item_id)
  JOIN stock s      USING (lot_id)
  JOIN location loc USING (location_id)
 WHERE s.quantity > 0
 ORDER BY 1, 2;
```

Beklenen: 9 satır (TAQ-001 T-A1 5.00, T-A2 15.00 …).

**RA4, gruplama ve dış birleştirme (γ, ⟕):** minimumun altındaki ürünler. Süresi dolmuş stok sayılmıyor.

```sql
SELECT i.catalog_no, COALESCE(SUM(s.quantity), 0) AS on_hand, i.min_stock
  FROM item i
  LEFT JOIN lot l   ON l.item_id = i.item_id AND l.expiry_date >= current_date
  LEFT JOIN stock s ON s.lot_id = l.lot_id
 GROUP BY i.item_id
HAVING COALESCE(SUM(s.quantity), 0) < i.min_stock
 ORDER BY 1;
```

Beklenen: DNTP-010 (1.50 < 2), KIT-RNA (0 < 1), TUBE-15 (0 < 10). TUBE-15'in 30 torbası var ama süresi dolmuş, bu yüzden sayılmıyor.

**RA6, birleşim (∪):** stoğu düşük **veya** süresi yaklaşan ürünler.

```sql
SELECT catalog_no FROM v_low_stock
UNION
SELECT catalog_no FROM v_expiring_lots
 ORDER BY 1;
```

Beklenen: BUF-PCR, DNTP-010, KIT-RNA, TAQ-001, TUBE-15.

**RA9, bölme (÷):** istenen ürünlerin **hepsini** (TAQ-001 ve DNTP-010) sağlayan tedarikçiler.

```sql
SELECT sp.name
  FROM supplier sp
 WHERE NOT EXISTS (
       SELECT 1 FROM item i
        WHERE i.catalog_no IN ('TAQ-001', 'DNTP-010')
          AND NOT EXISTS (SELECT 1 FROM item_supplier x
                           WHERE x.item_id = i.item_id AND x.supplier_id = sp.supplier_id))
 ORDER BY 1;
```

Beklenen: Alpha Biotech, Beta Scientific.

**RA10, kendi kendine birleştirme:** her konum ve üst konumu.

```sql
SELECT c.name AS location, c.location_type, p.name AS parent
  FROM location c LEFT JOIN location p ON p.location_id = c.parent_id
 ORDER BY c.location_id;
```

**Mutabakat:** stok, hareket defteriyle aynı olmalı.

```sql
SELECT * FROM v_stock_reconciliation WHERE difference <> 0;   -- beklenen: 0 satır
```

### 1.3 FEFO gösterimi (rapordaki Algoritma 1; her şey geri alınır)

Bloğun tamamını seç ve `Alt+X` ile çalıştır:

```sql
BEGIN;
SELECT l.lot_no, l.expiry_date, s.quantity AS before_qty
  FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;
CALL sp_issue_stock(1, 8, 3, 'lab-demo');          -- TAQ-001'den 8 mL çıkış, kullanıcı 3 (teknisyen)
SELECT l.lot_no, l.expiry_date, s.quantity AS after_qty
  FROM lot l JOIN stock s USING (lot_id) WHERE l.item_id = 1 ORDER BY l.expiry_date;
SELECT txn_type, lot_id, quantity FROM stock_transaction WHERE reason = 'lab-demo';
ROLLBACK;
```

Beklenen: önce T-A1 5.00 ve T-A2 15.00; sonra T-A1 **0.00** ve T-A2 **12.00**. İki ISSUE satırı yazılıyor (5.00 + 3.00). Yani en yakın son kullanma tarihli lot önce bitiyor. `ROLLBACK` olduğu için veri eski hâline döner.

---

## 2. Güvenlik: sınırlı yetkili rol ve reddedilen işlem

### 2.1 Mevcut rollerin yetkileri

```sql
SET search_path = lab, pg_catalog;

SELECT grantee AS role, table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS rights
  FROM information_schema.role_table_grants
 WHERE table_schema = 'lab' AND grantee LIKE 'lab\_%'
 GROUP BY grantee, table_name
 ORDER BY grantee, table_name;
```

### 2.2 Labda canlı oluşturulan yeni rol: `lab_intern` (stajyer)

Stajyer yalnızca stok listesine ve süresi yaklaşan lotlar listesine **bakabilir**. Tabloya erişemez, değişiklik yapamaz, prosedür çalıştıramaz.

```sql
-- Daha önceki bir denemeden kalmışsa önce temizle (güvenli tekrar)
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lab_intern') THEN
    EXECUTE 'DROP OWNED BY lab_intern';
    EXECUTE 'DROP ROLE lab_intern';
  END IF;
END $$;

CREATE ROLE lab_intern NOLOGIN;
GRANT USAGE  ON SCHEMA lab TO lab_intern;
GRANT SELECT ON v_stock_by_location, v_expiring_lots TO lab_intern;

-- Yetkileri: yalnızca iki SELECT satırı
SELECT grantee, table_name, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'lab_intern';
```

### 2.3 Stajyer gibi davranmak: izin verilen ve reddedilen işlemler

`SET ROLE`, bu oturumun yetkilerini stajyerinkiyle değiştirir. Her satırı `Ctrl+Enter` ile **tek tek** çalıştır ve her ERROR'un ekran görüntüsünü al.

```sql
SET ROLE lab_intern;
SELECT current_user;                                      -- lab_intern

-- İZİN VAR: stok view'ını okumak
SELECT * FROM v_stock_by_location;                        -- 9 satır

-- RED 1: verilmeyen tabloyu okumak (tedarikçi iletişim bilgileri)
SELECT * FROM supplier;

-- RED 2: veri eklemek
INSERT INTO category (name) SELECT 'Intern test' WHERE false;

-- RED 3: stoğu doğrudan değiştirmek
UPDATE stock SET quantity = 999 WHERE lot_id = -1;

-- RED 4: geçmişi silmek
DELETE FROM stock_transaction WHERE txn_id = -1;

-- RED 5: stok prosedürünü çalıştırmak
CALL sp_issue_stock(1, 1, 3, 'intern');

RESET ROLE;                                               -- tekrar postgres
SELECT current_user;
```

Beklenen hatalar (hepsi SQLSTATE **42501**):

| Test | Hata mesajı |
|---|---|
| RED 1 | `permission denied for table supplier` |
| RED 2 | `permission denied for table category` |
| RED 3 | `permission denied for table stock` |
| RED 4 | `permission denied for table stock_transaction` |
| RED 5 | `permission denied for procedure sp_issue_stock` |

### 2.4 Teknisyen: stoğu doğrudan değiştiremez, prosedürle değiştirebilir

```sql
SET ROLE lab_technician;
UPDATE stock SET quantity = 0 WHERE lot_id = -1;         -- RED: permission denied for table stock
SELECT * FROM audit_log;                                  -- RED: permission denied for table audit_log
RESET ROLE;
```

İzin verilen yol (geri alınır; bloğu seçip `Alt+X`):

```sql
BEGIN;
SET LOCAL ROLE lab_technician;
CALL sp_issue_stock(1, 2, 3, 'tech-via-procedure');       -- çalışır: 3 numaralı kullanıcı teknisyen
SELECT txn_type, quantity, reason FROM stock_transaction WHERE reason = 'tech-via-procedure';
ROLLBACK;
```

Görüntüleyici (salt okunur):

```sql
SET ROLE lab_viewer;
SELECT catalog_no, name, on_hand, min_stock FROM v_low_stock;   -- izin var
SELECT * FROM stock_transaction;                                -- RED: permission denied
RESET ROLE;
```

> Anlatırken şu cümleyi kullanabilirsin: "Teknisyen stoğu tabloya doğrudan yazarak değiştiremiyor. Değişiklik yalnızca prosedürle yapılabiliyor. Prosedür miktarı kontrol ediyor, FEFO uyguluyor, hareketi geçmişe yazıyor ve uyarıları yeniliyor."

### 2.5 (İsteğe bağlı) Stajyer için gerçek bir giriş

Hoca DBeaver'da ayrı bir bağlantıyla görmek isterse kullan. Parolayı labda kendiniz belirleyin, sonra silin.

```sql
CREATE ROLE intern1 LOGIN PASSWORD 'labda-belirleyin' IN ROLE lab_intern;
GRANT CONNECT ON DATABASE cme301_lab TO intern1;
-- DBeaver: yeni bağlantı, kullanıcı intern1 -> SELECT * FROM lab.supplier;  -> permission denied
DROP ROLE intern1;
```

### 2.6 Lab bitince temizlik (yalnızca demo rolünü siler)

```sql
RESET ROLE;
DROP OWNED BY lab_intern;   -- lab_intern'e verilen bütün yetkileri kaldırır
DROP ROLE lab_intern;
SELECT count(*) AS lab_intern_left FROM pg_roles WHERE rolname = 'lab_intern';   -- 0
```

---

## 3. Yanlış veriyle test (her test için ekran görüntüsü)

Her komut **bilerek hatalı** ve reddedilmesi gerekiyor. Reddedilen komut hiçbir şeyi değiştirmez, testler istenildiği kadar tekrarlanabilir. Her satırı `Ctrl+Enter` ile tek tek çalıştır; DBeaver'ın sonuç panelindeki hata mesajının ve SQLSTATE kodunun ekran görüntüsünü al.

```sql
SET search_path = lab, pg_catalog;
```

### 3.1 Tekrarlanan ID / anahtar (hocanın örneği: "duplicate ID")

```sql
-- T01 aynı birincil anahtar: 1 numaralı rol (Admin) zaten var
INSERT INTO role (role_id, role_name) VALUES (1, 'Second admin');

-- T02 aynı katalog numarası (UNIQUE)
INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c)
VALUES ('TAQ-001', 'Copy of Taq', 'REAGENT', 1, 'mL', -20);

-- T03 aynı kullanıcı adı (UNIQUE)
INSERT INTO app_user (username, password_hash, full_name, role_id) VALUES ('admin', 'x', 'Another admin', 1);

-- T04 aynı ürün için aynı lot numarası (bileşik UNIQUE: item_id + lot_no)
INSERT INTO lot (item_id, lot_no, expiry_date, initial_qty) VALUES (1, 'T-A1', current_date + 100, 5);

-- T05 ID'yi veritabanı üretir; elle yazılan ID reddedilir (identity sütunu)
INSERT INTO item (item_id, catalog_no, name, item_type, category_id, unit, storage_temp_c)
VALUES (1, 'NEW-01', 'Hand-made id', 'REAGENT', 1, 'mL', 4);
```

### 3.2 Eksik değer (hocanın örneği: "missing value")

```sql
-- T06 adı olmayan ürün
INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c)
VALUES ('NONAME-1', NULL, 'REAGENT', 1, 'mL', 4);

-- T07 son kullanma tarihi olmayan lot (tasarımımızda zorunlu)
INSERT INTO lot (item_id, lot_no, initial_qty) VALUES (1, 'NO-EXP', 5);

-- T08 rolü olmayan kullanıcı
INSERT INTO app_user (username, password_hash, full_name) VALUES ('norole', 'x', 'No role');
```

### 3.3 Olmayan kayda bağlantı (yabancı anahtar)

```sql
-- T09 olmayan kategori (99)
INSERT INTO item (catalog_no, name, item_type, category_id, unit, storage_temp_c)
VALUES ('X-FK', 'Bad category', 'REAGENT', 99, 'mL', 4);

-- T10 lotu ve fiyatı olan ürünü silmek (geçmiş izlenebilir kalmalı)
DELETE FROM item WHERE item_id = 1;
```

### 3.4 İş kuralları (CHECK)

```sql
-- T11 tanımsız ürün tipi
INSERT INTO item (catalog_no, name, item_type, category_id, unit) VALUES ('X-TYPE', 'Toy', 'TOY', 1, 'pcs');

-- T12 reaktifin saklama sıcaklığı olmalı (ISA kuralı ck_reagent_temp)
INSERT INTO item (catalog_no, name, item_type, category_id, unit) VALUES ('X-TEMP', 'Reagent no temp', 'REAGENT', 1, 'mL');

-- T13 negatif stok
UPDATE stock SET quantity = -1 WHERE lot_id = 1;

-- T14 son kullanma tarihi kabul tarihinden önce
INSERT INTO lot (item_id, lot_no, received_date, expiry_date, initial_qty)
VALUES (1, 'BAD-DATE', current_date, current_date - 1, 5);

-- T15 siparişi oluşturan kişinin kendi siparişini onaylaması
INSERT INTO purchase_order (supplier_id, created_by, approved_by) VALUES (1, 2, 2);
```

### 3.5 Stok prosedürlerine yanlış giriş (çağrının tamamı geri alınır)

```sql
-- T16 süresi dolmamış stoktan fazlasını çıkarmak
CALL sp_issue_stock(1, 1000, 3, 'lab-test');

-- T17 üç ondalıklı miktar
CALL sp_issue_stock(1, 1.234, 3, 'lab-test');

-- T18 negatif miktar
CALL sp_issue_stock(1, -5, 3, 'lab-test');

-- T19 süresi dolmuş lottan çıkış (6 numaralı ürünün tek lotu TU-1'in süresi dolmuş)
CALL sp_issue_stock(6, 1, 3, 'lab-test');

-- T20 gerekçesiz imha
CALL sp_dispose_stock(1, 2, 1, 3, '');

-- T21 son kullanma tarihi geçmiş mal kabulü
CALL sp_receive_stock(1, 'OLD-LOT', 1, current_date - 1, 10, 2, 3);
```

### Beklenen sonuçlar (29 Kasım'da denendi)

| Test | SQLSTATE | Mesaj (kısaltılmış) | Kural |
|---|---|---|---|
| T01 | 23505 | duplicate key … `role_pkey` | birincil anahtar |
| T02 | 23505 | duplicate key … `item_catalog_no_key` | UNIQUE |
| T03 | 23505 | duplicate key … `app_user_username_key` | UNIQUE |
| T04 | 23505 | duplicate key … `uq_lot` | bileşik UNIQUE |
| T05 | 428C9 | cannot insert a non-DEFAULT value into column "item_id" | GENERATED ALWAYS AS IDENTITY |
| T06 | 23502 | null value in column "name" … not-null | NOT NULL |
| T07 | 23502 | null value in column "expiry_date" … not-null | NOT NULL |
| T08 | 23502 | null value in column "role_id" … not-null | NOT NULL |
| T09 | 23503 | violates foreign key constraint `item_category_id_fkey` | FK |
| T10 | 23503 | update or delete on table "item" violates foreign key constraint … | FK (silme engeli) |
| T11 | 23514 | violates check constraint `item_item_type_check` | CHECK |
| T12 | 23514 | violates check constraint `ck_reagent_temp` | CHECK (ISA) |
| T13 | 23514 | violates check constraint `stock_quantity_check` | CHECK |
| T14 | 23514 | violates check constraint `ck_lot_dates` | CHECK |
| T15 | 23514 | violates check constraint `ck_po_approver` | CHECK |
| T16 | P0001 | Insufficient unexpired stock: short by 980.00 | prosedür (FEFO) |
| T17 | 22023 | Quantity must be positive with at most two decimal places | `fn_validate_qty` |
| T18 | 22023 | Quantity must be positive with at most two decimal places | `fn_validate_qty` |
| T19 | P0001 | Insufficient unexpired stock: short by 1 | süresi dolmuş lot kullanılmaz |
| T20 | 22023 | Disposal reason is required | prosedür |
| T21 | 22023 | Receipt requires a nonempty lot number and future expiry date | prosedür |

### 3.6 Hiçbir şeyin değişmediğinin kanıtı

```sql
SELECT * FROM v_stock_reconciliation WHERE difference <> 0;                       -- 0 satır
SELECT lot_no, quantity FROM lot JOIN stock USING (lot_id) WHERE item_id = 1;    -- T-A1 5.00, T-A2 15.00
```

### 3.7 Bonus: 70 otomatik test bir arada

`output/CME301-PostgreSQL/05_tests.sql` dosyasını açıp `Alt+X` ile çalıştır. Sonuç `passed 70, failed 0` olmalı; her şey geri alınır. Hoca "hepsini gösterin" derse bu tek ekran yeterli.

---

## Ekran görüntüsü listesi

Dosya adlarını şöyle verirsek rapora eklerken kolaylık olur:

| No | Ne | Önerilen dosya adı |
|---|---|---|
| 1 | Kurulum kontrolü (16 tablo, 5 view, 4 rol) | `01_install_check.png` |
| 2 | RA sorgularından 2–3 tanesi | `02_ra4_low_stock.png`, `02_ra9_division.png` |
| 3 | FEFO öncesi/sonrası (5+3) | `03_fefo.png` |
| 4 | `lab_intern` oluşturma ve yetkileri | `04_role_created.png` |
| 5 | İzin verilen okuma (stajyer) | `05_intern_allowed.png` |
| 6–10 | RED 1–5 (her biri ayrı) | `06_deny_supplier.png` … `10_deny_procedure.png` |
| 11 | Teknisyen doğrudan UPDATE reddi | `11_tech_deny_update.png` |
| 12–32 | T01–T21 (her biri ayrı) | `T01_duplicate_pk.png` … `T21_old_receipt.png` |
| 33 | Mutabakat 0 satır (hiçbir şey değişmedi) | `33_reconciliation.png` |

### Yedek görüntüler (`screenshots/` klasörü)

`screenshots/` klasöründe her testin yedek görüntüsü var; toplam 43 PNG, 30 Kasım 2026 10:04'te alındı:
- kurulum kontrolü ve RA sorguları (`01`–`09`);
- güvenlik testleri (`10`–`20`);
- 21 hatalı veri testi (`T01`–`T21`);
- hiçbir şeyin değişmediğinin kontrolü (`42`) ve 70 testin sonucu (`43`).

Bunlar DBeaver ekranı **değil**. `take_screenshots.ps1` her testi `cme301_lab` üzerinde gerçekten psql ile çalıştırdı. Betik psql'in çıktısını (komut, sonuç, hata, SQLSTATE) olduğu gibi terminal görünümünde PNG'ye çizdi. Her görüntünün üst satırında "psql capture" ve çalıştığı saat yazıyor. Labda DBeaver'dan görüntü alınamazsa ya da biri eksik kalırsa bunlar kullanılabilir.

Yeniden almak için (postgres şifresini bir kez sorar):

```powershell
powershell -ExecutionPolicy Bypass -File lab_phase2\take_screenshots.ps1
```

---

## Sorun çıkarsa

| Belirti | Çözüm |
|---|---|
| `relation "item" does not exist` ya da tablo adlarının altında sarı üçgen | Üst çubukta şemayı `lab@cme301_lab` yap ya da `SET search_path = lab, pg_catalog;` satırını önce çalıştır |
| Statistics'te "Query: -- …" ve "Updated Rows 0" | İmleç yorumdaydı; imleci komutun yazısına koyup `Ctrl+Enter` |
| "Execute dangerous queries … without a WHERE clause" penceresi | **Cancel**. Önce `SELECT current_user;` çalıştır; `lab_intern` değilse rolü oluştur ya da `SET ROLE` adımını tekrarla. (Yeni sürümdeki RED komutlarında `WHERE` var; bu pencere çıkmamalı.) |
| `role "lab_intern" already exists` | 2.2'deki `DO $$ … $$` bloğunu çalıştır, sonra tekrar `CREATE ROLE` |
| SET ROLE sonrası her şey reddediliyor | `RESET ROLE;` ile postgres'e dön |
| `current transaction is aborted` | Bir BEGIN bloğu içinde hata oldu: `ROLLBACK;` çalıştır |
| FEFO sonucu 5+3 değil, 8 çıkıyor | T-A1'in süresi dolmuş. Şemayı yeniden kur (1.0); tarihler bugüne göre hesaplanır |
| `must be owner` / `permission denied to create role` | Bağlantı kullanıcısı postgres değil; postgres ile bağlan |

---

Bu klasördeki yardımcı dosyalar (labda gerekmez):
- `run_lab_check.ps1`: üç SQL dosyasını psql ile çalıştırıp sonuçları `outputs/` klasörüne yazar.
- `take_screenshots.ps1`: yedek görüntüleri `screenshots/` klasörüne alır.
- `test_kur_database.ps1`: `kur_database.bat` dosyasını geçici bir veritabanında dener, sonra o veritabanını siler. 30 Kasım'da denendi: 16 tablo, 5 view, 4 rol, 70/70 test.
