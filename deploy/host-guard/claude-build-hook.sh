#!/usr/bin/env python3
# Claude Code PreToolUse hook (Bash): refuse image/app builds that bypass the guard.
# Installed at ~/.local/lib/host-guard/claude-build-hook.sh; registered in ~/.claude/settings.json.
# Text inside quotes and heredocs is ignored (so `grep "docker build" …` or a commit
# message is not a build). Exit 2 = block, 0 = allow.
import json
import re
import sys

try:
    cmd = json.load(sys.stdin).get("tool_input", {}).get("command", "") or ""
except Exception:
    sys.exit(0)

if "host-guard/safe-build.sh" in cmd:
    sys.exit(0)

bare = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?.*?\n\1\b", " ", cmd, flags=re.S)
bare = re.sub(r"'[^']*'", " ", bare)
bare = re.sub(r'"(?:\\.|[^"\\])*"', " ", bare)

start = r"(?:^|[;&|(\n]|`|\$\()\s*(?:\w+=\S*\s+)*(?:(?:sudo|time|exec|nohup)\s+|nice\s+(?:-n\s*-?\d+\s+)?|ionice\s+(?:-c\s*\d\s+)?(?:-n\s*\d\s+)?)*"
build = (
    r"(?:docker(?:-buildx)?\s+(?:buildx\s+)?build\b"
    r"|docker[\s-]compose\b[^;&|\n]*\b(?:build\b|up\b[^;&|\n]*--build)"
    r"|(?:npx\s+)?next\s+build\b"
    r"|npm\s+run\s+build\b)"
)
if re.search(start + build, bare):
    sys.stderr.write(
        "Blocked by host-guard: builds on this server must go through "
        "~/.local/lib/host-guard/safe-build.sh (host-wide lock, 8 GiB memory gate, checkpoint, logging). "
        "Example: ~/.local/lib/host-guard/safe-build.sh -- -t <tag> .   If resources are short it exits 75: "
        "defer, do not retry in a loop, and never stop other agents' processes or containers to free memory.\n"
    )
    sys.exit(2)
sys.exit(0)
