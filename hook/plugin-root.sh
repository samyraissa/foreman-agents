#!/usr/bin/env bash
# Plugin-only SessionStart hook (wired in hook/hooks.json; `node src/cli.ts install` never runs it).
# Writes the plugin's folder, one line, to <config>/foreman-agents/plugin-root, only when it changed:
# the folder moves with every plugin update, and `doctor` reports it from this file.
# Never prints, always exits 0.
root=$(cd "$(dirname "$0")/.." 2>/dev/null && { pwd -W 2>/dev/null || pwd -P; }) || exit 0 # -W: Git Bash's C:/x form
f="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/foreman-agents/plugin-root"
[ "$(cat "$f" 2>/dev/null)" = "$root" ] ||
  { mkdir -p "${f%/*}" && printf '%s' "$root" > "$f.tmp.$$" && mv -f "$f.tmp.$$" "$f"; } >/dev/null 2>&1
exit 0
