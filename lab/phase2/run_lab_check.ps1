# Runs the three lab scripts against cme301_lab and saves results and errors to lab_phase2\outputs.
# Usage: powershell -ExecutionPolicy Bypass -File "F:\Projeler\Database Management\lab_phase2\run_lab_check.ps1"
# Asks for the postgres password once; it is kept only in this process. Changes nothing permanently:
# every wrong-data test is refused, the demo blocks end with ROLLBACK and the demo role is dropped at the end.
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$dir  = $PSScriptRoot
$out  = Join-Path $dir 'outputs'
New-Item -ItemType Directory -Force $out | Out-Null

$sec = Read-Host 'postgres password' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$env:PGCLIENTENCODING = 'UTF8'
$env:LC_MESSAGES = 'C'

try {
    foreach ($f in 'lab_01_install_and_queries', 'lab_02_security', 'lab_03_wrong_data') {
        Write-Host "--- $f"
        $sql = Join-Path $dir "$f.sql"
        $res = Join-Path $out "$f.results.txt"
        $err = Join-Path $out "$f.errors.txt"
        # cmd does the redirection so the files stay UTF-8 and psql's stderr notices do not stop PowerShell.
        # -b echoes each failed statement next to its error; VERBOSITY verbose adds the SQLSTATE code.
        cmd /c "`"$psql`" -h localhost -U postgres -d cme301_lab -X -q -b -v VERBOSITY=verbose -P pager=off -f `"$sql`" -o `"$res`" 2> `"$err`""
        $n = (Select-String -Path $err -Pattern 'ERROR:').Count
        Write-Host "    errors: $n (see outputs\$f.errors.txt)"
    }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
Write-Host 'Done.'
