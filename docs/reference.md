# Reference

Requirements, commands, settings and internals. To install, see the [README](../README.md).

## Requirements

- **[Claude Code](https://docs.anthropic.com/en/docs/claude-code)** installed and in use for passive session monitoring.
- **Node.js 22.18 or later.** The server runs its TypeScript sources directly, with no compile step.
- **bash and [jq](https://jqlang.github.io/jq/)** in the shell Claude Code runs hooks in. On Windows that is Git Bash (shipped with Git for Windows); install jq there too.
- **curl**, for `/foreman-agents start|stop|status` and for the answer hook that lets the pop-up answer the main agent's question (curl comes with Git Bash and macOS), and **git**, only to install from a clone.
- **macOS or Windows (Git Bash).** Those are the platforms it has been used on. On Linux the automated tests pass, but it has seen no everyday use.
- A modern desktop browser.

## Install details

There are two ways to install foreman-agents, as a plugin or from a clone. Pick one: with both on one machine, both hooks run and every event is spooled twice. The browser UI is prebuilt in `web/dist`, so the dashboard and the hooks need no `npm install`. [Team mode](team-mode.md) runs from a clone and needs `npm ci --omit=dev` there.

Plugin: inside a session, install with `/plugin marketplace add samyraissa/foreman-agents` and `/plugin install foreman-agents@foreman-agents`. Then restart Claude Code, or run `/reload-plugins`. The hooks come with the plugin; there is nothing to merge into `settings.json`. Start the view with `/foreman-agents start`, which prints the URL; `/foreman-agents stop`, `status` and `url` do the rest. Update with `claude plugin update foreman-agents@foreman-agents`, then `/reload-plugins` or a restart. Third-party marketplaces do not update on their own by default; turn that on under `/plugin` > Marketplaces. [CHANGELOG.md](../CHANGELOG.md) lists what each update brings.

Restart any Claude Code session that was already running before `install`: it does not pick up hooks added while it runs.

> [!NOTE]
> `install` writes absolute paths (the hook scripts in this repo, the spool folder, the port file) into `settings.json`. If you move or rename the repo folder, or change `spool-dir`, run `node src/cli.ts install` again. The plugin needs neither: its hooks read `spool-dir` from `foreman-agents.conf` and find the port file themselves.

### Try it without Claude Code running

The simulator plays scripted sessions into a throwaway sandbox, so you can look around without touching your real data:

```bash
node src/cli.ts simulate --scenario pixel --port 4787
# other scenarios: --scenario hybrid | done | fire | ask | team      speed: --speed 2
```

- `pixel`: floors arrive over time; agents work, wait for a permission or an answer, finish and fail.
- `hybrid`: a large foreman floor whose stages keep moving, next to two other sessions; made for the Hybrid and Kanban views.
- `done`: one foreman floor of twelve agents that finish one after another and fill the Done lounge.
- `fire`: five sub-agents pass 30 minutes of work and the server room catches fire; the fire brigade puts it out.
- `ask`: a foreman floor's main agent asks two questions and waits; answer them from its pop-up. On two other floors the questions are answered in the terminal.
- `team`: one foreman floor of marketing, caveman, Explore and general-purpose sub-agents; each team sits together, the general-purpose ones spread out.

### Uninstall

Plugin: stop the view with `/foreman-agents stop`, then

```bash
claude plugin uninstall foreman-agents@foreman-agents
claude plugin marketplace remove foreman-agents
rm -f ~/.claude/foreman-agents/plugin-root
```

Clone:

```bash
node src/cli.ts uninstall
```

This removes only foreman-agents's own hook entries from `settings.json`, after taking a backup. Other hooks are left alone. Nothing else is deleted: the `settings.json.fa-backup-<time>` files, `~/.claude/foreman-agents/` (with the spool folder, or your own `spool-dir` if you set one) and `~/.claude/foreman-agents.conf` (if you created it) stay for you to delete, along with the repo folder.

## Usage

| Command | What it does |
|---|---|
| `node src/cli.ts serve [--port N]` | Serves the UI and the live event stream on `127.0.0.1` (default port 4790). |
| `node src/cli.ts team run --goal "…"` | Runs harnesses in one project with an MCP task board, mailbox, and live floor. |
| `node src/cli.ts team history --project PATH` | Searches the project's persistent shared memory as JSON. |
| `node src/cli.ts simulate [--scenario pixel\|hybrid\|done\|fire\|ask\|team] [--speed X] [--port N]` | Runs a scripted demo in a temporary sandbox. |
| `node src/cli.ts simulate [x.jsonl ...] [--copies N] [--speed X] [--port N]` | Replays recorded hook sessions in a temporary sandbox, one floor per file and copy; with no file it replays `test/fixtures/*.jsonl`. |
| `node src/cli.ts install` | Merges the hooks into Claude Code's `settings.json`. Idempotent; writes a `settings.json.fa-backup-<time>` first and stops without writing if the file is not valid JSON. |
| `node src/cli.ts uninstall` | Removes only foreman-agents's hook entries. |
| `node src/cli.ts doctor` | Reports jq, curl, the plugin, how many hook events are registered in `settings.json`, whether the answer hook is installed (or comes with the plugin), and the spool folder; warns when the plugin and those entries are both active. Then checks what team mode needs: its packages, each agent CLI (installed, runs here, signed in when the CLI can say so) and the optional graft, Headroom and rtk. |
| `/foreman-agents start\|stop\|status\|url` | Plugin only: starts or stops the server in the background, or prints its state or URL. |
| `bash bin/fa-server.sh start\|stop\|status\|url` | The same from a shell; the plugin also puts `fa-server.sh` on the Bash tool's `PATH`. |

`npm run fv -- <command>` works too.

**In the browser,** the ⚙ button opens the settings drawer: view (Pixel office, Hybrid, Kanban), office style (Flat, Isometric), context window (200k or 1M), language, sound and notifications. Settings are saved in your browser's `localStorage`. The ⓘ button next to it opens the About pop-up: the foreman-agents and foreman versions, links and credits. Pick a floor in the sidebar, hover an agent for its last tools, click it for the details pop-up. In the isometric office, `−` / `+` / Reset next to the floor title change the zoom.

**Server settings** live in `~/.claude/foreman-agents.conf` (one `key=value` per line). Command-line flags win over the file, the file wins over the defaults:

```ini
port=4790
# silence after which an agent counts as abandoned
abandon-minutes=10
spool-dir=/path/to/spool
```

Comments go on their own `#` line; text after a value is read as part of the value.

`CLAUDE_CONFIG_DIR` is honoured if you keep Claude Code's config somewhere other than `~/.claude`.

## How it works

```
Claude Code ──hook──► fa-hook.sh ──append──► spool/<session>.jsonl ──► local server ──SSE──► browser
                      (bash + jq)            ~/.claude/foreman-agents     (Node, 127.0.0.1)    (Vite + React,
                                                                              ▲                  Canvas 2D)
                                         transcripts, sub-agent meta files, foreman board (read only)
```

1. **Hook.** The plugin, or `install` for a clone, registers `hook/fa-hook.sh` for Claude Code's `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `Notification`, `Stop`, `SubagentStart`, `SubagentStop` and `PermissionRequest` events. The hook trims each payload to the few fields the server reads, appends one short JSON line to `~/.claude/foreman-agents/spool/<session-id>.jsonl`, never prints anything and always exits 0. It does no networking, so no event is lost while the server is down. Both also register `hook/fa-ask.sh` for `PermissionRequest` on `AskUserQuestion` (timeout 3600 s): it hands the question to the server on 127.0.0.1 with `curl --noproxy '*'` and prints the pop-up's answer as the hook's decision, only as an allow decision rebuilt with jq; with no server or no answer it prints nothing, so the terminal decides. `serve` writes its port to `~/.claude/foreman-agents/port` for this hook and removes the file on exit; `fa-server.sh stop` (and `/foreman-agents stop`) also removes it, since on Windows it ends the server with `taskkill /F`, which skips that cleanup.
2. **Server.** A small `node:http` server tails the spool files, links sub-agents to the calls that spawned them by their ids (no timing guesses), reads token and context use from Claude Code's transcripts, and folds everything through a pure reducer into an in-memory snapshot. There is no database and no history: restart it and it rebuilds the state from the spool.
3. **Browser.** The UI gets a full snapshot over Server-Sent Events, then throttled updates. All three views draw from the same store; the office is plain Canvas 2D with the text (names, balloons, signs) laid over it as DOM.

Finished hook sessions are swept a minute after their last event. The server detects disappeared Claude Code processes and ends their sessions. Team runs remain on the board for up to 24 hours after their last event.

## foreman, the orchestrator skill

foreman-vision, the project foreman-agents comes from, started as the window into **foreman**, a separate Claude Code skill by İlkem Erol that puts the main session into orchestrator mode: it only plans, splits the work, delegates each piece to a sub-agent, relays between them and verifies their results, while it keeps an agent board of every piece and its stage.

```
/foreman on               orchestrator mode on for this session
/foreman off              mode off
/foreman status           show the mode and the agent board
/foreman <task>           run one task in orchestrator mode
/foreman <skill> <args>   run a skill in orchestrator mode
```

**foreman-agents does not need foreman.** Every Claude Code session shows up, with or without it. foreman-agents only reads the board files foreman writes, when they exist; when foreman is on in a session, its floor gets more:

- the main agent becomes the **Foreman** at its own desk, and the floor card gets a `foreman` badge;
- board rows add **job names, notes and stages** that hooks alone cannot know: `queued` pieces wait by the entrance as faded placeholders, `verifying` shows while the foreman checks a result, and `done` / `failed` come from the board;
- foreman's waiting reasons (`needs-decision`, `blocked`, `needs-info`, `needs-agent`) become balloons, and the first two notify you;

foreman itself works with the original foreman-vision: `/foreman on` and `/foreman off` start, stop or hide foreman-vision, not foreman-agents. Start foreman-agents with `/foreman-agents start`. foreman has its own installation steps: [ilkemerol/foreman](https://github.com/ilkemerol/foreman)

## Privacy

- The server listens on `127.0.0.1` only and rejects requests whose `Host` is not `127.0.0.1` or `localhost` (DNS-rebinding guard).
- The dashboard serves every asset locally. Team mode uses each harness's configured model provider, which may receive the goal and project context according to that harness's settings.
- Hook payloads contain prompts and file paths, so the hook keeps only short, trimmed fields and writes them under your Claude config folder.
- The transcript endpoint behind the read-only terminal, the floor hide/show endpoints, the answer endpoints and the About endpoint require a custom header that other web pages cannot send without a CORS preflight, and the server sends no CORS headers. File paths are never taken from the browser.
- The live terminal is read-only. The Claude Code answer form passes a decision to the original answer hook. Team mode sends goals and follow-up messages through the harness CLIs.
- Team goals, messages, tasks, and response excerpts are stored in the configured spool on disk and shown in the local dashboard. Treat this content like project logs. While the dashboard runs, it sweeps team journals after 24 hours without a change. Original hook sessions keep their existing one-minute end grace.
- Shared room memory is stored locally in the spool's `.rooms/` directory. Future harness sessions in the same project can read it. Use team broadcasts and saved notes for information intended to be shared.

## Limitations

- Standalone session monitoring uses the Claude Code hook integration. Team mode starts its own harness sessions and records the activity it coordinates.
- It cannot bring a terminal window to the front; notifications take you to the agent in the browser.

## Development

```bash
npm install
npm test            # node:test, including the web/dist check below
npm run typecheck
npm run dev         # Vite dev server for the UI; /events and /api go to the server's port
npm run build       # builds the UI into web/dist
```

`web/dist` is committed, so the plugin and a fresh clone work without npm. **Run `npm run build` before every push.** The build writes a hash of the web sources to `web/dist/sources.sha256`, and `npm test` fails while `web/dist` is older than its sources.

The empty `"overrides": {}` in `package.json` is on purpose: Claude Code skips its automatic `npm install` for a plugin that defines `overrides`, and the dashboard and hooks the plugin runs need no npm packages. Without it, every plugin install or update downloads the dev dependencies. Only team mode needs the runtime packages, and it runs from the npm package or from a clone after `npm ci --omit=dev`; `src/cli.ts` loads it lazily, so the plugin works without them.

### Branches

```
develop  ──PR──►  staging  ──PR──►  main
daily work        intensive QA      released versions
```

| Branch | What runs there | To move on |
|---|---|---|
| `develop` | **CI**: types, tests on Windows, macOS and Linux, the npm package, high-severity advisories, `web/dist` | a pull request to `staging` |
| `staging` | **QA**: CI again (without macOS), the tests 5 times on Windows, macOS (Apple silicon and Intel) and Linux with Node 24 and 26, every simulator scenario in Chrome, a real plugin install, every dependency advisory and signature. **CodeQL** looks for security flaws | a pull request to `main`, once **QA passed** is green |
| `main` | **Release**: CI once more (without macOS), then the tag, the GitHub release and the npm package | |

Contributions and fixes, urgent ones included, start on `develop`. The **Branch flow** check fails a pull request that skips a step. Merge with "Create a merge commit": a squash would leave the branches with different histories.

GitHub enforces this once the three files in [`.github/rulesets`](../.github/rulesets) are imported, under Settings > Rules > Rulesets > New ruleset > Import a ruleset. They block force pushes and deletion on all three branches, and direct pushes to `staging` and `main`.

GitHub sometimes has no free macOS runner and cancels the job after 15 minutes. The **Retry** workflow runs a CI or QA job again when it never got a runner, up to 5 times; a job that started and failed is never repeated. It works from the version on `main`.

### Releasing

1. On `develop`, run `npm version <new version> --no-git-tag-version`, set the same version in `.claude-plugin/plugin.json`, and add a `## <new version> - <date>` section to `CHANGELOG.md`. `npm test` fails when these disagree.
2. Run `npm run build`, since `web/dist` is stamped with the lockfile too, then commit and push.
3. Merge `develop` into `staging`, wait for **QA passed**, then merge `staging` into `main`. The Release workflow runs the CI checks, then creates the tag and the GitHub release from that changelog section, with the npm package attached as `foreman-agents.tgz`. A push to `main` that keeps the version publishes nothing.

`npm run pack:npm` builds that package in `target/`: Node does not run TypeScript from `node_modules`, so it holds compiled JavaScript. `package.json` stays `private` so that the sources are never published by mistake.

To publish to the npm registry too, do this once:

1. Sign in with `npm login`, then run `npm run pack:npm` and `npm publish ./target/npm --access public`.
2. On npmjs.com, in the package's settings, add a trusted publisher: GitHub Actions, repository `samyraissa/foreman-agents`, workflow `release.yml`.
3. On GitHub, under Settings > Secrets and variables > Actions > Variables, add `NPM_PUBLISH` with the value `true`.

Each later release then goes to npm as well.
