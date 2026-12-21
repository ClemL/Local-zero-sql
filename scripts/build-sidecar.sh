#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT_DIR/sidecar/LocalZeroSql.Engine/LocalZeroSql.Engine.csproj"
OUT_DIR="$ROOT_DIR/src-tauri/binaries"
RID="${1:-win-x64}"

mkdir -p "$OUT_DIR"

echo "Publishing LocalZeroSql.Engine ($RID self-contained single-file)..."
dotnet publish "$PROJECT" \
  -c Release \
  -r "$RID" \
  --self-contained true \
  -p:PublishSingleFile=true \
  -p:IncludeNativeLibrariesForSelfExtract=true \
  -p:EnableCompressionInSingleFile=true

PUBLISH_DIR="$ROOT_DIR/sidecar/LocalZeroSql.Engine/bin/Release/net10.0/$RID/publish"

if [[ "$RID" == "win-x64" ]]; then
  cp -f "$PUBLISH_DIR/LocalZeroSql.Engine.exe" "$OUT_DIR/sql-engine-x86_64-pc-windows-msvc.exe"
  echo "Sidecar ready: $OUT_DIR/sql-engine-x86_64-pc-windows-msvc.exe"
elif [[ "$RID" == "linux-x64" ]]; then
  cp -f "$PUBLISH_DIR/LocalZeroSql.Engine" "$OUT_DIR/sql-engine-x86_64-unknown-linux-gnu"
  chmod +x "$OUT_DIR/sql-engine-x86_64-unknown-linux-gnu"
  echo "Sidecar ready: $OUT_DIR/sql-engine-x86_64-unknown-linux-gnu"
else
  echo "Unsupported RID: $RID (expected win-x64 or linux-x64)" >&2
  exit 1
fi
