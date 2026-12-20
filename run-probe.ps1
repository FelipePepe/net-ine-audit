<#
.SYNOPSIS
Runs the probe on the INE zip and a folder holding the six TGT*.csv exports (Windows counterpart of run-probe.sh).

.DESCRIPTION
With -Download the script fetches the INE zip first (edition MMYYYY, default 072026) into downloads\ with a
progress bar, reuses it on later runs, and starts the probe when the download has been verified.
Stage lines and the progress bar do not go to stdout, so redirecting stdout keeps the report clean.
Needs Node 20+, pnpm and curl.exe (shipped with Windows 10 1803+ and Windows 11).
INE_BASE_URL overrides the INE folder URL (used to test against a local server).

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\run-probe.ps1 -Download -CsvDir C:\exports

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\run-probe.ps1 -Zip caj_esp_072026.zip -CsvDir C:\exports -OutDir out-probe -Full
#>
[CmdletBinding(DefaultParameterSetName = 'Local')]
param(
  [Parameter(ParameterSetName = 'Local', Mandatory = $true)]
  [string]$Zip,

  [Parameter(ParameterSetName = 'Download', Mandatory = $true)]
  [switch]$Download,

  [Parameter(ParameterSetName = 'Download')]
  [ValidatePattern('^(0[1-9]|1[0-2])[0-9]{4}$')]
  [string]$Edition = '072026',

  [Parameter(Mandatory = $true)]
  [string]$CsvDir,

  [string]$OutDir = 'out-probe',

  [switch]$Full
)

$ErrorActionPreference = 'Stop'

$baseUrl = if ($env:INE_BASE_URL) { $env:INE_BASE_URL } else { 'https://www.ine.es/prodyser/callejero/caj_esp' }

function Stop-WithError([string]$Message) {
  [Console]::Error.WriteLine("error: $Message")
  exit 2
}

# SHA-256 of the editions whose checksum is documented in the README.
function Get-KnownSha([string]$Ed) {
  switch ($Ed) {
    '072026' { return 'b2e4522a8870558f7300a44b4575ec32b45d2c19f60b8324dd5c951609a3cac6' }
    default { return '' }
  }
}

# True when the file is a zip and, for a known edition, its SHA-256 matches.
function Test-Zip([string]$Ed, [string]$File) {
  $stream = [System.IO.File]::OpenRead($File)
  try {
    $first = $stream.ReadByte()
    $second = $stream.ReadByte()
  } finally {
    $stream.Dispose()
  }
  if ($first -ne 0x50 -or $second -ne 0x4B) {
    [Console]::Error.WriteLine("error: $File is not a zip file")
    return $false
  }
  $actual = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLower()
  $expected = Get-KnownSha $Ed
  if ($expected -eq '') {
    Write-Host "SHA-256 $actual (edition $Ed has no documented checksum: unverified)"
    return $true
  }
  if ($actual -ne $expected) {
    [Console]::Error.WriteLine("error: SHA-256 mismatch for $File")
    [Console]::Error.WriteLine("  expected $expected")
    [Console]::Error.WriteLine("  actual   $actual")
    return $false
  }
  Write-Host "SHA-256 verified ($actual)"
  return $true
}

# Downloads the edition to $Dest through a .part file (resumable), checking it before it gets its final name.
function Get-IneZip([string]$Ed, [string]$Dest) {
  if (-not (Get-Command curl.exe -ErrorAction SilentlyContinue)) {
    Stop-WithError 'curl.exe was not found (it ships with Windows 10 1803+ and Windows 11)'
  }
  $url = "$baseUrl/caj_esp_$Ed.zip"
  $part = "$Dest.part"
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dest) | Out-Null
  if (Test-Path -LiteralPath $Dest) {
    Write-Host "[1/2] Found $Dest, checking it"
    if (Test-Zip $Ed $Dest) { return }
    Write-Host '      the stored file is not valid: downloading it again'
    Remove-Item -LiteralPath $Dest -Force
  }
  Write-Host "[1/2] Downloading $url"
  & curl.exe -fL --progress-bar -C - -o $part $url
  $status = $LASTEXITCODE
  if ($status -eq 33) {
    # The server could not resume the partial file: start over.
    Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
    & curl.exe -fL --progress-bar -o $part $url
    $status = $LASTEXITCODE
  }
  if ($status -ne 0) {
    Stop-WithError "download failed (curl exit $status); a partial file is kept and the next run resumes it"
  }
  Move-Item -LiteralPath $part -Destination $Dest -Force
  if (-not (Test-Zip $Ed $Dest)) {
    Remove-Item -LiteralPath $Dest -Force
    exit 2
  }
}

if ($PSCmdlet.ParameterSetName -eq 'Download') {
  $zipPath = Join-Path (Join-Path $PSScriptRoot 'downloads') "caj_esp_$Edition.zip"
} else {
  if (-not (Test-Path -LiteralPath $Zip -PathType Leaf)) { Stop-WithError "zip not found: $Zip" }
  $zipPath = (Resolve-Path -LiteralPath $Zip).Path
}

if (-not (Test-Path -LiteralPath $CsvDir -PathType Container)) { Stop-WithError "folder not found: $CsvDir" }
$csv = (Resolve-Path -LiteralPath $CsvDir).Path
$out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)

# Fail before a 50 MB download when the exports are missing.
$tables = 'TGTPROVIN', 'TGTMUNICI', 'TGTCODPOS', 'TGTENTCOL', 'TGTENTSIN', 'TGTNUCLEO'
foreach ($table in $tables) {
  if (-not (Test-Path -LiteralPath (Join-Path $csv "$table.csv") -PathType Leaf)) {
    Stop-WithError "missing $(Join-Path $csv "$table.csv")"
  }
}

if ($PSCmdlet.ParameterSetName -eq 'Download') {
  Get-IneZip $Edition $zipPath
  Write-Host '[2/2] Running the probe'
}

$probeArgs = @(
  '--silent', 'probe', '--',
  '--zip', $zipPath,
  '--provin', (Join-Path $csv 'TGTPROVIN.csv'),
  '--munici', (Join-Path $csv 'TGTMUNICI.csv'),
  '--codpos', (Join-Path $csv 'TGTCODPOS.csv'),
  '--entcol', (Join-Path $csv 'TGTENTCOL.csv'),
  '--entsin', (Join-Path $csv 'TGTENTSIN.csv'),
  '--nucleo', (Join-Path $csv 'TGTNUCLEO.csv'),
  '--out', $out
)
if ($Full) { $probeArgs += '--full' }

Set-Location -LiteralPath $PSScriptRoot
& pnpm @probeArgs
exit $LASTEXITCODE
