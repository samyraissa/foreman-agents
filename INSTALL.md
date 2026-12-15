# Installing foreman-agents

Steps for a coding agent (or a person) installing foreman-agents into Claude Code. Ask your agent: *"Install foreman-agents by following https://raw.githubusercontent.com/samyraissa/foreman-agents/main/INSTALL.md"*.

foreman-agents installs one of two ways:

- **Plugin (recommended)** - from this repo's own plugin marketplace. The hooks and the `/foreman-agents` command load with the plugin.
- **Repo clone** - `git clone` into a folder of your choice, then `node src/cli.ts install` merges the hooks into `settings.json`.

Never both on one machine: both hooks run, and every event is spooled twice.

foreman-agents is a separate plugin from the original foreman-vision: its own plugin id (`foreman-agents@foreman-agents`), hook scripts (`fa-*.sh`), data folder (`~/.claude/foreman-agents`), config file (`~/.claude/foreman-agents.conf`) and default port (4790). An installed foreman-vision is not a reason to stop, and these steps never change or remove it.

The browser UI is prebuilt in `web/dist`, so the dashboard and the Claude Code hooks need no `npm install`. Team mode (`node src/cli.ts team run`) needs two npm packages, so it runs only from a repo clone, after step 4 installs them.

Paths below say `~/.claude`. When `CLAUDE_CONFIG_DIR` is set, Claude Code and foreman-agents use that folder instead, and so do the commands below (`c` in them).

## Rules for the agent

- Run the steps in order. Every step is safe to run again.
- On any error, stop and report it to the user with the command's output. Do not work around it.
- Change `settings.json` only through `node src/cli.ts install` and `node src/cli.ts uninstall`. They back it up first (`settings.json.fa-backup-<time>`), write nothing when it is not valid JSON, write it in place, and touch only foreman-agents's own hook entries.
- Ask the user before installing a plugin, before removing a foreman-agents install, before starting the server and before deleting any folder.
- Run every command in bash. On Windows that is Git Bash, the shell Claude Code runs hooks in.

## 1. Check the tools

```sh
for c in claude node bash jq curl; do command -v "$c" >/dev/null || echo "missing: $c"; done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); if (a < 22 || (a === 22 && b < 18)) console.log("node " + process.versions.node + " is too old: needs 22.18 or newer")'
jq --version
```

