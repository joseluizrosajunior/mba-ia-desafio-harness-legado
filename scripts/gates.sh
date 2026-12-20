#!/usr/bin/env bash
# Roda todas as verificações dos gates (G1..G12) sem parar na primeira
# falha. Uso: ./scripts/gates.sh [--only G1,G2]
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec node "$ROOT/scripts/gates.mjs" "$@"
