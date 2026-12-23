<#
.SYNOPSIS
  Checks for the tools needed to build LocalZeroSQL on Windows and installs the missing ones with winget.

.DESCRIPTION
  Checks Node.js 22+, the .NET 10 SDK, Rust (MSVC toolchain) and the Visual Studio C++ Build Tools.
  PATH is reloaded first, so a tool installed after this terminal was opened is found, not reinstalled.
  Exits with code 1 if anything is still missing. Installers may show a UAC prompt.

.PARAMETER CheckOnly
  Report what is missing without installing anything.

.EXAMPLE
  .\scripts\setup-windows.ps1

.EXAMPLE
  .\scripts\setup-windows.ps1 -CheckOnly
#>
[CmdletBinding()]
param(
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"

if ($env:OS -ne "Windows_NT") {
  throw "This script supports Windows only."
}

# A terminal keeps the PATH it started with. Merge in the saved values and keep session-only entries.
function Update-SessionPath {
  $separator = [IO.Path]::PathSeparator
  $saved = @(
    [Environment]::GetEnvironmentVariable("Path", "Machine")
    [Environment]::GetEnvironmentVariable("Path", "User")
    $env:PATH
  ) | Where-Object { $_ }
  $entries = ($saved -join $separator) -split [regex]::Escape($separator) | Where-Object { $_ } | Select-Object -Unique
  $env:PATH = $entries -join $separator
}

function Test-Command([string]$Name) {
  return [bool](Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue)
}

# Each check returns the version or location found, or nothing when the requirement is not met.
function Get-NodeVersion {
  if (-not (Test-Command "node") -or -not (Test-Command "npm")) { return }
  $version = & node --version
  if ($version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) { return $version }
}

function Get-DotNetSdkVersion {
  if (-not (Test-Command "dotnet")) { return }
  & dotnet --list-sdks | Where-Object { $_ -match '^10\.' } | ForEach-Object { ($_ -split ' ')[0] } | Select-Object -Last 1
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

$tools = @(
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
)

Update-SessionPath

$missing = @()
foreach ($tool in $tools) {
  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found"
    continue
  }

  if ($CheckOnly) {
    Write-Host "[missing] $($tool.Name)"
    $missing += $tool
    continue
  }

  if (-not (Test-Command "winget")) {
    throw "winget was not found. Install 'App Installer' from the Microsoft Store, then run this script again."
  }

  Write-Host "[install] $($tool.Name) ($($tool.Id))..."
  $extra = $tool.Extra
  & winget install --id $tool.Id --exact --source winget --accept-package-agreements --accept-source-agreements @extra | Out-Host
  $wingetExitCode = $LASTEXITCODE

  # winget also returns non-zero for "already installed" and "restart needed", so the check decides.
  Update-SessionPath
  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found"
  }
  else {
    Write-Host "[missing] $($tool.Name) (winget exit code $wingetExitCode). $($tool.Hint)"
    $missing += $tool
  }
}

Write-Host ""
if ($missing.Count -gt 0) {
  Write-Host "Still missing: $(($missing | ForEach-Object { $_.Name }) -join ', ')"
  exit 1
}

Write-Host "All build tools are ready. Next, from the repository root:"
Write-Host "  .\scripts\build-sidecar.ps1"
Write-Host "  npm install"
Write-Host "  npm run tauri dev"
exit 0
