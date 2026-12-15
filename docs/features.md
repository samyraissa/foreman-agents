# What you see

Everything the office shows, in detail. New here? Start with the [README](../README.md).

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
- **Team floors.** Each `team run` gets its own floor. The docked Squad board shows the plan, consensus, a live Kanban with owners and detected task interferences; speech bubbles show messages, requests and war rooms, and the Team activity panel has the full text. See [Run a team](team-mode.md).
- **English, Turkish, and Brazilian Portuguese UI.** Pick the language in settings.
- **Respects `prefers-reduced-motion`.** Decorative motion stops; status markers stay.

<table>
  <tr>
    <td><img src="media/office-flat.png" alt="Flat office style"></td>
    <td><img src="media/office-iso.png" alt="Isometric office style"></td>
  </tr>
  <tr>
    <td align="center"><sub>Flat style</sub></td>
    <td align="center"><sub>Isometric style</sub></td>
  </tr>
  <tr>
    <td><img src="media/hybrid.png" alt="Hybrid view: stage cards around the main agent"></td>
    <td><img src="media/kanban.png" alt="Kanban view: one lane per session"></td>
  </tr>
  <tr>
    <td align="center"><sub>Hybrid view</sub></td>
    <td align="center"><sub>Kanban view</sub></td>
  </tr>
</table>

<p align="center">
  <img src="media/demo-flat.gif" alt="Flat office: a new sub-agent walks in from the entrance while a courier delivers mail to the foreman" width="960">
  <br/><sub>The flat office with the floor sidebar.</sub>
</p>

<table>
  <tr>
    <td><img src="media/desk-flames.gif" alt="Sub-agents working for more than ten minutes, each with a flame on its monitor"></td>
    <td><img src="media/server-fire.gif" alt="The server room catches fire and the fire brigade walks in and puts it out"></td>
    <td><img src="media/medics.gif" alt="A failed sub-agent faints at its desk in a cloud of smoke and the medics carry it out on a stretcher"></td>
  </tr>
  <tr>
    <td align="center"><sub>Past ten minutes, a flame on the monitor</sub></td>
    <td align="center"><sub>Five agents past 30 minutes: the server room burns</sub></td>
    <td align="center"><sub>A failed agent leaves with the medics</sub></td>
  </tr>
</table>

<p align="center">
  <img src="media/detail.png" alt="The main agent's pop-up: details, the last tool call card and the last five calls on the left; the live terminal with the open question and the answer form with its options on the right" width="720">
  <br/><sub>The main agent's pop-up, answering its question (<code>--scenario ask</code>)</sub>
</p>