The repo-clone method also needs `git`. Missing or old `node`: install the current LTS from [nodejs.org](https://nodejs.org/) (Windows: `winget install OpenJS.NodeJS.LTS`, macOS: `brew install node`). Missing `jq`: `winget install jqlang.jq` (Windows), `brew install jq` (macOS), `sudo apt-get install -y jq` (Debian/Ubuntu). Then open a new shell and check again. Missing `bash`, `curl` or `git` on Windows: install [Git for Windows](https://git-scm.com/download/win). Missing `claude`: install [Claude Code](https://docs.anthropic.com/en/docs/claude-code) first.

Without `jq` in the hook's shell, the hook writes nothing and foreman-agents shows no sessions. Without `curl` there, the pop-up cannot answer the main agent's questions; everything else works.

## 2. Choose the method

Look for a foreman-agents that is already installed:

```sh
c="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; s="$c/settings.json"
claude plugin list --json | jq -r '.[] | select(.id | startswith("foreman-agents@")) | "found: plugin \(.id)"'
[ -f "$s" ] && jq -r '.hooks // {} | [.. | .command? // empty | strings | select(test("^bash \"[^\"]*/fa-hook\\.sh\" \""))]
  | map(capture("^bash \"(?<p>[^\"]*)/hook/fa-hook\\.sh\"").p // "unknown folder") | unique[] | "found: repo clone hooks in settings.json, clone \(.)"' "$s"
[ -f "$c/foreman-agents/plugin-root" ] && echo "found: plugin marker $c/foreman-agents/plugin-root -> $(cat "$c/foreman-agents/plugin-root")"
```

- `found: plugin` - the plugin is installed.
- `found: repo clone hooks` - a clone was installed with `node src/cli.ts install`; the line names the clone folder.
- `found: plugin marker` alone, with no plugin line - a leftover of an earlier plugin install. Remove it with `rm -f "$c/foreman-agents/plugin-root"`.

Ask the user which method they want, plugin or repo clone; recommend the plugin. If foreman-agents is already installed one way, suggest keeping that way. Then run step 3 for the plugin or step 4 for the repo clone. If the other method was found, step 5 removes it, after the user agrees.

## 3. Plugin: add the marketplace and install

This repo is its own plugin marketplace, named `foreman-agents`, with one plugin, also named `foreman-agents`:

```sh
m=$(claude plugin marketplace list --json)
if printf '%s' "$m" | jq -e '.[] | select(.name == "foreman-agents" and .repo == "samyraissa/foreman-agents")' >/dev/null; then
  claude plugin marketplace update foreman-agents
elif printf '%s' "$m" | jq -e '.[] | select(.name == "foreman-agents")' >/dev/null; then
  echo "STOP: a marketplace named foreman-agents exists with another source"
else
  claude plugin marketplace add samyraissa/foreman-agents
fi
```

On `STOP`, show the user `claude plugin marketplace list --json` and ask what to do. Do not remove their marketplace, and do not go on. Otherwise install the plugin, or update it if it is already there:

```sh
if claude plugin list --json | jq -e '.[] | select(.id == "foreman-agents@foreman-agents")' >/dev/null; then
  claude plugin update foreman-agents@foreman-agents
else
  claude plugin install foreman-agents@foreman-agents
fi
```

The hooks come with the plugin and load with it. Nothing goes into `settings.json` for them. At every session start the plugin also writes its folder to `~/.claude/foreman-agents/plugin-root`, which `doctor` reports. Go to step 5.

## 4. Repo clone: clone and install the hooks

Ask the user where the clone should go; `~/foreman-agents` is a good default. Never put it under `~/.claude/skills/`: Claude Code loads a folder there as a plugin too, and its hooks would run next to the ones `install` writes.

```sh
d="$HOME/foreman-agents"   # the folder the user chose
case "$d" in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/"*) echo "STOP: $d is under the skills folder" ;;
  *) if [ -d "$d/.git" ]; then git -C "$d" pull --ff-only
     elif [ -e "$d" ]; then echo "STOP: $d exists but is not a git clone"
     else git clone https://github.com/samyraissa/foreman-agents.git "$d"
     fi ;;
esac
```

On `STOP`, ask the user for another folder. Do not delete anything. Then merge the hooks into `settings.json`:

```sh
d="$HOME/foreman-agents"   # the same folder
node "$d/src/cli.ts" install
```

Then install the two runtime packages team mode needs (`@modelcontextprotocol/sdk` and `zod`), without the dev dependencies:

```sh
npm --prefix "$d" ci --omit=dev
```

It prints `written, backup: <file>`, `written` (no `settings.json` existed) or `no change`. It registers `hook/fa-hook.sh` for eleven hook events, and the answer hook `hook/fa-ask.sh` for `PermissionRequest` on `AskUserQuestion`, with absolute paths, replacing entries that point at an older clone. If the folder moves later, or `spool-dir` changes, run it again.

## 5. Remove the other method (ask first)

Only when step 2 found the method the user did not choose. Tell the user what was found and ask before removing it.

**Chose the plugin, repo clone hooks were found.** On yes, remove the clone's hook entries with the plugin's own copy of the command. It takes a backup first and leaves every other hook:

```sh
p=$(claude plugin list --json | jq -r 'first(.[] | select(.id == "foreman-agents@foreman-agents") | .installPath)' | tr -d '\r')
node "$p/src/cli.ts" uninstall
```

The clone folder stays. It may hold the user's own changes; tell them where it is (step 2 named it) and that they can delete it once they have kept what they need.

**Chose the repo clone, the plugin was found.** On yes:

```sh
claude plugin uninstall foreman-agents@foreman-agents
rm -f "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/foreman-agents/plugin-root"
```

The user may also remove the marketplace with `claude plugin marketplace remove foreman-agents`; ask first.

The spool folder `~/.claude/foreman-agents/` and `~/.claude/foreman-agents.conf` are shared by both methods and stay.

## 6. Verify

The plugin must be in the plugin list and enabled; a repo clone must not be there:

```sh
claude plugin list --json | jq -r '.[] | select(.id | startswith("foreman-agents@")) | "\(.id) enabled=\(.enabled)"'
```

For the plugin, exactly one line must show: `foreman-agents@foreman-agents enabled=true`. Disabled: run `claude plugin enable foreman-agents@foreman-agents`. For a repo clone, no line must show; a line means both methods are installed, so go back to step 5.

Then run the doctor from the folder that was installed. Plugin:

```sh
p=$(claude plugin list --json | jq -r 'first(.[] | select(.id == "foreman-agents@foreman-agents") | .installPath)' | tr -d '\r')
node "$p/src/cli.ts" doctor
```

Repo clone:

```sh
d="$HOME/foreman-agents"   # the clone folder from step 4
node "$d/src/cli.ts" doctor
```

- The `jq` line must show a version, not `MISSING`. A `curl` line with `MISSING` only means the pop-up cannot answer questions; tell the user.
- Plugin: `plugin: foreman-agents@foreman-agents enabled, ...`, `hook entries: none in ...; the plugin brings its own` and `answer hook (...): from the plugin`. Until the first new session starts, the plugin line says `folder not recorded yet`; that is fine.
- Repo clone: `plugin: not installed`, `hook entries: 11/11 events` and `answer hook (...): installed`.
- A `WARNING` line means both methods are active: go back to step 5.

Ask the user whether to start the view now. On yes, for the plugin:

```sh
p=$(claude plugin list --json | jq -r 'first(.[] | select(.id == "foreman-agents@foreman-agents") | .installPath)' | tr -d '\r')
bash "$p/bin/fa-server.sh" start
```

For a repo clone:

```sh
d="$HOME/foreman-agents"   # the clone folder from step 4
bash "$d/bin/fa-server.sh" start
```

It prints the URL, by default `http://127.0.0.1:4790/`, and keeps running in the background. If it says it did not start, show the user the log lines it prints. A port taken by another program is changed with `port=<N>` in `~/.claude/foreman-agents.conf`.

## 7. foreman (optional)

foreman-agents works on its own: every Claude Code session shows up. Nothing here installs [foreman](https://github.com/ilkemerol/foreman), a separate orchestrator skill. When it is installed, foreman-agents reads the board files it writes and adds their job names and stages to its floors. foreman's own `/foreman on` starts the original foreman-vision, not foreman-agents; start foreman-agents with `/foreman-agents start`.

## 8. Hand over

Tell the user:

- Restart Claude Code. Sessions that were already running send no events until they restart. For the plugin, `/reload-plugins` also loads it in a running session.
- Plugin: `/foreman-agents start`, `stop`, `status` or `url` runs the server. If another skill named `foreman-agents` takes `/foreman-agents`, the plugin answers to `/foreman-agents:foreman-agents`. Repo clone: `bash bin/fa-server.sh start|stop|status|url` from the clone, or `node src/cli.ts serve` in a terminal.
- Open the URL and start (or restart) a Claude Code session; its floor appears with the first hook event.
- Update later. Plugin: `claude plugin update foreman-agents@foreman-agents`, then `/reload-plugins` or a restart. Third-party marketplaces do not update on their own by default; the user can turn that on under `/plugin` > Marketplaces. Repo clone: `git -C <clone> pull --ff-only`. A running server keeps the old code until it is stopped and started again.
- Server settings (port, spool folder, abandon time) go in `~/.claude/foreman-agents.conf`; [docs/reference.md](docs/reference.md#usage) lists them.

## Uninstall

Stop the server first, while its folder is still there.

Plugin:

```sh
p=$(claude plugin list --json | jq -r 'first(.[] | select(.id == "foreman-agents@foreman-agents") | .installPath)' | tr -d '\r')
bash "$p/bin/fa-server.sh" stop
claude plugin uninstall foreman-agents@foreman-agents
claude plugin marketplace remove foreman-agents
rm -f "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/foreman-agents/plugin-root"
```

Repo clone:

```sh
d="$HOME/foreman-agents"   # the clone folder
bash "$d/bin/fa-server.sh" stop
node "$d/src/cli.ts" uninstall
```

The clone may hold the user's own changes; ask before deleting it.

Both methods leave the spool folder and the server log in `~/.claude/foreman-agents/`, `~/.claude/foreman-agents.conf` if the user created it, and the `settings.json.fa-backup-<time>` files. Ask the user before deleting them:

```sh
c="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
rm -rf "$c/foreman-agents"
rm -f "$c/foreman-agents.conf"
```

`~/.claude/foreman/` belongs to foreman; leave it.
