#!/usr/bin/env bash
# Usage: ./start.sh risk|ledger   (reads GC_PROJECT_KEY from .env; set GG and PYHOME if not default)
cd "$(dirname "$0")"; set -a; [ -f .env ] && . ./.env; set +a
GG="${GG:-$HOME/tools/gg/bin/gg.exe}"
export PATH="${PYHOME:-$LOCALAPPDATA/Python/pythoncore-3.14-64}:$HOME/tools/node:$PATH"
case "$1" in
  risk)   cd risk-python && exec "$GG" --runtime python --modules ./ --port 8090 --httpPort 8091 ${GC_PROJECT_KEY:+--projectKey "$GC_PROJECT_KEY"} ;;
  ledger) cd ledger-node && exec "$GG" --runtime nodejs --modules ./package.json --port 8070 --httpPort 8071 ${GC_PROJECT_KEY:+--projectKey "$GC_PROJECT_KEY"} ;;
  *) echo "usage: $0 risk|ledger" ;;
esac
