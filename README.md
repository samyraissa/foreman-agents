<h1 align="center">foreman-agents</h1>

<h3 align="center">A live pixel-art office for Codex, OpenCode, Claude Code, and Google Antigravity</h3>

<div align="center">

![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white&style=flat)
![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20(Git%20Bash)-555?style=flat)
![Local only](https://img.shields.io/badge/runs-127.0.0.1%20only-0183ff?style=flat)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat)](LICENSE)

</div>

<div align="center">
<a href="#run-a-team">Run a team</a> • <a href="#quick-start">Install</a> • <a href="#what-you-see">What you see</a> • <a href="#how-it-works">How it works</a> • <a href="#privacy">Privacy</a> • <a href="#credits">Credits</a>
</div>

<br/>

foreman-agents shows local coding sessions in a pixel-art office. In team mode, Codex, OpenCode, Claude Code, and Google Antigravity can share a goal, exchange messages, and claim work in the same project. Each team run has its own floor, with members, tasks, and recent messages visible in the browser.

The dashboard runs on `127.0.0.1`. The original Claude Code integration continues to show standalone sessions and their sub-agents through hooks and transcripts.

foreman-agents began as a fork of [foreman-vision](https://github.com/ilkemerol/foreman-vision-pub) and adds team mode and a Brazilian Portuguese UI. It is a separate plugin with its own name, `/foreman-agents` command, data folder (`~/.claude/foreman-agents`), config file and default port (4790), so it installs from here and can sit next to the original without either touching the other. See [Quick start](#quick-start).

<p align="center">
  <img src="docs/media/demo-iso.gif" alt="foreman-agents isometric office: agents work at desks, three wait in the waiting room with balloons, one walks to the Done lounge" width="960">
</p>

<p align="center"><sub>The isometric office, driven by the built-in simulator.</sub></p>

## What you see

- **One floor per session.** Every Claude Code session on the machine gets its own floor, listed in the left sidebar (highest floor number on top) with running / waiting / done counters. Floor numbers (`F1`, `F2`, …) follow session age with no gaps: when a floor goes, the ones above it move down one; a floor's office colour stays with the session.
- **Sub-agents as pixel characters.** Each sub-agent walks to a desk in one of three work rooms (main office, server room, library) and keeps it until it is done. Its job and current tool show under its name (`▸ Bash npm test`). Sub-agents of the same type (for example `marketing:*`) sit together, while general-purpose ones spread out at random.
- **Five rooms and a corridor.** Main office, server room, library, waiting room and the Done lounge, each with its own door, sign and theme.
- **Waiting is impossible to miss.** Permission requests, questions and foreman decisions put the agent in the waiting room with a balloon: a bell or siren when you have to act, a question mark when the foreman will handle it.
- **Three views of the same data.** Pixel office, Hybrid (the main agent in the middle, stage cards orbiting around it) and Kanban (Queued · Running · Waiting on you · Verifying · Done/Failed, one lane per session).
- **Two office styles.** Flat top-down or true isometric pixel art. Switching styles never makes anyone walk again.
- **Isometric zoom.** `−` / `+` / Reset next to the floor title work like your browser's Ctrl− / Ctrl+ on the isometric office alone: each step (1× to 3×) lays the office out anew at that pixel size, so it fills its area with fewer, bigger tiles on `+` and more, smaller ones on `−` (agents may change desks). Past the smallest office the steps magnify it and it scrolls. Your last zoom is remembered across reloads. With no zoom stored the isometric office fills its area (on a 1920×1080 screen 1.25×); Reset returns there. Flat ignores the zoom.
- **The Done lounge.** Finished agents stay for at most ten minutes, then burn to ash and leave the smart board (the CLI board keeps the real counts). Agents sitting opposite each other at a café table chat in little clouds; at night the smart board glows, throwing a V of light on the floor and flickering now and then.
- **The foreman corner.** A context gauge next to the foreman's desk fills green, amber, then red as the main session's context window fills up; the foreman walks over to update it.
- **Office life.** Windows follow your local time (clouds, birds, stars at night), the office dims in the evening and desk lamps come on, along with the foreman's desk lamp, a floor lamp by the waiting-room sofas and the library reading lamp. Smooth the cat wanders between rooms and naps on busy desks (click her for hearts), and every few minutes walks to her food and water bowls in the main office for a bite and a drink; a cleaning robot does its round every ten minutes.
- **Couriers.** When the main agent calls a Microsoft 365 or Google connector tool (MCP), a courier with a matching cap brings an envelope to the foreman's desk.
- **Coins and flames.** Busy sub-agents stack gold coins by their tokens (the context the CLI shows for them) and collect them on payday; an agent running for more than ten minutes gets a flame on its monitor.
- **Server-room fire.** When five sub-agents on a floor have each worked for 30 minutes or more, the server room catches fire and the fire brigade comes to put it out.
- **Agent details with a live terminal.** Click any agent for a pop-up with its details, its last tool call (status, time, a one-line result) and its last five calls on the left, and its terminal on the right. The terminal collapses tool results like the CLI: a click opens one, and an Edit or Write opens as a red/green diff. In a foreman session, when the main agent asks you something (AskUserQuestion), you can answer it from the main agent's pop-up: the terminal's own dialog stays open until one of them answers. Nothing else is ever sent to an agent.
- **Notifications.** Tab title count, favicon dot, desktop notifications and an optional sound. Clicking a notification jumps to the agent's floor and opens it.
- **Team floors.** Each `team run` gets its own floor. The docked Squad board shows the plan, consensus, a live Kanban with owners and detected task interferences; speech bubbles show messages, requests and war rooms, and the Team activity panel has the full text. See [Run a team](#run-a-team).
- **English, Turkish, and Brazilian Portuguese UI.** Pick the language in settings.
- **Respects `prefers-reduced-motion`.** Decorative motion stops; status markers stay.

<table>
  <tr>
    <td><img src="docs/media/office-flat.png" alt="Flat office style"></td>
    <td><img src="docs/media/office-iso.png" alt="Isometric office style"></td>
  </tr>
  <tr>
    <td align="center"><sub>Flat style</sub></td>
    <td align="center"><sub>Isometric style</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/hybrid.png" alt="Hybrid view: stage cards around the main agent"></td>
    <td><img src="docs/media/kanban.png" alt="Kanban view: one lane per session"></td>
  </tr>
  <tr>
    <td align="center"><sub>Hybrid view</sub></td>
    <td align="center"><sub>Kanban view</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/demo-flat.gif" alt="Flat office: a new sub-agent walks in from the entrance while a courier delivers mail to the foreman" width="960">
  <br/><sub>The flat office with the floor sidebar.</sub>
</p>

<table>
  <tr>
    <td><img src="docs/media/desk-flames.gif" alt="Sub-agents working for more than ten minutes, each with a flame on its monitor"></td>
    <td><img src="docs/media/server-fire.gif" alt="The server room catches fire and the fire brigade walks in and puts it out"></td>
    <td><img src="docs/media/medics.gif" alt="A failed sub-agent faints at its desk in a cloud of smoke and the medics carry it out on a stretcher"></td>
  </tr>
  <tr>
    <td align="center"><sub>Past ten minutes, a flame on the monitor</sub></td>
    <td align="center"><sub>Five agents past 30 minutes: the server room burns</sub></td>
    <td align="center"><sub>A failed agent leaves with the medics</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/detail.png" alt="The main agent's pop-up: details, the last tool call card and the last five calls on the left; the live terminal with the open question and the answer form with its options on the right" width="720">
  <br/><sub>The main agent's pop-up, answering its question (<code>--scenario ask</code>)</sub>
</p>

## Run a team

Team mode runs from a clone. Install Node.js 22.18 or later, then clone the repo, install its two runtime packages (`@modelcontextprotocol/sdk` and `zod`) and start the dashboard.

```sh
git clone https://github.com/samyraissa/foreman-agents.git
cd foreman-agents
npm ci --omit=dev
node src/cli.ts serve
```

If the plugin is installed, `/foreman-agents start` serves the same dashboard instead of `serve`; both use the default port and spool, so the team's floor shows up there.

In a second terminal, start a team against the project where it should work.

```sh
node src/cli.ts team run --project /path/to/project --goal "Add input validation and have another teammate review it"
```

Codex and OpenCode run by default. Select additional members with `--agents codex,opencode,claude,antigravity`. Install the selected CLIs on PATH and ensure each can run a prompt with its configured provider. Foreman picks a model for each turn (see [Model routing and caches](#model-routing-and-caches)); `--codex-model`, `--opencode-model` (in `provider/model` form), `--claude-model`, and `--antigravity-model` fix one model for this run instead. Without `--project`, the CLI uses the current directory.

Open the dashboard link printed by the command. The **Team activity** panel shows the shared goal, current member states, the task board, and the latest 30 messages. If you set a custom `--spool-dir` or dashboard `--port`, pass the same values to both commands.

- Each member starts in the project directory. The run supplies a temporary `foreman_team` MCP connection to each CLI. Members use `status` to read the board and inbox, `send` for direct or team messages, and `ack` to mark messages handled during a turn.
- Members run headless, so nobody can approve a prompt during a turn. Codex runs with `-a never -s workspace-write`: it edits files and runs commands inside the project without asking. Claude Code runs with `--permission-mode default` and only the `foreman_team` tools pre-allowed, so any command that would ask for approval, such as `npm test`, is denied and the Claude teammate can only review by reading. To let it run your checks:
  - Allow the commands in the project's `.claude/settings.local.json`, which stays on your machine. Avoid the shared `.claude/settings.json`: an allow rule there lets every collaborator's Claude Code run the repository's own test code without asking. On Windows, Claude Code may use its PowerShell tool, so allow both forms: `{ "permissions": { "allow": ["Bash(npm test:*)", "PowerShell(npm test:*)"] } }`.
  - Trust the folder: open Claude Code in it once and accept the trust dialog. Until then Claude Code ignores the project's allow rules. A folder inside one you already trust counts as trusted.
  - Ask for the command on its own in the goal ("run exactly `npm test`, with nothing chained before or after it"). A rule allows only the command it names, so `npm test; echo $?` still asks for approval and is denied.
- The coordinator publishes the smallest coherent approach, success criteria, and optional `risks` with `plan_publish` before tasks or write delegations begin. Use a direct plan for straightforward changes, link up to three completed `brainstorm` requests when comparing significant alternatives (automatic routing distributes brainstorms across distinct teammates), and pass `revision_reason` or a resolved `war_room_id` if the plan needs to be revised. Teammates record alignment or raise concerns via `plan_consensus` (a `concern` automatically wakes the coordinator to reconcile boundaries). The coordinator defaults to the first selected member for a managed run without `--lead`.
- Give each task one cohesive outcome, a concrete `acceptance` check, its edit paths, and `after` dependencies when needed. In squad mode, tasks touching overlapping files must be merged or sequenced via `after`; cancel obsolete tasks with `task_cancel`. Owners post live progress via `task_update`, and `status` exposes the live `kanban` board, `peer_activity`, detected task `interferences`, and `consensus` state so every agent sees what teammates are doing and where tasks interact. Finish tasks and successful write delegations with `verification` evidence. For performance work, measure the baseline and the result, and request independent `review` for risky changes. The coordinator stages and commits verified, scoped changes when the user authorizes commits.
- Escalate real blockers, architectural conflicts, incidents/regressions, or high-impact decisions with `war_room_open`. While a war room is active, new task claims and write delegations pause, live teammates wake to post concise diagnoses or proposals via `war_room_note`, and the coordinator closes it with `war_room_resolve` (optionally updating the squad plan in the same call). Resolved war rooms are archived in project room memory (`--kind war_room`).
- In the pixel office, the docked **Squad board** shows the brainstormed plan, team consensus status, live 3-column Kanban with owners, progress updates, and detected task interferences, plus a live team radar alongside speech bubbles for messages, requests, replies, consensus updates, and war rooms. Open Team activity for full text, code, or logs.
- Members use `task_create` and `task_claim` to coordinate edits, then `task_finish` or `task_release` to update ownership. The board rejects overlapping paths claimed by different members in the same run. The harnesses share one checkout, so file ownership depends on members following the board.
- A new message can wake an available recipient immediately in its existing harness session. Members can also read new messages during an active turn. Runs default to four turns per member, adjustable with `--max-turns` (1–12). The CLI exits with an error if a member fails, work remains open, or messages remain undelivered.

### Model routing and caches

Each turn gets a tier from what the member is about to do, and each harness runs that tier's model.

| Tier | Turns | Claude Code | Codex |
| --- | --- | --- | --- |
| `deep` | the coordinator planning, reconciling plan concerns or resolving a war room; answering a `brainstorm` request | `opus` | `model_reasoning_effort="high"` |
| `standard` | a member's first turn; answering `analysis`, `review` or `delegate` requests; a war room note; continuing a claimed task; the coordinator integrating results | `sonnet` | `medium` |
| `light` | reading and answering new messages, with nothing else to do | `haiku` | `low` |

- Codex keeps the model from its own configuration and only changes its reasoning effort. OpenCode and Antigravity keep their configured model unless you give them per-tier models.
- `--claude-models light=MODEL,standard=MODEL,deep=MODEL` (any subset, also `--codex-models`, `--opencode-models`, `--antigravity-models`) replaces the model for those tiers. A tier you leave out keeps its default.
- `--claude-model MODEL` (and the other `--<harness>-model` flags) fixes one model for every turn of that harness. `--route off` turns tiers off: each harness runs its configured model, or the one fixed with `--<harness>-model`.
- Members resume their own harness session on every turn, so the provider's prompt cache holds the shared context. Changing model starts that cache over, so the router does not drop to a cheaper model while the cache is warm: Claude Code reports how long it keeps the cache (5 minutes or 1 hour), and the router keeps the stronger model until that time has passed. A cached read costs about a tenth of the normal input price, so staying is cheaper than re-reading the whole context uncached on a smaller model. A turn that needs a higher tier always gets it.
- A routed `analysis` or `review` request (no `to`) that repeats an earlier completed one, with the same brief (ignoring case and spacing), the same files and the same file contents, is answered at once from that earlier result. Its `cachedFrom` field names the original request, and no teammate turn is spent. A result is reused only if its files did not change while the teammate worked on it. Requests about folders, `brainstorm` and `delegate` requests, and requests sent to a named teammate always reach a teammate.
- At the end of a run the CLI prints each member's tier, model and token usage (input, the share read from cache, output, and cost when the harness reports it), the team total, and how many request results came from the cache. Team activity shows the same per member, and marks cached requests. Claude Code and Codex report usage; OpenCode's is read from its `step_finish` events.

### Autonomous collaboration

Use `--lead claude`, `--lead codex`, `--lead opencode`, or `--lead antigravity` to start one session and keep the other selected tools available on demand. Without a lead, all selected members start as usual. Each member can do the following with the Foreman MCP tools.

- `request_create` sends an `analysis`, `brainstorm`, `review`, or `delegate` request with a brief. Set `to` to pick a teammate, or let Foreman choose an available teammate based on the request type. A routed analysis or review that repeats an earlier one on unchanged files comes back completed at once. Send brainstorm requests to different teammates for independent perspectives and synthesize their replies.
- `request_wait` waits up to 20 seconds for a reply. Keep working or use `request_status` if the request is still pending. A result also wakes an available requester in a managed team. Teammates can open further requests, with cyclic dependencies and exhausted turns rejected.
- `request_finish` returns a result to the requester using the request ID. Analysis, brainstorming, and review can list project-relative files as references. Delegations use those paths as edit reservations. Release a conflicting task reservation before delegating its files. Each native session runs with its own harness permissions.

The dashboard shows requests, assignees, status, and results under **Peer requests**. The browser rebuilds a run from its on-disk events when it reconnects, including after the dashboard restarts.

### Use an interactive session as the lead

Register the stdio server with the harness you work in. For Claude Code, run this from the target project and use the absolute path to this checkout's CLI.

```sh
claude mcp add --transport stdio --scope local foreman_team -- node /absolute/path/to/foreman-agents/src/cli.ts team mcp --lead claude --agents claude,codex,opencode
```

Use the same `team mcp` command in a local stdio MCP configuration for Codex or OpenCode, with `--lead` set to that harness. Add `--project` if the MCP host starts its subprocess outside the project. Model selection flags work for the managed teammates.

Ask the interactive session to use `foreman_team` when it needs a second opinion or someone to take on work. Its peers start automatically and can call each other. The interactive lead can use `request_wait` or `request_status` to collect results during its conversation. Closing the lead session closes its team and cancels in-flight work.

### Project room history

Each project has a local SQLite memory keyed by its resolved directory. New team sessions in the same project and spool share it. The archive starts with new runs and keeps their goals and outcomes, completed tasks, team broadcasts, and notes saved by any teammate. It lives in `.rooms/` under the configured spool and survives the dashboard's 24-hour journal cleanup.

- `memory_search` returns short excerpts ranked by keyword match or ordered by recency. Searches are accent-insensitive and can filter by `kind`, exact project-relative `file`, or neighbors of a `related_to` memory ID. Neighbors share a run, a file, or an explicit link. Use `next_offset` as `offset` to continue. Each JSON page defaults to a budget of 1,800 UTF-8 bytes. Set `budget_bytes` from 1,600 to 6,000.
- `memory_get` takes an `id` from a search result and returns the full entry, its author, source run, and file paths.
- `memory_save` takes a `kind` (`decision`, `finding`, or `handoff`), `title`, and concise `summary`. Add `files` to link the note to paths, or up to six existing IDs in `related_to`. Equivalent notes with the same content and paths reuse an ID.

Use the terminal to browse history without starting any agents.

```sh
node src/cli.ts team history --project /path/to/project --kind run
node src/cli.ts team history --project /path/to/project --file src/parser.ts --query validation
node src/cli.ts team history --project /path/to/project --id MEMORY_ID
```

Memory lookups run locally and on demand. New prompts carry only instructions for retrieving memory. Private messages and direct requests keep their existing delivery and journal behavior.

### Google Antigravity

Install the Antigravity CLI (`agy`) on PATH and sign in once by opening `agy` interactively. Managed Antigravity turns use the official headless stream and resume by conversation ID. Foreman supplies its MCP connection and scoped permission through temporary, per-turn configuration. [Antigravity CLI headless mode](https://antigravity.google/docs/cli/headless/)

```sh
node src/cli.ts team run --project /path/to/project --lead antigravity --agents antigravity,codex,opencode --goal "Plan the change and request an independent review"
```

To lead a team from your own Antigravity session, add the following entry to the project's `.agents/mcp_config.json`. Merge it into the existing `mcpServers` object if present. Use absolute paths to the Foreman checkout and target project. [Antigravity MCP configuration](https://antigravity.google/docs/cli/mcp/)

```json
{
  "mcpServers": {
    "foreman_team": {
      "command": "node",
      "args": [
        "/absolute/path/to/foreman-agents/src/cli.ts",
        "team", "mcp", "--lead", "antigravity",
        "--agents", "antigravity,codex,opencode",
        "--project", "/absolute/path/to/project"
      ]
    }
  }
}
```

## Claude Code hook requirements

- **[Claude Code](https://docs.anthropic.com/en/docs/claude-code)** installed and in use for passive session monitoring.
- **Node.js 22.18 or later.** The server runs its TypeScript sources directly, with no compile step.
- **bash and [jq](https://jqlang.github.io/jq/)** in the shell Claude Code runs hooks in. On Windows that is Git Bash (shipped with Git for Windows); install jq there too.
- **curl**, for `/foreman-agents start|stop|status` and for the answer hook that lets the pop-up answer the main agent's question (curl comes with Git Bash and macOS), and **git**, only to install from a clone.
- **macOS or Windows (Git Bash).** Those are the platforms it has been used on. Linux is untested.
- A modern desktop browser.

## Quick start

Ask your agent:

```text
Install foreman-agents by following https://raw.githubusercontent.com/samyraissa/foreman-agents/main/INSTALL.md
```

[INSTALL.md](INSTALL.md) checks the tools, finds an earlier install, installs foreman-agents the way you choose and runs the checks.

There are two ways to install it by hand. Pick one: with both on one machine, both hooks run and every event is spooled twice. The browser UI is prebuilt in `web/dist`, so the dashboard and the hooks need no `npm install`. [Team mode](#run-a-team) runs from a clone and needs `npm ci --omit=dev` there.

**As a plugin (recommended).** This repo is its own plugin marketplace:

```bash
claude plugin marketplace add samyraissa/foreman-agents
claude plugin install foreman-agents@foreman-agents
```

Inside a session the same is `/plugin marketplace add samyraissa/foreman-agents` and `/plugin install foreman-agents@foreman-agents`. Then restart Claude Code, or run `/reload-plugins`. The hooks come with the plugin; there is nothing to merge into `settings.json`. Start the view with `/foreman-agents start`, which prints the URL; `/foreman-agents stop`, `status` and `url` do the rest. Update with `claude plugin update foreman-agents@foreman-agents`, then `/reload-plugins` or a restart. Third-party marketplaces do not update on their own by default; turn that on under `/plugin` > Marketplaces. [CHANGELOG.md](CHANGELOG.md) lists what each update brings.

**From a clone.** Clone it anywhere except under `~/.claude/skills/`, where Claude Code would also load it as a plugin:

```bash
git clone https://github.com/samyraissa/foreman-agents.git
cd foreman-agents
npm ci --omit=dev             # only for team mode: @modelcontextprotocol/sdk and zod
node src/cli.ts install       # adds the hooks to ~/.claude/settings.json (backup first)
node src/cli.ts doctor        # checks jq, curl, the plugin, the hook entries, the answer hook and the spool folder
node src/cli.ts serve         # http://127.0.0.1:4790/
```

Open <http://127.0.0.1:4790/> and start (or restart) a Claude Code session. Its floor appears as soon as the first hook event arrives.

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

Every image on this page was recorded from the simulator.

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
| `node src/cli.ts doctor` | Reports jq, curl, the plugin, how many hook events are registered in `settings.json`, whether the answer hook is installed (or comes with the plugin), and the spool folder; warns when the plugin and those entries are both active. |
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

The empty `"overrides": {}` in `package.json` is on purpose: Claude Code skips its automatic `npm install` for a plugin that defines `overrides`, and the dashboard and hooks the plugin runs need no npm packages. Without it, every plugin install or update downloads the dev dependencies. Only team mode needs the runtime packages, and it runs from a clone after `npm ci --omit=dev`; `src/cli.ts` loads it lazily, so the plugin works without them.

## Credits

foreman-agents stands on the shoulders of other projects.

- **[Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)** by Pablo De Lucca, MIT License. The characters, furniture, floor and wall sprites in `web/public/pixel-agents/` come from Pixel Agents (pinned at commit `d1e007a`); its license is kept next to them. Pixel Agents credits its characters to [JIK-A-4's Metro City character pack](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack) (CC0). Pixel Agents was also an inspiration for reading Claude Code transcripts and drawing with plain Canvas 2D.
- **[LottieFiles](https://lottiefiles.com)** animations under the Lottie Simple License: confetti, bell, question mark, alert lamp, success check, and "Coffee cup being filled" by Carolina Salazar (`web/public/lottie/`). What each one is used for and the known authors are listed in [`web/public/lottie/README.md`](web/public/lottie/README.md).
- **[lottie-web](https://github.com/airbnb/lottie-web)** (MIT) plays them.
- **[claude-office](https://github.com/paulrobello/claude-office)** by Paul Robello and **[Claude-Code-Agent-Monitor](https://github.com/hoangsonww/Claude-Code-Agent-Monitor)** (both MIT) inspired the hook-based design, the safe settings merge, the simulator and the "silence never means done" rule.
- The isometric furniture and walls, the cat, the robot, the couriers and the rest of the office life are drawn procedurally in code.

Product names and logos shown by the couriers (Microsoft 365, Teams, Outlook, Google, Gmail, …) are trademarks of their owners. foreman-agents is not affiliated with or endorsed by them, or by Anthropic.

## Contributing

Bug reports and ideas are welcome in the [issue tracker](https://github.com/samyraissa/foreman-agents/issues).

foreman-agents is based on foreman-vision, created by İlkem Erol ([ilkemerol/foreman-vision-pub](https://github.com/ilkemerol/foreman-vision-pub)) under the MIT License. foreman-agents adds team mode and the Brazilian Portuguese UI, and is maintained separately.

## License

foreman-agents's own code is released under the [MIT License](LICENSE).

**Third-party assets** keep their own licenses and are not covered by the MIT license above:

- `web/public/pixel-agents/`: from [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents), MIT License, © 2026 Pablo De Lucca ([license](web/public/pixel-agents/LICENSE)). The characters derive from JIK-A-4's Metro City pack (CC0).
- `web/public/lottie/`: LottieFiles animations under the [Lottie Simple License](web/public/lottie/LICENSE.md).
