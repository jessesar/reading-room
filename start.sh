#!/bin/sh
# Starts the Reading Room on Mac or Linux.
#
#   ./start.sh /path/to/your/vault    the first time: opens that vault and remembers it
#   ./start.sh                        after that: opens the vault it remembers
#
# Leave the window open while you read. Ctrl-C closes the Reading Room.
# A vault path is read from where you are, before moving to the Reading Room's folder.
vault=""
if [ -n "$1" ]; then
  if [ ! -d "$1" ]; then
    echo "I can't find a folder at $1."
    exit 1
  fi
  vault=$(cd "$1" && pwd) || exit 1
fi
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "The Reading Room needs Node.js, version 20 or newer, and I can't find it."
  echo "Install it from https://nodejs.org (the LTS version), then run this again."
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 20 ]; then
  echo "The Reading Room needs Node.js 20 or newer; this computer has $(node --version)."
  echo "Install a newer one from https://nodejs.org (the LTS version), then run this again."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First run: installing what the Reading Room needs (this needs the internet once)…"
  npm install --no-audit --no-fund || exit 1
fi

if [ -n "$vault" ]; then
  # Remember it in the Reading Room's own config (data/config.json), never in the vault.
  node -e '
    const fs = require("fs"), path = require("path");
    const dir = process.env.READING_ROOM_DATA || "data";
    const file = path.join(dir, "config.json");
    let cfg = {};
    try { cfg = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch {}
    cfg.vault = process.argv[1];
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  ' "$vault" || exit 1
  echo "Remembered $vault: next time, ./start.sh is enough."
  export READING_ROOM_VAULT="$vault"
fi

exec node src/server.js
