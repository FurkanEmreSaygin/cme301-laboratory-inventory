# Laboratuvar envanteri · Bütünleşik testler

15 Aralık 2026 · CME301 · Reagentry · e1bc25b

**GUI ve API · 28 geçti, 1 kaldı.** [Ekran görüntülü PDF](Rapor.pdf) · [Test tablosu](Testler.csv) · [Ham kayıtlar](gui.json)

Windows üzerinde PostgreSQL 17.11 ve örnek verilerle yeni bir veritabanı kuruldu. Express, reagentry_app kullanıcısıyla çalıştı. Derlenmiş React arayüzü Chrome 158.0.8127.108 üzerinde Playwright ile sınandı. Her rol için ayrı tarayıcı oturumu kullanıldı.

## Oturum bulgusu

G27–G29 için yalnızca test sürecinin saati ilerletildi. G29’da tarayıcı zamanlayıcısı da ilerletildi. Sunucu 30 dakikayı son API isteğinden itibaren sayıyor. Açık sekmede kullanıcı işlem yapmasa da /api/alerts/count her dakika bu süreyi yeniliyor. G29, kullanıcı hareketsizliği ölçütüne göre kaldı. Öneri, otomatik yenilemeleri süre hesabından çıkarmak.

## GUI ve API sonuçları

| Senaryo | Beklenen | Gerçekleşen | Geçti/Kaldı | Kanıt |
| --- | --- | --- | --- | --- |
| G01 · admin ile giriş | Admin rolüyle panel açılır. | HTTP 200 · Admin · Admin User | Geçti | [G01](png/G01.png) |
| G02 · manager ile giriş | Lab Manager rolüyle panel açılır. | HTTP 200 · Lab Manager · Manager User | Geçti | [G02](png/G02.png) |
| G03 · tech1 ile giriş | Technician rolüyle panel açılır. | HTTP 200 · Technician · Technician One | Geçti | [G03](png/G03.png) |
| G04 · viewer1 ile giriş | Viewer rolüyle panel açılır. | HTTP 200 · Viewer · Viewer One | Geçti | [G04](png/G04.png) |
| G05 · viewer1 · stok çıkışı yetkisi | Yazma menüsü gizlenir. POST /api/issue reddedilir. | Dört işlem gizlendi. 1 mL TAQ-001 çıkışı HTTP 403 (42501) aldı. Stok değişmedi. | Geçti | [G05](png/G05.png) · [Kayıt](gui.json) |
| G06 · manager · yinelenen kategori | PCR Reagents ikinci kez eklenemez. | HTTP 409 (23505). Tek kayıt kaldı. | Geçti | [G06](png/G06.png) |
| G07 · tech1 · Eksik lot numarası | Mal kabul formu gönderilmez. | Lütfen bu alanı doldurun. · POST sayısı 0 | Geçti | [G07](png/G07.png) |
| G08 · tech1 · geçmiş SKT | 01.02.2020 kabul edilmez. | Tarayıcı en erken 15.12.2026 tarihini istedi. İstek gönderilmedi. | Geçti | [G08](png/G08.png) |
| G09 · tech1 · Negatif miktar -2 | Mal kabul formu gönderilmez. | Değer 0,01 veya daha büyük olmalıdır. · POST sayısı 0 | Geçti | [G09](png/G09.png) |
| G10 · tech1 · Sıfır miktar 0 | Mal kabul formu gönderilmez. | Değer 0,01 veya daha büyük olmalıdır. · POST sayısı 0 | Geçti | [G10](png/G10.png) |
| G11 · tech1 · üç ondalık basamak | 1,234 paket reddedilir. | Tarayıcı 1,23 veya 1,24 önerdi. İstek gönderilmedi. | Geçti | [G11](png/G11.png) |
| G12 · API · 30 Şubat 2027 | Geçersiz tarih reddedilir, lot açılmaz. | HTTP 422 / 22008 · lot sayısı 9 → 9 | Geçti | [Kayıt](gui.json) |
| G13 · tech1 · mal kabul | QA-TUBE lotuna C1 dolabında 8 paket eklenir. | HTTP 200. Lot 20 açıldı, bakiye 8 paket oldu. Bir hareket eklendi. | Geçti | [G13](png/G13.png) |
| G14 · tech1 · yetersiz stok | 20 mL stokla 21 mL TAQ-001 çıkışı engellenir. | 1 mL eksik uyarısı çıktı. Önizleme devre dışı kaldı. | Geçti | [G14](png/G14.png) |
| G15 · API · iki lotu aşan çıkışta geri alma | İşlem reddedilir. T-A1 ve T-A2, hareket ve denetim kayıtları korunur. | HTTP 422 · T-A1 5 mL, T-A2 15 mL · hareket 15 → 15 · denetim 35 → 35 | Geçti | [Kayıt](gui.json) |
| G16 · tech1 · FEFO ile 7 mL çıkış | Önce T-A1’den 5, sonra T-A2’den 2 mL alınır. | T-A1 / 5 mL → T-A2 / 2 mL · kalan 13 mL | Geçti | [G16](png/G16.png) |
| G17 · tech1 · SKT önizlemesi | TU-1 hariç tutulur. Yalnız QA-TUBE uygundur. | 30 paket hariç, 8 paket uygun. | Geçti | [G17](png/G17.png) |
| G18 · tech1 · SKT kontrolüyle fiilî çıkış | 2 paket sadece QA-TUBE lotundan düşer. | TU-1 30 paket, QA-TUBE 6 paket kaldı. | Geçti | [G18](png/G18.png) |
| G19 · manager · QA-TUBE transferi | C1’den Lab Room A’ya 2 paket taşınır. Toplam 6 kalır. | HTTP 200 · C1 4 paket, Lab Room A 2 paket. | Geçti | [G19](png/G19.png) |
| G20 · admin · süresi geçmiş TU-1 imhası | 30 paketin tamamı imha edilir. | HTTP 200 · TU-1 30 → 0 paket. | Geçti | [imha](png/imha.png) · [G20](png/G20.png) |
| G21 · admin · denetim kaydı | Her harekette kullanıcı, tür ve miktar eşleşir. | tech1 için bir kabul ve üç çıkış, manager için bir transfer, admin için bir imha doğrulandı. Altı kayıt da eşleşti. | Geçti | [G21](png/G21.png) · [transfer](png/transfer.png) · [Kayıt](gui.json) |
| G22 · viewer1 · beş hatalı giriş | İlk dört giriş reddedilir, beşincide hesap kilitlenir. | 401 → 401 → 401 → 401 → 423 · ACCOUNT_LOCKED | Geçti | [G22](png/G22.png) |
| G23 · viewer1 · kilitliyken doğru parola | Kilit açılmadan oturum verilmez. | HTTP 423 / ACCOUNT_LOCKED | Geçti | [G23](png/G23.png) |
| G24 · admin · kilidi açma | Sayaç sıfırlanır ve doğru parola kabul edilir. | Kilit açma 200, yeni giriş 200 · sayaç 0 | Geçti | [G24](png/G24.png) |
| G25 · viewer1 · açık oturumda pasifleştirme | Stok verisi artık okunamaz. | Hesap güncelleme 200 · stok isteği 403 / 42501 | Geçti | [pasif](png/pasif.png) · [G25](png/G25.png) |
| G26 · viewer1 · pasif hesapla giriş | Doğru parola ile giriş reddedilir. | HTTP 403 / ACCOUNT_INACTIVE | Geçti | [G26](png/G26.png) |
| G27 · tech1 · 29 dakika istek yok | Stok ekranı açılır. | GET /api/stock HTTP 200 döndü. | Geçti | [G27](png/G27.png) |
| G28 · tech1 · 31 dakika istek yok | İlk istekte oturum kapanır. | HTTP 401 (SESSION_EXPIRED). Giriş ekranı açıldı. | Geçti | [G28](png/G28.png) |
| G29 · manager · açık sekmede 31 dakika | Kullanıcı 30 dakika işlem yapmazsa oturum kapanır. | 31 otomatik uyarı sorgusundan sonra /api/me HTTP 200 döndü. Oturum açık kaldı. | Kaldı | [G29](png/G29.png) · [Kayıt](gui.json) |

