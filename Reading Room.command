#!/bin/zsh
# Double-click to open Reading Room. Leave the window open while you read.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ ! -d node_modules ]; then
  echo "First run: installing (needs internet once)…"
  npm install --no-audit --no-fund || exit 1
fi
exec node src/server.js
