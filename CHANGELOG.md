# Changelog

All notable changes to foreman-agents. Entries before 0.2.0 are dated and come from foreman-vision, the project it is based on.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.4.1 - 2026-12-15

### Added

- `doctor` checks everything team mode needs: its npm packages, each agent CLI (installed, runs on this machine, signed in when the CLI can say so) and the optional graft, Headroom and rtk, each with how to get it. Each run prints which token savers it found.

### Changed

- Claude Code teammates edit files inside the project without asking (`--permission-mode acceptEdits`), like the other agents. Commands that need approval are still denied unless the project allows them.

### Fixed

- A run with missing agents names all of them at once, with how to install each, instead of only the first. Antigravity is also found in `~/.gemini/bin`, and Claude Code on Windows when it was installed with npm.
- Team mode started from the plugin's folder, which has no npm packages, says so and how to get the `foreman-agents` command instead of failing with a module error.
- OpenCode's version check has 20 seconds instead of 5, and a failure stops the run at its start. Before, a slow first start of OpenCode 2 could leave it without the team tools, with no warning.
- A slow or stuck Headroom server no longer holds up the team: `team mcp` answered only after Headroom started, up to 60 seconds later. It now starts in the background, and outputs go out whole until it is ready or when a compression takes more than 10 seconds.
- The code graph tools answer within 20 seconds while a large project is still being indexed, instead of outlasting the harness's tool timeout, and graft's advice to run `graft build`, which writes into the project, no longer reaches teammates.
- A Hermes process that exits between two calls fails the turn at once instead of leaving it waiting for its 15-minute limit, and a turn refused because Hermes no longer has the session says so.

## 0.4.0 - 2026-12-15

### Security

- cross-spawn 7.1.2, which team mode installs through the MCP SDK, fixes command and argument injection on Windows (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f). In a clone, run `npm ci --omit=dev` again after updating.

### Added

- npm package, attached to each release: `npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz` gives a `foreman-agents` command for the dashboard, team mode and the `foreman_team` MCP server, without a clone.
- Releases: each new version is published on the GitHub Releases page with its notes, after the tests pass on Windows, macOS and Linux.
- Hermes Agent as a team member (`--agents …,hermes`), run over the Agent Client Protocol with the Foreman MCP server attached per session, resuming its session each turn and reporting its model and token usage.
- Route tags: Team activity shows, on each member, task and request, the tier, the model (or the default model and its reasoning effort) and why the router chose it, in the dashboard's language. The CLI summary prints the same for members and lists every task with its route.
- Antigravity follows the tiers with `--effort low|medium|high`, and its token usage is read from its result event.
- A shared code graph: with graft installed, Foreman indexes the project once per run, outside the project, and offers `code_find`, `code_callers` and `code_skeleton` to every teammate.
- Headroom compression of large team tool outputs (12,000 characters or more, at least 10% smaller) with `headroom_retrieve` for the originals, from `headroom mcp serve` or `FOREMAN_HEADROOM`.
- A lean first-turn guide for every teammate, and the rtk commands to use when rtk is installed.

### Documentation

- A shorter README: try it, install, run a team and fix common problems. The details moved to `docs/features.md`, `docs/team-mode.md` and `docs/reference.md`.
- `web/dist/THIRD-PARTY-LICENSES.md` carries the license notices of the packages bundled in the UI (React, React DOM, scheduler, lottie-web). The build writes it.

## 0.3.0 - 2026-12-14

### Added

- Model routing for team runs. Each turn gets a tier (`deep` for planning, brainstorms and war rooms; `standard` for building, analysis and review; `light` for message follow-ups) and each harness runs that tier's model: Claude Code `opus`/`sonnet`/`haiku`, Codex its configured model at high/medium/low reasoning effort. Set per-tier models with `--<harness>-models light=…,standard=…,deep=…`, fix one model with `--<harness>-model`, or turn routing off with `--route off`.
- The router keeps a member on its current model while its prompt cache is warm (5 minutes, or the hour Claude Code reports), instead of dropping to a cheaper model that would re-read the whole context uncached. Upgrades are never held back.
- Request result cache: a routed `analysis` or `review` request that repeats an earlier completed one about the same, unchanged files is answered at once from that result (`cachedFrom`), without a teammate turn.
- Token usage per member (input, cached share, output, cost when reported) for Claude Code, Codex and OpenCode, with the team total and cached requests in the CLI summary and the tier, model and usage in Team activity.

### Fixed

- `fa-server.sh stop` (and `/foreman-agents stop`) removes the server's port file. On Windows the stop ends the server with `taskkill /F`, which skipped the server's own cleanup and left a stale `~/.claude/foreman-agents/port` behind. A port file that names another server is kept.

### Documentation

- README: how team members' permissions work in headless turns, and how to let Claude Code teammates run checks such as `npm test` (allow `Bash(npm test:*)` and `PowerShell(npm test:*)` in the project's `.claude/settings.local.json`, trust the folder, and ask for the command on its own).

## 0.2.0 - 2026-12-14

### Changed

