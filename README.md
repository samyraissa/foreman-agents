<h1 align="center">foreman-agents</h1>

<h3 align="center">Watch your coding agents work in a live pixel-art office</h3>

<p align="center"><b>English</b> • <a href="README.pt-BR.md">Português (Brasil)</a></p>

<div align="center">

![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white&style=flat)
![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20(Git%20Bash)-555?style=flat)
![Local only](https://img.shields.io/badge/runs-127.0.0.1%20only-0183ff?style=flat)
[![CI](https://github.com/samyraissa/foreman-agents/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/samyraissa/foreman-agents/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/samyraissa/foreman-agents?style=flat)](https://github.com/samyraissa/foreman-agents/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat)](LICENSE)

<a href="#try-it-in-one-minute">Try it</a> • <a href="#install">Install</a> • <a href="#run-a-team">Run a team</a> • <a href="#use-it-as-an-mcp-server">MCP</a> • <a href="#something-not-working">Help</a> • <a href="#documentation">Docs</a> • <a href="#credits-and-licenses">Credits</a>

</div>

<p align="center">
  <img src="docs/media/demo-iso.gif" alt="foreman-agents isometric office: agents work at desks, three wait in the waiting room with balloons, one walks to the Done lounge" width="960">
</p>

foreman-agents opens a page in your browser where every Claude Code session is an office floor and every sub-agent is a character at a desk. At a glance you can see:

- **who is working**, and on what;
- **who is waiting for you**, with a balloon and an optional notification or sound;
- **who finished or failed.**

It can also [run a team](#run-a-team): Codex, OpenCode, Claude Code and Google Antigravity working together on one goal in your project.

The dashboard runs only on your computer. The interface is in English, Turkish and Brazilian Portuguese.

## Try it in one minute

See a demo with made-up sessions, without installing anything. You only need [Node.js](https://nodejs.org/) 22.18 or later.

```sh
npx -y https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz simulate --scenario pixel --port 4787
```

Open <http://127.0.0.1:4787/>. Press `Ctrl+C` in the terminal to stop.

## Install

### 1. Get the tools

You need [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and these tools:

| System | Run this once |
|---|---|
| Windows | `winget install OpenJS.NodeJS.LTS`<br>`winget install jqlang.jq`<br>`winget install Git.Git` |
| macOS | `brew install node jq` |

Open a new terminal afterwards. On Linux the automated tests pass, but it has seen no everyday use yet: install Node.js 22.18 or later, `jq`, `git` and `curl` with your package manager.

### 2. Install the plugin

```sh
claude plugin marketplace add samyraissa/foreman-agents
claude plugin install foreman-agents@foreman-agents
```

### 3. Open the office

1. Restart Claude Code.
2. In Claude Code, type `/foreman-agents start`.
3. Open the address it prints, normally <http://127.0.0.1:4790/>.

Give Claude Code something to do and its floor appears. To close the office, type `/foreman-agents stop`.

**Prefer to let your agent install it?** Paste this into Claude Code:

```text
Install foreman-agents by following https://raw.githubusercontent.com/samyraissa/foreman-agents/main/INSTALL.md
```

### Update or uninstall

```sh
claude plugin update foreman-agents@foreman-agents       # update, then restart Claude Code
claude plugin uninstall foreman-agents@foreman-agents    # uninstall, after /foreman-agents stop
```

To install from a clone instead of the plugin, or to remove every leftover file, follow [INSTALL.md](INSTALL.md).

## Using it

<table>
  <tr>
    <td><img src="docs/media/office-iso.png" alt="Isometric office style"></td>
    <td><img src="docs/media/kanban.png" alt="Kanban view: one lane per session"></td>
  </tr>
  <tr>
    <td align="center"><sub>Pixel office</sub></td>
    <td align="center"><sub>Kanban view</sub></td>
  </tr>
</table>

- **Change floor:** pick a session in the left sidebar.
- **See what an agent is doing:** click it for its details and a read-only terminal.
- **Find who needs you:** look in the waiting room. A bell or siren means you have to act.
- **Change the view, language, sound or notifications:** use the ⚙ button.

The flames, the cat, the couriers and everything else are explained in [What you see](docs/features.md).

## Run a team

Team mode gives several coding agents one goal and lets them split the work, message each other and review the result. It needs at least one agent CLI, installed and signed in. Codex and OpenCode are used unless you choose others.

**1. Install the `foreman-agents` command and start the dashboard:**

```sh
npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz
foreman-agents serve
```

If the plugin's dashboard is already running (`/foreman-agents start`), skip `serve`: teams show up there. `foreman-agents doctor` lists the agents and helper tools it finds, and how to get the ones that are missing.

**2. In a second terminal, give the team a goal:**

```sh
foreman-agents team run --project /path/to/project --agents claude,codex --goal "Add input validation and have another teammate review it"
```

**3. Open the link it prints** to follow the plan, tasks and messages.

> [!IMPORTANT]
> Team members work without asking you first. Codex edits files and runs commands inside the project, so commit your work before you start. Each agent uses your own account with its provider, and that usage may cost money.

Permissions, model choice, shared memory, token savings, and Hermes and Antigravity setup are in [Team mode](docs/team-mode.md).

## Use it as an MCP server

This gives the agent you are talking to a team it can call for a second opinion or hand work to. Install the command and register it, from your project's folder:

```sh
npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz
claude mcp add --transport stdio --scope local foreman_team -- foreman-agents team mcp --lead claude --agents claude,codex
```

Restart Claude Code and ask, for example, *"use foreman_team to get a second opinion on this change"*. Change `--agents` to the CLIs you have.

Other MCP clients take the same command in their configuration:

```json
{
  "mcpServers": {
    "foreman_team": {
      "command": "foreman-agents",
      "args": ["team", "mcp", "--lead", "codex", "--agents", "codex,claude", "--project", "/absolute/path/to/project"]
    }
  }
}
```

To update, run the `npm install -g` line again. More in [Team mode](docs/team-mode.md#use-an-interactive-session-as-the-lead).

## Something not working?

| Problem | What to do |
|---|---|
| The office is empty | Restart Claude Code: sessions that were already open are not picked up. Then check that `jq --version` works; on Windows, run it in Git Bash. |
| `/foreman-agents` is not found | Restart Claude Code or run `/reload-plugins`. If another skill has that name, use `/foreman-agents:foreman-agents`. |
| The page does not open | Type `/foreman-agents status`, then `/foreman-agents start`. |
| The port is taken | Put `port=4800` in `~/.claude/foreman-agents.conf` and start it again. |
| `foreman-agents` is not a command | Run the `npm install -g` line from [Run a team](#run-a-team), then open a new terminal. |
| Every event shows up twice | The plugin and a clone or npm install are both hooked into Claude Code. Keep one: see [INSTALL.md](INSTALL.md). |

Still stuck? [Open an issue](https://github.com/samyraissa/foreman-agents/issues). Bug reports and ideas are welcome there too.

## Privacy

- The dashboard listens on `127.0.0.1` only, so other computers cannot reach it, and it loads nothing from the internet.
- Hooks save short excerpts of prompts and file paths under `~/.claude/foreman-agents` on your computer.
- In team mode, each agent sends your goal and project context to its own model provider, as it does when you use it directly.

[Privacy and security details](docs/reference.md#privacy)

## Documentation

- [INSTALL.md](INSTALL.md): every install, check and uninstall step
- [What you see](docs/features.md): the office, the views and what each animation means
- [Team mode](docs/team-mode.md): teams, permissions, models and shared memory
- [Reference](docs/reference.md): commands, settings, how it works and development
- [CHANGELOG.md](CHANGELOG.md): what changed in each version

## Credits and licenses

foreman-agents is based on [foreman-vision](https://github.com/ilkemerol/foreman-vision-pub) by İlkem Erol (MIT License). It adds team mode and the Brazilian Portuguese UI, is maintained separately, and can be installed next to the original.

Its own code is released under the [MIT License](LICENSE). Third-party parts keep their own licenses:

- **[Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)** by Pablo De Lucca, MIT License. The characters, furniture, floor and wall sprites in `web/public/pixel-agents/` come from Pixel Agents (pinned at commit `d1e007a`); its license is kept next to them. Pixel Agents credits its characters to [JIK-A-4's Metro City character pack](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack) (CC0). Pixel Agents was also an inspiration for reading Claude Code transcripts and drawing with plain Canvas 2D.
- **[LottieFiles](https://lottiefiles.com)** animations under the Lottie Simple License: confetti, bell, question mark, alert lamp, success check, and "Coffee cup being filled" by Carolina Salazar (`web/public/lottie/`). What each one is used for and the known authors are listed in [`web/public/lottie/README.md`](web/public/lottie/README.md).
- **[lottie-web](https://github.com/airbnb/lottie-web)** and **[React](https://github.com/facebook/react)** (both MIT) are bundled in `web/dist`; their notices are in [`THIRD-PARTY-LICENSES.md`](web/dist/THIRD-PARTY-LICENSES.md).
- **[claude-office](https://github.com/paulrobello/claude-office)** by Paul Robello and **[Claude-Code-Agent-Monitor](https://github.com/hoangsonww/Claude-Code-Agent-Monitor)** (both MIT) inspired the hook-based design, the safe settings merge, the simulator and the "silence never means done" rule.
- The isometric furniture and walls, the cat, the robot, the couriers and the rest of the office life are drawn procedurally in code.

Product names and logos shown by the couriers (Microsoft 365, Teams, Outlook, Google, Gmail, …) are trademarks of their owners. foreman-agents is not affiliated with or endorsed by them, or by Anthropic.