G12 ve G15 doğrudan API testleridir. İstek gövdeleri ve yanıtları gui.json içinde ilgili G koduyla bulunabilir. G05 ve G15 için balances dizilerindeki sıra lot kimliği, konum kimliği ve miktardır. Denetim sayısı yalnızca stock, lot ve stock_transaction tablolarını kapsar.

## SQL regresyonu

| SQL paketi | Geçti | Kaldı | Kanıt |
| --- | --- | --- | --- |
| Özgün 70 (1ae35ed) | 69 | 1 | [sql70.json](sql70.json) |
| Güncel 107 (e1bc25b) | 107 | 0 | [sql107.json](sql107.json) |

Aynı güncel şemada iki ayrı SQL paketi çalıştırıldı. Her iki işlem de ROLLBACK ile sonlandı. Özgün paketin son doğrulaması hata verince test istemcisi geri alma komutunu ayrıca yürüttü. Güncel pakette eski 70 testin tüm adları yer alıyor ve bu 70 kontrolün tamamı geçti.

Özgün R17 testi DRAFT durumundaki siparişi doğrudan APPROVED yapmayı denedi. PostgreSQL 23514 döndürdü. Güncel R17 öncesinde sipariş SUBMITTED durumuna getiriliyor. Bu geçişle yönetici onayı başarılı oldu. Eski çalıştırmanın 70/70 kaydı korundu.

## Yeniden kontrol

1. Yalıtılmış boş bir PostgreSQL kümesinde [kurulum dosyasını](../../output/CME301-PostgreSQL/00_install_all.sql) çalıştırın. Ek veri setini yüklemeyin.
2. [Güncel](../../output/CME301-PostgreSQL/05_tests.sql) ve [özgün](https://github.com/FurkanEmreSaygin/cme301-laboratory-inventory/blob/1ae35ed/output/CME301-PostgreSQL/05_tests.sql) dosyaları ayrı işlemlerde çalıştırın. Hata halinde ROLLBACK uygulayın.
3. [Projenin başlatma adımlarını](../../README.md) test veritabanı için uygulayın. G01–G29 sırasını izleyin. G13 için TUBE-15, QA-TUBE, 10.01.2028, Cabinet C1 ve 8 paket kullanın. Lot kimliği sıra değerine göre değişebilir.
4. G15 için tech1 oturumunda 21 mL çıkış isteği gönderin. Önce ve sonra stok satırlarını, hareket ve denetim sayılarını karşılaştırın. G21 sonunda lab.v_stock_reconciliation görünümünde difference <> 0 olan satır sayısı sıfır olmalıdır.
5. G26 sonrasında hesabı yeniden etkinleştirin. G27 ve G28 için arka plan isteklerini durdurun. G29 için otomatik sorguları açık bırakın.
