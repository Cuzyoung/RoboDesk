#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

.venv/bin/uvicorn robodesk.main:create_app --factory --host 127.0.0.1 --port 8420 --reload &
BACK_PID=$!

trap 'kill "$BACK_PID" 2>/dev/null || true' EXIT

cd "$ROOT_DIR/web"
npm run dev
