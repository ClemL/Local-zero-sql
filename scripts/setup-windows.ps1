<#
.SYNOPSIS
  Bootstraps a vanilla Windows 10/11 PC to build and run LocalZeroSQL.

.DESCRIPTION
  Checks for Git, Node.js 22+, the .NET 10 SDK, Rust (MSVC toolchain), Visual Studio C++ Build Tools,
  and Microsoft Edge WebView2 Runtime, installing any missing ones with winget.
  PATH is reloaded first and after each install so newly installed tools are detected in the same session.
  Unless -CheckOnly or -InstallOnly is specified, also compiles the .NET 10 win-x64 sidecar into
  src-tauri\binaries\sql-engine-x86_64-pc-windows-msvc.exe and installs frontend npm dependencies.
  Exits with code 1 if any prerequisite is still missing. Installers may show a UAC prompt.

.PARAMETER CheckOnly
  Report which build tools are present or missing without installing or building anything.

.PARAMETER InstallOnly
  Only check and install missing build tools; skip building the sidecar and running npm install.

.PARAMETER Run
  After setup completes, launch LocalZeroSQL immediately in dev mode (`npm run tauri dev`).

.PARAMETER BuildInstaller
  After setup completes, build standalone Windows installers (.msi and .exe) via `npm run tauri build`.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -BuildInstaller

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -CheckOnly
#>
[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$InstallOnly,
  [switch]$Run,
  [switch]$BuildInstaller
)

$ErrorActionPreference = "Stop"

if ($env:OS -ne "Windows_NT") {
  throw "This script supports Windows only."
}

$Root = Split-Path -Parent $PSScriptRoot

# A terminal keeps the PATH it started with. Merge in the saved values and keep session-only entries.
function Update-SessionPath {
  $separator = [IO.Path]::PathSeparator
  $wellKnown = @(
    (Join-Path $env:USERPROFILE ".cargo\bin")
    "C:\Program Files\dotnet"
    "C:\Program Files\nodejs"
    "C:\Program Files\Git\cmd"
  ) | Where-Object { Test-Path $_ }

  $saved = @(
    [Environment]::GetEnvironmentVariable("Path", "Machine")
    [Environment]::GetEnvironmentVariable("Path", "User")
    $env:PATH
  ) + @($wellKnown) | Where-Object { $_ }

  $entries = ($saved -join $separator) -split [regex]::Escape($separator) | Where-Object { $_ } | Select-Object -Unique
  $env:PATH = $entries -join $separator
}

function Test-Command([string]$Name) {
  return [bool](Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue)
}

# Each check returns the version or location found, or nothing when the requirement is not met.
function Get-GitVersion {
  if (-not (Test-Command "git")) { return }
  & git --version
}

function Get-NodeVersion {
  if (-not (Test-Command "node") -or -not (Test-Command "npm")) { return }
  $version = & node --version
  if ($version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) { return $version }
}

function Get-DotNetSdkVersion {
  if (-not (Test-Command "dotnet")) { return }
  @(& dotnet --list-sdks) | Where-Object { $_ -match '^10\.' } | ForEach-Object { ($_ -split ' ')[0] } | Select-Object -Last 1
}

function Get-RustVersion {
  if (-not (Test-Command "cargo") -or -not (Test-Command "rustc")) { return }
  # The sidecar file name and the linker setup both assume the MSVC toolchain, not the GNU one.
  $details = & rustc -vV
  if ($LASTEXITCODE -eq 0 -and ($details -match '^host: .*-windows-msvc$')) { return & cargo --version }
}

function Get-CppToolsPath {
  if (-not ${env:ProgramFiles(x86)}) { return }
  $vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/Installer/vswhere.exe"
  if (-not (Test-Path $vswhere)) { return }
  & $vswhere -products * -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}

function Get-WebView2Version {
  $regPaths = @(
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
  )
  foreach ($p in $regPaths) {
    if (Test-Path $p) {
      $pv = (Get-ItemProperty -Path $p -ErrorAction SilentlyContinue).pv
      if (-not [string]::IsNullOrWhiteSpace($pv) -and $pv -ne "0.0.0.0") {
        return $pv
      }
    }
  }
}

