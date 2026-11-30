# Tests kur_database.bat on a throwaway database (cme301_battest), re-checks lab_02_security.sql
# on cme301_lab, then drops the throwaway database. Asks for the postgres password once.
# Usage: powershell -ExecutionPolicy Bypass -File "F:\Projeler\Database Management\lab_phase2\test_kur_database.ps1"
$dir  = $PSScriptRoot
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$out  = Join-Path $dir 'outputs'
New-Item -ItemType Directory -Force $out | Out-Null
$sec = Read-Host 'postgres password' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$env:PGCLIENTENCODING = 'UTF8'; $env:LC_MESSAGES = 'C'
try {
    Write-Host '=== 1/3 kur_database.bat on cme301_battest (3 x Enter = default host/port/user, then any key)'
    # Answers: Enter (host), Enter (port), Enter (user), E (drop lab if it exists), then a key for pause.
    "`r`n`r`n`r`nE`r`n`r`n" | cmd /c "`"$dir\kur_database.bat`" cme301_battest" | Tee-Object (Join-Path $out 'kur_database_test.txt')
    Write-Host '=== 2/3 lab_02_security.sql on cme301_lab'
    cmd /c "`"$psql`" -h localhost -U postgres -d cme301_lab -X -q -b -v VERBOSITY=verbose -P pager=off -f `"$dir\lab_02_security.sql`" -o `"$out\lab_02_security.results.txt`" 2> `"$out\lab_02_security.errors.txt`""
    Write-Host ("    refusals: " + (Select-String -Path "$out\lab_02_security.errors.txt" -Pattern 'ERROR:').Count + " (expected 8)")
    Write-Host '=== 3/3 drop cme301_battest'
    & $psql -h localhost -U postgres -d postgres -X -q -c 'DROP DATABASE IF EXISTS cme301_battest'
    Write-Host 'Done.'
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