- **Separate plugin: foreman-agents.** The plugin, its marketplace and its command are now `foreman-agents` (`foreman-agents@foreman-agents`, `/foreman-agents start|stop|status|url`), with a version number in `plugin.json`. Its data folder is `~/.claude/foreman-agents/`, its config `~/.claude/foreman-agents.conf`, its default port 4790, and its scripts `hook/fa-hook.sh`, `hook/fa-ask.sh` and `bin/fa-server.sh`. It installs next to the original foreman-vision without touching it: `install` and `uninstall` no longer treat foreman-vision's `fv-*.sh` hook entries as their own.
- Browser settings and the fire state are stored under `foreman-agents.*` keys, and the API header is `X-Foreman-Agents`.

### Upgrading from foreman-vision

Install foreman-agents as described in INSTALL.md. Earlier settings are not carried over: copy `~/.claude/foreman-vision.conf` to `~/.claude/foreman-agents.conf` if you had one, and remove the old `foreman-vision` plugin or clone hooks if you no longer want them. Team room memory from earlier team runs stays in `~/.claude/foreman-vision/spool/.rooms/`.

### Added

- Team mode (`node src/cli.ts team run`) for Codex, OpenCode, Claude Code and Google Antigravity, with a shared task board, plan consensus, war rooms, project room memory, the Team activity panel and the Squad board.
- Brazilian Portuguese UI.

## 2026-11-03

### Added

- **Team seating.** Sub-agents of one team sit together. The team is the part of the type before its first `:` (`marketing:seo` and `marketing:social` are team `marketing`), or the whole type when it has none (`Explore`, `Plan`). A team fills a two-row block in one room: two desks at the front, the two right behind them, then it grows sideways. Its first member picks a room with a free 2×2 block when one exists; when the room is full, the rest of the team sits together in the main office. Nobody already seated changes desk, and a member that arrives late joins its seated teammates. `general-purpose`, `claude`, `unknown` and `workflow-subagent` sub-agents have no team and are seated at random as before.
- `node src/cli.ts simulate --scenario team` plays a foreman floor with marketing, caveman, Explore and general-purpose sub-agents.
- Three short isometric GIFs in the README: the monitor flames, the server-room fire and the medics.

### Fixed

- Walks still wander, but no longer turn back within a leg: an agent no longer walks past a door and comes back to it.
- A foreground sub-agent (such as the built-in `web-fetch`) no longer stays on its desk as abandoned: Claude Code sends it no SubagentStop, so its finished Agent call now stops it.

## 2026-10-30

### Added

- **Side-by-side agent pop-up.** Click an agent: its details, a card for its last tool call (status, time, a one-line result, a link that shows the call in the terminal) and its last five calls with ✓/✗ and their time sit on the left; its live terminal sits on the right.
- **A terminal that reads like the CLI.** Each tool call is paired with its result, and long results collapse to their first lines with `… +N lines (open)`. Read, Edit, Write, Grep and Glob show a summary (`140 lines read`, `+2 −1`, `3 results`), and a click opens an Edit, MultiEdit or Write as a red/green diff.
- **Answer the main agent's question from its pop-up.** In a foreman session, when the main agent asks you something (AskUserQuestion), its pop-up lists the options, lets you pick one or several or type your own answer, and sends it. The terminal's own dialog stays open until one of them answers. The pop-up's terminal also lists any unanswered question with its options. Nothing else is ever sent to an agent.
- The new answer hook, `hook/fv-ask.sh`, runs on `PermissionRequest` for `AskUserQuestion`. It talks only to the local server on 127.0.0.1, needs `curl` in the hook's shell, and does nothing when the server is not running.
- `node src/cli.ts doctor` reports `curl` and whether the answer hook is installed or comes with the plugin.
- `node src/cli.ts simulate --scenario ask` plays a demo in which you can answer questions from the pop-up.
- **About pop-up.** The ⓘ button in the header shows the foreman-vision version (with the commit in a clone, `plugin` in a plugin install), the foreman version or "not installed", links to both repositories and the credits.
- Turkish UI strings for all of the above.

### Changed

- The alert sound is a short two-note kalimba chime instead of the beep.
- **Update steps.** Plugin: run `claude plugin update foreman-vision@foreman-vision`, then `/reload-plugins` or restart Claude Code. Clone: pull, then run `node src/cli.ts install` again to add the answer hook. Then restart every Claude Code session that was already running, because a running session does not pick up new hooks.
- `node src/cli.ts install` now writes two hooks and reminds you to restart open sessions. `uninstall` removes both.
- `node src/cli.ts serve` writes its port to `~/.claude/foreman-vision/port` for the answer hook and removes the file on exit.
- The terminal now gets up to 400 lines and 20,000 characters of a tool result (it was 15 lines and 4,000 characters), plus the last line of a result that was cut.
- Scrollbars are thin and follow the theme colors.
- The README images and GIFs show the current UI, including the side-by-side pop-up answering the main agent's question.

### Fixed

- The agent pop-up's top corners are round again. The header no longer paints over them.
- The answer form fits two questions with their descriptions without scrolling. The last Other box no longer sits half under Send.

## 2026-10-29

First public release: the live pixel-art office view of your Claude Code sessions, installed as a Claude Code plugin or from a repo clone.

### Fixed

- `fv-server.sh start` returns when its output is piped.
