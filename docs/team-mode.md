# Team mode

Team mode runs from the npm package or from a clone. With the package, `npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz` gives you the `foreman-agents` command: use it wherever this page says `node src/cli.ts`. For a clone, install Node.js 22.18 or later, then clone the repo, install its two runtime packages (`@modelcontextprotocol/sdk` and `zod`) and start the dashboard.

```sh
git clone https://github.com/samyraissa/foreman-agents.git
cd foreman-agents
npm ci --omit=dev
node src/cli.ts serve
```

## What team mode needs

`node src/cli.ts doctor` checks everything on this list: what is installed, whether it runs on this machine, and what to do when it does not. A run also stops at its start, before any agent works, if a selected agent is missing, and names all the missing ones with how to install them.

| Dependency | Needed for | How to get it |
| --- | --- | --- |
| Node.js 22.18 or later | everything | [nodejs.org](https://nodejs.org/) |
| `@modelcontextprotocol/sdk`, `zod` | the team tools | included in the npm package; `npm ci --omit=dev` in a clone. The plugin's folder does not have them, so team mode does not run from there |
| At least one agent CLI, signed in | each member you select | Codex: `npm install -g @openai/codex`, `codex login`<br>OpenCode: `npm install -g opencode-ai`, `opencode auth login`<br>Claude Code: `npm install -g @anthropic-ai/claude-code`, `claude auth login`<br>Antigravity: [its CLI](https://antigravity.google/docs/cli), then open `agy` once<br>Hermes Agent: [its repository](https://github.com/NousResearch/hermes-agent), then `hermes model` |
| graft (optional) | the shared code graph | `npm install -g @nanonets/graft` |
| Headroom (optional) | compressing large tool outputs | `uv tool install "headroom-ai[all]"` |
| rtk (optional) | shorter shell output | [rtk-ai/rtk](https://github.com/rtk-ai/rtk) |

Without the optional ones a team works the same and spends more tokens. Each run prints which of them it found.

## Run a team

If the plugin is installed, `/foreman-agents start` serves the same dashboard instead of `serve`; both use the default port and spool, so the team's floor shows up there.

In a second terminal, start a team against the project where it should work.

```sh
node src/cli.ts team run --project /path/to/project --goal "Add input validation and have another teammate review it"
```

Codex and OpenCode run by default. Select additional members with `--agents codex,opencode,claude,antigravity,hermes`. Install the selected CLIs on PATH and ensure each can run a prompt with its configured provider. Foreman picks a model for each turn (see [Model routing and caches](#model-routing-and-caches)); `--codex-model`, `--opencode-model` (in `provider/model` form), `--claude-model`, `--antigravity-model`, and `--hermes-model` fix one model for this run instead. Without `--project`, the CLI uses the current directory.

Open the dashboard link printed by the command. The **Team activity** panel shows the shared goal, current member states, the task board, and the latest 30 messages. If you set a custom `--spool-dir` or dashboard `--port`, pass the same values to both commands.

- Each member starts in the project directory. The run supplies a temporary `foreman_team` MCP connection to each CLI. Members use `status` to read the board and inbox, `send` for direct or team messages, and `ack` to mark messages handled during a turn.
- Members run headless, so nobody can approve a prompt during a turn. Codex runs with `-a never -s workspace-write`: it edits files and runs commands inside the project without asking. Claude Code runs with `--permission-mode acceptEdits` and the `foreman_team` tools pre-allowed: it edits files inside the project without asking, but any other command that would ask for approval, such as `npm test`, is denied. To let it run your checks:
  - Allow the commands in the project's `.claude/settings.local.json`, which stays on your machine. Avoid the shared `.claude/settings.json`: an allow rule there lets every collaborator's Claude Code run the repository's own test code without asking. On Windows, Claude Code may use its PowerShell tool, so allow both forms: `{ "permissions": { "allow": ["Bash(npm test:*)", "PowerShell(npm test:*)"] } }`.
  - Trust the folder: open Claude Code in it once and accept the trust dialog. Until then Claude Code ignores the project's allow rules. A folder inside one you already trust counts as trusted.
  - Ask for the command on its own in the goal ("run exactly `npm test`, with nothing chained before or after it"). A rule allows only the command it names, so `npm test; echo $?` still asks for approval and is denied.
- The coordinator publishes the smallest coherent approach, success criteria, and optional `risks` with `plan_publish` before tasks or write delegations begin. Use a direct plan for straightforward changes, link up to three completed `brainstorm` requests when comparing significant alternatives (automatic routing distributes brainstorms across distinct teammates), and pass `revision_reason` or a resolved `war_room_id` if the plan needs to be revised. Teammates record alignment or raise concerns via `plan_consensus` (a `concern` automatically wakes the coordinator to reconcile boundaries). The coordinator defaults to the first selected member for a managed run without `--lead`.
- Give each task one cohesive outcome, a concrete `acceptance` check, its edit paths, and `after` dependencies when needed. In squad mode, tasks touching overlapping files must be merged or sequenced via `after`; cancel obsolete tasks with `task_cancel`. Owners post live progress via `task_update`, and `status` exposes the live `kanban` board, `peer_activity`, detected task `interferences`, and `consensus` state so every agent sees what teammates are doing and where tasks interact. Finish tasks and successful write delegations with `verification` evidence. For performance work, measure the baseline and the result, and request independent `review` for risky changes. The coordinator stages and commits verified, scoped changes when the user authorizes commits.
- Escalate real blockers, architectural conflicts, incidents/regressions, or high-impact decisions with `war_room_open`. While a war room is active, new task claims and write delegations pause, live teammates wake to post concise diagnoses or proposals via `war_room_note`, and the coordinator closes it with `war_room_resolve` (optionally updating the squad plan in the same call). Resolved war rooms are archived in project room memory (`--kind war_room`).
- In the pixel office, the docked **Squad board** shows the brainstormed plan, team consensus status, live 3-column Kanban with owners, progress updates, and detected task interferences, plus a live team radar alongside speech bubbles for messages, requests, replies, consensus updates, and war rooms. Open Team activity for full text, code, or logs.
- Members use `task_create` and `task_claim` to coordinate edits, then `task_finish` or `task_release` to update ownership. The board rejects overlapping paths claimed by different members in the same run. The harnesses share one checkout, so file ownership depends on members following the board.
- A new message can wake an available recipient immediately in its existing harness session. Members can also read new messages during an active turn. Runs default to four turns per member, adjustable with `--max-turns` (1–12). The CLI exits with an error if a member fails, work remains open, or messages remain undelivered.

## Model routing and caches

Each turn gets a tier from what the member is about to do, and each harness runs that tier's model.

| Tier | Turns | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- | --- |
| `deep` | the coordinator planning, reconciling plan concerns or resolving a war room; answering a `brainstorm` request | `opus` | `model_reasoning_effort="high"` | `--effort high` |
| `standard` | a member's first turn; answering `analysis`, `review` or `delegate` requests; a war room note; continuing a claimed task; the coordinator integrating results | `sonnet` | `medium` | `medium` |
| `light` | reading and answering new messages, with nothing else to do | `haiku` | `low` | `low` |

- Codex and Antigravity keep the model from their own configuration and only change their reasoning effort. OpenCode and Hermes keep their configured model unless you give them per-tier models.
- `--claude-models light=MODEL,standard=MODEL,deep=MODEL` (any subset, also `--codex-models`, `--opencode-models`, `--antigravity-models`, `--hermes-models`) replaces the model for those tiers. A tier you leave out keeps its default.
- `--claude-model MODEL` (and the other `--<harness>-model` flags) fixes one model for every turn of that harness. `--route off` turns tiers off: each harness runs its configured model, or the one fixed with `--<harness>-model`.
- Members resume their own harness session on every turn, so the provider's prompt cache holds the shared context. Changing model starts that cache over, so the router does not drop to a cheaper model while the cache is warm: Claude Code reports how long it keeps the cache (5 minutes or 1 hour), and the router keeps the stronger model until that time has passed. A cached read costs about a tenth of the normal input price, so staying is cheaper than re-reading the whole context uncached on a smaller model. A turn that needs a higher tier always gets it.
- A routed `analysis` or `review` request (no `to`) that repeats an earlier completed one, with the same brief (ignoring case and spacing), the same files and the same file contents, is answered at once from that earlier result. Its `cachedFrom` field names the original request, and no teammate turn is spent. A result is reused only if its files did not change while the teammate worked on it. Requests about folders, `brainstorm` and `delegate` requests, and requests sent to a named teammate always reach a teammate.
- Every routed turn carries a route tag: its tier, the model (or "default model" and the reasoning effort) and the reason, such as "plan the squad", "review request" or "inbox follow-up", plus "model fixed by flag" or "kept MODEL to reuse its warm prompt cache" when those apply. Team activity shows the tag on each member, and on each task and request with the route of the turn that last worked on it. The reason is shown in the dashboard's language.
- At the end of a run the CLI prints each member's route and token usage (input, the share read from cache, output, and cost when the harness reports it), the team total, how many request results came from the cache, and each task with its owner and route. Claude Code, Codex, Antigravity and Hermes report usage; OpenCode's is read from its `step_finish` events.

## Spending fewer tokens

Every teammate shares the same helpers, whatever its harness:

- **Code graph.** When [graft](https://www.npmjs.com/package/@nanonets/graft) is installed, Foreman indexes the project once per run (the index lives under the spool, never in the project, and graft runs with its usage stats off) and adds `code_find`, `code_callers` and `code_skeleton` to the team tools. Teammates read symbols, call edges and file APIs from one shared index instead of each reading whole files. graft keeps the index fresh as files change. While a large project is still being indexed, the tools say so after 20 seconds and teammates read files as usual.
- **Room memory.** Decisions, findings and handoffs are a graph of notes linked by run, file and explicit links, shared by every teammate and every later run (see [Project room history](#project-room-history)).
- **Headroom.** When a [Headroom](https://docs.headroomlabs.ai) MCP server is available, team tool outputs of 12,000 characters or more reach teammates compressed, if that saves at least 10%, with a hash that `headroom_retrieve` turns back into the original. Foreman runs `headroom mcp serve` from PATH, or the command in `FOREMAN_HEADROOM` as a JSON array (for example `["python","/path/to/adapter.py"]`); `FOREMAN_HEADROOM=off` turns it off. It starts in the background, and outputs go out whole until it is ready.
- **Lean prompts.** Each first turn asks for the smallest complete change, short messages and answers, and the graph and memory before whole files. When rtk is on PATH, it also asks teammates to run shell commands through it (`rtk git status`, `rtk test npm test`) so their output stays short. Claude Code teammates also keep your own plugins and hooks, such as an `rtk` hook.

## Autonomous collaboration

Use `--lead claude`, `--lead codex`, `--lead opencode`, `--lead antigravity`, or `--lead hermes` to start one session and keep the other selected tools available on demand. Without a lead, all selected members start as usual. Each member can do the following with the Foreman MCP tools.

- `request_create` sends an `analysis`, `brainstorm`, `review`, or `delegate` request with a brief. Set `to` to pick a teammate, or let Foreman choose an available teammate based on the request type. A routed analysis or review that repeats an earlier one on unchanged files comes back completed at once. Send brainstorm requests to different teammates for independent perspectives and synthesize their replies.
- `request_wait` waits up to 20 seconds for a reply. Keep working or use `request_status` if the request is still pending. A result also wakes an available requester in a managed team. Teammates can open further requests, with cyclic dependencies and exhausted turns rejected.
- `request_finish` returns a result to the requester using the request ID. Analysis, brainstorming, and review can list project-relative files as references. Delegations use those paths as edit reservations. Release a conflicting task reservation before delegating its files. Each native session runs with its own harness permissions.

The dashboard shows requests, assignees, status, and results under **Peer requests**. The browser rebuilds a run from its on-disk events when it reconnects, including after the dashboard restarts.

## Use an interactive session as the lead

Register the stdio server with the harness you work in. For Claude Code with the npm package, run this from the target project.

```sh
claude mcp add --transport stdio --scope local foreman_team -- foreman-agents team mcp --lead claude --agents claude,codex,opencode
```

From a clone, use the absolute path to its CLI.

```sh
claude mcp add --transport stdio --scope local foreman_team -- node /absolute/path/to/foreman-agents/src/cli.ts team mcp --lead claude --agents claude,codex,opencode
```

Use the same `team mcp` command in a local stdio MCP configuration for Codex or OpenCode, with `--lead` set to that harness. Add `--project` if the MCP host starts its subprocess outside the project. Model selection flags work for the managed teammates.

Ask the interactive session to use `foreman_team` when it needs a second opinion or someone to take on work. Its peers start automatically and can call each other. The interactive lead can use `request_wait` or `request_status` to collect results during its conversation. Closing the lead session closes its team and cancels in-flight work.

## Project room history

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

## Hermes Agent

Install [Hermes Agent](https://github.com/NousResearch/hermes-agent) so `hermes` is on PATH, and connect it to a provider once with `hermes model`. Foreman runs each Hermes turn over the Agent Client Protocol (`hermes acp`): the session gets the Foreman MCP server with that turn's token, so nothing is written to Hermes' `config.yaml`. Turns resume their session by ID. The session accepts file edits; Foreman refuses the risky commands Hermes asks permission for. Pick a model with `--hermes-model` or `--hermes-models`; the dashboard shows the model Hermes reports.

```sh
node src/cli.ts team run --project /path/to/project --agents codex,hermes --goal "Fix the bug and have Hermes verify it"
```

## Google Antigravity

Install the Antigravity CLI (`agy`) and sign in once by opening `agy` interactively. Foreman finds it on PATH or in `~/.gemini/bin`. Managed Antigravity turns use the official headless stream and resume by conversation ID. Foreman supplies its MCP connection and scoped permission through temporary, per-turn configuration. [Antigravity CLI headless mode](https://antigravity.google/docs/cli/headless/)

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
