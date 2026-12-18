#!/bin/zsh
# SendtoTV launcher — starts the local server if needed, then opens the UI.
set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

PROJECT_DIR="__PROJECT_DIR__"
CONFIG_FILE="${SENDTOTV_CONFIG:-$HOME/.sendtotv/config.json}"
LOG_DIR="$HOME/.sendtotv"
mkdir -p "$LOG_DIR"

# Locate Node (Homebrew, system, or common version managers).
NODE_BIN=""
for candidate in "${SENDTOTV_NODE:-}" /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null)"; do
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    NODE_BIN="$candidate"
    break
  fi
done

if [[ -z "$NODE_BIN" ]]; then
  osascript -e 'display alert "SendtoTV" message "Node.js was not found. Install it with: brew install node" as critical' >/dev/null 2>&1
  exit 1
fi

# Read the configured port (default 8090).
PORT="$("$NODE_BIN" --input-type=module -e 'import { readFileSync } from "node:fs"; try { const c = JSON.parse(readFileSync(process.argv[1], "utf8")); process.stdout.write(String(Number(c.port) || 8090)); } catch { process.stdout.write("8090"); }' "$CONFIG_FILE" 2>/dev/null)"
[[ "$PORT" =~ ^[0-9]+$ ]] || PORT=8090
URL="http://localhost:${PORT}"

is_running() {
  curl -fsS --max-time 1 "$URL/api/health" 2>/dev/null | grep -q '"ok"'
}

if ! is_running; then
  if [[ ! -f "$PROJECT_DIR/server/index.js" ]]; then
    osascript -e "display alert \"SendtoTV\" message \"The SendtoTV project folder is missing: $PROJECT_DIR\" as critical giving up after 15" >/dev/null 2>&1
    exit 1
  fi
  # Run from $HOME so Node never resolves its working directory inside a
  # TCC-protected folder (Documents/Desktop/Downloads); pass absolute paths.
  cd "$HOME" || cd /
  nohup "$NODE_BIN" "$PROJECT_DIR/server/index.js" --no-open >> "$LOG_DIR/server.log" 2>&1 &
  echo $! > "$LOG_DIR/server.pid"
  for _ in {1..80}; do
    is_running && break
    sleep 0.25
  done
fi

if is_running; then
  open "$URL"
else
  osascript -e 'display alert "SendtoTV could not start" message "Check the log at ~/.sendtotv/server.log for details." as critical giving up after 15' >/dev/null 2>&1
  exit 1
fi
