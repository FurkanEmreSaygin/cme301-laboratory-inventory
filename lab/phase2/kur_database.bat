@echo off
rem ======================================================================
rem  COME301 Grup 1 - cme301_lab veritabanini tek tikla kurar
rem  1) psql'i bulur  2) veritabani yoksa olusturur  3) lab semasini kurar
rem  4) 70 otomatik testi calistirir (test degisiklikleri geri alinir)
rem  Kullanim: dosyaya cift tikla.  Baska ad icin: kur_database.bat baska_db
rem  Sifre yalnizca bu pencerede tutulur, hicbir yere yazilmaz.
rem ======================================================================
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
set "HERE=%~dp0"
set "DB=%~1"
if "%DB%"=="" set "DB=cme301_lab"
set "PGCLIENTENCODING=UTF8"
set "LC_MESSAGES=C"

echo.
echo  === COME301 Grup 1 - veritabani kurulumu: %DB% ===
echo.

rem ---------- 1. SQL dosyalarini bul (yerel klasor ya da GitHub reposu)
set "SQLDIR="
if exist "%HERE%..\db_hazir\00_install_all.sql" set "SQLDIR=%HERE%..\db_hazir"
if exist "%HERE%..\..\output\CME301-PostgreSQL\00_install_all.sql" set "SQLDIR=%HERE%..\..\output\CME301-PostgreSQL"
if exist "%HERE%00_install_all.sql" set "SQLDIR=%HERE%."
if not defined SQLDIR goto :nosql
echo  SQL klasoru : %SQLDIR%

rem ---------- 2. psql'i bul (C:\Program Files\PostgreSQL\<surum>\bin ya da PATH)
set "PSQL="
for %%v in (18 17 16 15 14 13) do if not defined PSQL if exist "C:\Program Files\PostgreSQL\%%v\bin\psql.exe" set "PSQL=C:\Program Files\PostgreSQL\%%v\bin\psql.exe"
if not defined PSQL for /f "delims=" %%p in ('where psql 2^>nul') do if not defined PSQL set "PSQL=%%p"
if not defined PSQL goto :nopsql
echo  psql        : %PSQL%
for %%d in ("%PSQL%") do set "PATH=%%~dpd;%PATH%"

rem ---------- 3. Baglanti bilgileri (Enter = varsayilan)
set "PGHOST=localhost"
set "PGPORT=5432"
set "PGUSER=postgres"
set /p "PGHOST=  Sunucu    [localhost]: "
set /p "PGPORT=  Port      [5432]     : "
set /p "PGUSER=  Kullanici [postgres] : "
rem The password is asked only if it is not already in PGPASSWORD (for example set by a test script).
if not defined PGPASSWORD for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$s = Read-Host '  Sifre' -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))"`) do set "PGPASSWORD=%%p"
set "Q=psql -X -q -v ON_ERROR_STOP=1 -P pager=off"
set "R=psql -X -q"

rem ---------- 4. Baglanti testi
%Q% -d postgres -tAc "SELECT 'Baglanti tamam: ' || version()"
if errorlevel 1 goto :noconn

rem ---------- 5. Veritabani yoksa olustur
set "EXISTS="
rem (inside for /f an unquoted = turns into a space, so these reads use R without -v ON_ERROR_STOP=1)
for /f "delims=" %%x in ('%R% -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '%DB%'"') do set "EXISTS=%%x"
if "%EXISTS%"=="1" goto :dbready
echo  Veritabani %DB% yok, olusturuluyor...
%Q% -d postgres -c "CREATE DATABASE %DB%"
if errorlevel 1 goto :fail
:dbready

rem ---------- 6. lab semasi varsa silmek icin onay iste
set "HASLAB="
for /f "delims=" %%x in ('%R% -d %DB% -tAc "SELECT 1 FROM pg_namespace WHERE nspname = 'lab'"') do set "HASLAB=%%x"
if not "%HASLAB%"=="1" goto :install
echo.
echo  DIKKAT: %DB% icinde lab semasi zaten var.
echo  Yeniden kurmak icin silinecek; butun lab tablolari ve verisi gider.
set "ANS="
set /p "ANS=  Silip yeniden kurayim mi? E / H : "
if /I not "%ANS%"=="E" goto :cancel
%Q% -d %DB% -c "DROP SCHEMA lab CASCADE"
if errorlevel 1 goto :fail
echo  Eski lab semasi silindi.

rem ---------- 7. Kurulum: 16 tablo, view, prosedur, ornek veri, roller
:install
echo.
echo  Kuruluyor: 00_install_all.sql ...
%Q% -d %DB% -f "%SQLDIR%\00_install_all.sql"
if errorlevel 1 goto :installfail

rem ---------- 8. Kontrol
echo.
%Q% -d %DB% -tAc "SELECT '  Tablo : ' || count(*) FROM information_schema.tables WHERE table_schema = 'lab' AND table_type = 'BASE TABLE'"
%Q% -d %DB% -tAc "SELECT '  View  : ' || count(*) FROM information_schema.views WHERE table_schema = 'lab'"
%Q% -d %DB% -tAc "SELECT '  Roller: ' || string_agg(rolname, ', ' ORDER BY rolname) FROM pg_roles WHERE rolname IN ('lab_admin', 'lab_manager', 'lab_technician', 'lab_viewer')"

rem ---------- 9. 70 otomatik test (hepsi ROLLBACK ile geri alinir)
if not exist "%SQLDIR%\05_tests.sql" goto :done
echo.
echo  Testler calisiyor: 05_tests.sql ...
psql -X -q -P pager=off -d %DB% -f "%SQLDIR%\05_tests.sql" > "%TEMP%\cme301_tests.txt" 2>&1
powershell -NoProfile -Command "$l = Get-Content (Join-Path $env:TEMP 'cme301_tests.txt'); for ($i = 0; $i -lt $l.Count; $i++) { if ($l[$i] -match 'passed\s*\|\s*failed') { '  ' + $l[$i]; '  ' + $l[$i+2] } }"
findstr /C:"Test suite failed" "%TEMP%\cme301_tests.txt" >nul && echo  [UYARI] Bazi testler basarisiz. Ayrinti: %TEMP%\cme301_tests.txt

:done
echo.
echo  === Kurulum tamam. DBeaver'da %DB% veritabanina baglanip lab dosyalarini calistirabilirsin. ===
set "PGPASSWORD="
echo.
pause
exit /b 0

:nosql
echo  [HATA] 00_install_all.sql bulunamadi.
echo         Bu dosyayi 00_install_all.sql ve 05_tests.sql ile ayni klasore koy.
goto :fail

:nopsql
echo  [HATA] psql.exe bulunamadi. PostgreSQL kurulu degil ya da farkli bir klasorde.
echo         Cozum: DBeaver'da veritabanina baglan, 00_install_all.sql dosyasini Alt+X ile calistir.
goto :fail

:noconn
echo  [HATA] PostgreSQL'e baglanilamadi. Sunucu, port, kullanici ve sifreyi kontrol et.
goto :fail

:installfail
echo  [HATA] Kurulum yarida kaldi. Yukaridaki ERROR satirina bak.
goto :fail

:cancel
echo  Iptal edildi, hicbir sey degismedi.
set "PGPASSWORD="
echo.
pause
exit /b 1

:fail
set "PGPASSWORD="
echo.
pause
exit /b 1
