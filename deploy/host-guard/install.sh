#!/usr/bin/env bash
# Install or update host-guard for this user. Each script is written to a temp
# file and renamed into place (atomic), so a safe-build.sh that is running at
# that moment keeps reading its own copy (editing it in place once made a
# running build execute a garbled line and start docker build twice).
set -euo pipefail
SRC="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
DEST="$HOME/.local/lib/host-guard"
mkdir -p "$DEST" "$HOME/.config/host-guard" "$HOME/.local/state/host-guard"
for f in resource-check.sh safe-build.sh claude-build-hook.sh; do
  tmp="$(mktemp "$DEST/.$f.XXXXXX")"
  cp "$SRC/$f" "$tmp"; chmod 755 "$tmp"; mv -f "$tmp" "$DEST/$f"
done
[ -f "$HOME/.config/host-guard/guard.env" ] || cp "$SRC/guard.env.example" "$HOME/.config/host-guard/guard.env"
echo "host-guard installed in $DEST"
