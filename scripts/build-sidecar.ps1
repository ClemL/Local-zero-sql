$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Project = Join-Path $Root "sidecar/LocalZeroSql.Engine/LocalZeroSql.Engine.csproj"
$PublishDir = Join-Path $Root "sidecar/LocalZeroSql.Engine/bin/Release/net10.0/win-x64/publish"
$OutDir = Join-Path $Root "src-tauri/binaries"
$TargetExe = Join-Path $OutDir "sql-engine-x86_64-pc-windows-msvc.exe"

Write-Host "Publishing LocalZeroSql.Engine (win-x64 self-contained single-file)..."
dotnet publish $Project `
  -c Release `
  -r win-x64 `
  --self-contained true `
  -p:PublishSingleFile=true `
  -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true

# $ErrorActionPreference does not cover native commands, so check the exit code: otherwise a failed
# publish carries on and can copy a stale executable.
if ($LASTEXITCODE -ne 0) {
  throw "dotnet publish failed with exit code $LASTEXITCODE."
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item -Force (Join-Path $PublishDir "LocalZeroSql.Engine.exe") $TargetExe

Write-Host "Sidecar ready: $TargetExe"
