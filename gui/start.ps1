# Reagentry: builds the web GUI and starts the API server against the cme301_lab database.
# Usage (PowerShell):
#   powershell -ExecutionPolicy Bypass -File "F:\Projeler\Database Management\gui\start.ps1"
#   add -ResetPasswords to give every app user a new test password
# Asks for the postgres password once; it is kept only in this process.
param([switch]$ResetPasswords, [switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$root   = $PSScriptRoot
$server = Join-Path $root 'server'
$web    = Join-Path $root 'web'

if (-not (Test-Path (Join-Path $server 'node_modules'))) {
    Write-Host '--- Installing server packages'
    Push-Location $server; npm install --no-fund --no-audit; Pop-Location
}
if (-not $SkipBuild) {
    if (-not (Test-Path (Join-Path $web 'node_modules'))) {
        Write-Host '--- Installing web packages'
        Push-Location $web; npm install --no-fund --no-audit; Pop-Location
    }
    Write-Host '--- Building the web GUI'
    Push-Location $web; npm run build; if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'web build failed' }; Pop-Location
}

$sec = Read-Host 'postgres password' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$env:PGHOST = 'localhost'; $env:PGPORT = '5432'; $env:PGUSER = 'postgres'; $env:PGDATABASE = 'cme301_lab'

Push-Location $server
try {
    if ($ResetPasswords) { node init_demo_users.js --reset } else { node init_demo_users.js }
    Write-Host '--- Open http://localhost:3001 (Ctrl+C stops the server)'
    node index.js
} finally {
    Pop-Location
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