$tools = @(
  @{
    Name = "Git"; Id = "Git.Git"; Check = ${function:Get-GitVersion}; Extra = @()
    Hint = "Install Git for Windows and reopen PowerShell."
  }
  @{
    Name = "Node.js 22+"; Id = "OpenJS.NodeJS.LTS"; Check = ${function:Get-NodeVersion}; Extra = @()
    Hint = "If a version manager controls Node.js, select version 22 or later there."
  }
  @{
    Name = ".NET 10 SDK"; Id = "Microsoft.DotNet.SDK.10"; Check = ${function:Get-DotNetSdkVersion}; Extra = @()
    Hint = "Run 'dotnet --list-sdks' and look for a 10.x entry."
  }
  @{
    Name = "C++ Build Tools"; Id = "Microsoft.VisualStudio.2022.BuildTools"; Check = ${function:Get-CppToolsPath}
    Extra = @("--override", "--passive --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended")
    Hint = "If Build Tools were already installed, open Visual Studio Installer, choose Modify and add 'Desktop development with C++'."
  }
  @{
    Name = "Rust (MSVC)"; Id = "Rustlang.Rustup"; Check = ${function:Get-RustVersion}; Extra = @()
    Hint = "If rustup is already installed, run 'rustup default stable-msvc'."
  }
  @{
    Name = "WebView2 Runtime"; Id = "Microsoft.EdgeWebView2Runtime"; Check = ${function:Get-WebView2Version}; Extra = @()
    Hint = "Install Microsoft Edge WebView2 Evergreen Standalone Installer."
  }
)

Update-SessionPath

Write-Host "==> Checking Windows build prerequisites" -ForegroundColor Cyan
$missing = @()
foreach ($tool in $tools) {
  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found" -ForegroundColor Green
    continue
  }

  if ($CheckOnly) {
    Write-Host "[missing] $($tool.Name)" -ForegroundColor Yellow
    $missing += $tool
    continue
  }

  if (-not (Test-Command "winget")) {
    throw "winget was not found. Install 'App Installer' from the Microsoft Store, then run this script again."
  }

  Write-Host "[install] $($tool.Name) ($($tool.Id))..." -ForegroundColor Yellow
  $extra = $tool.Extra
  & winget install --id $tool.Id --exact --source winget --accept-package-agreements --accept-source-agreements @extra | Out-Host
  $wingetExitCode = $LASTEXITCODE

  # winget also returns non-zero for "already installed" and "restart needed", so the check decides.
  Update-SessionPath
  if ($tool.Id -eq "Rustlang.Rustup" -and (Test-Command "rustup") -and -not (& $tool.Check)) {
    & rustup default stable-x86_64-pc-windows-msvc | Out-Host
    Update-SessionPath
  }

  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found" -ForegroundColor Green
  }
  else {
    Write-Host "[missing] $($tool.Name) (winget exit code $wingetExitCode). $($tool.Hint)" -ForegroundColor Red
    $missing += $tool
  }
}

Write-Host ""
if ($missing.Count -gt 0) {
  Write-Host "Still missing: $(($missing | ForEach-Object { $_.Name }) -join ', ')" -ForegroundColor Red
  Write-Host "If tools were just installed, close and reopen PowerShell, then re-run this script."
  exit 1
}

if ($CheckOnly -or $InstallOnly) {
  Write-Host "All build tools are ready. Next, from the repository root:" -ForegroundColor Green
  Write-Host "  powershell -ExecutionPolicy Bypass -File .\scripts\build-sidecar.ps1"
  Write-Host "  npm install"
  Write-Host "  npm run tauri dev"
  exit 0
}

Push-Location $Root
try {
  Write-Host "==> Building .NET 10 self-contained win-x64 sidecar" -ForegroundColor Cyan
  & (Join-Path $PSScriptRoot "build-sidecar.ps1")
  $expectedSidecar = Join-Path $Root "src-tauri\binaries\sql-engine-x86_64-pc-windows-msvc.exe"
  if (-not (Test-Path $expectedSidecar)) {
    throw "Sidecar executable was not produced at $expectedSidecar"
  }
  Write-Host "[ok]      Sidecar ready: $expectedSidecar" -ForegroundColor Green

  Write-Host ""
  Write-Host "==> Installing frontend npm dependencies" -ForegroundColor Cyan
  & npm install
  if ($LASTEXITCODE -ne 0) {
    throw "npm install failed (exit code $LASTEXITCODE)."
  }
  Write-Host "[ok]      npm dependencies installed" -ForegroundColor Green

  if ($BuildInstaller) {
    Write-Host ""
    Write-Host "==> Building Windows installers (.msi / .exe)" -ForegroundColor Cyan
    & npm run tauri build
    if ($LASTEXITCODE -ne 0) {
      throw "npm run tauri build failed (exit code $LASTEXITCODE)."
    }
    Write-Host "[ok]      Installers built under src-tauri\target\release\bundle\" -ForegroundColor Green
  }
  elseif ($Run) {
    Write-Host ""
    Write-Host "==> Launching LocalZeroSQL in desktop dev mode" -ForegroundColor Cyan
    & npm run tauri dev
  }
  else {
    Write-Host ""
    Write-Host "Setup complete! Next commands from the repository root:" -ForegroundColor Green
    Write-Host "  Run in dev mode:           npm run tauri dev"
    Write-Host "  Build Windows installers:  npm run tauri build"
    Write-Host "  Run .NET sidecar tests:    dotnet test .\sidecar\LocalZeroSql.slnx"
  }
}
finally {
  Pop-Location
}
exit 0
