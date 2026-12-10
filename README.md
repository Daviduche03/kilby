<p align="center">
  <img src="./assets/prod/kilby-1024.png" width="80" height="80" alt="Kilby logo" />
</p>

<h1 align="center">Kilby</h1>

<p align="center">An agent that designs circuits — schematic, simulation, PCB layout, and a printable case, all in one thread.</p>

<p align="center">
  <a href="https://github.com/Daviduche03/kilby/releases/latest"><strong>Download</strong></a> ·
  <a href="./docs/user/">Docs</a> ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <img src="./.github/readme/hero.png" width="100%" alt="Kilby's circuit canvas: an agent-drawn schematic with battery, resistors, LED and capacitor, a parts list, and live ERC/DRC and simulation readouts" />
</p>

Kilby is an open-source workspace for coding agents, with a circuit canvas at its heart. Describe a board in chat and an agent draws the schematic, simulates it live, lays out the PCB (with real design-rule checks), and generates a printable enclosure — while you watch every wire land. Underneath, it's a full agent GUI: run Claude Code, Codex, Cursor, OpenCode, Grok, Antigravity, Kiro, Pi, Muse, fx, or any ACP agent on your own machine and subscription, in threads with worktrees, diffs, and pull requests built in.

## Circuits, end to end

- **Ask, and it draws.** Describe the circuit in plain language. The agent builds it on the canvas as a real schematic: parts, pins, and routed wires you can inspect, move, and re-route by hand.
- **Live simulation.** Flip switches and turn knobs while the circuit runs; voltages and logic states update in real time.
- **Board checks that mean it.** Layouts are validated with real DRC. If a board fails a check, Kilby says so — it never quietly passes a broken board.
- **Case included.** Generate a parametric enclosure for your board plus a scripted CAD model you can tweak, check, and export (STL/STEP) for printing.

## Built for agents, not against them

- **Your subscriptions.** Kilby doesn't resell tokens. It drives the agent CLIs you're already signed into.
- **Every agent in one place.** Change models mid-thread, hand a task from Claude to Codex, or delegate parallel work to sub-agents.
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request without leaving the app.
- **Desktop, web, and phone.** One server drives every client. Start a thread at your desk, approve the next step from your phone.
- **Remote ready.** Run agents on any machine and connect over your local network or Tailscale.
- **Fast.** Performance is a feature: big circuits route and redraw in milliseconds. We measure, and we treat jank as a bug.
- **Open.** MIT licensed, developed in the open. Fork it under your own branding (see [Trademarks and forks](#license)).

## Install

### Desktop app

Download the latest build from [GitHub Releases](https://github.com/Daviduche03/kilby/releases/latest):

- macOS: [Apple Silicon](https://github.com/Daviduche03/kilby/releases/latest/download/Kilby-0.0.1-arm64.dmg) · [Intel](https://github.com/Daviduche03/kilby/releases/latest/download/Kilby-0.0.1-x64.dmg)
- Windows: [x64 installer](https://github.com/Daviduche03/kilby/releases/latest/download/Kilby-0.0.1-x64.exe)
- Linux: [AppImage (x64)](https://github.com/Daviduche03/kilby/releases/latest/download/Kilby-x86_64.AppImage) · `.deb` packages are also on the releases page

Beta builds are unsigned. On macOS, right-click the app and choose **Open** the first time.

### Command line

This installs the `kilby` command, which starts the server and opens the web app:

```bash
curl -fsSL https://raw.githubusercontent.com/Daviduche03/kilby/main/scripts/install.sh | sh
```

```powershell
irm https://raw.githubusercontent.com/Daviduche03/kilby/main/scripts/install.ps1 | iex
```

Then sign in with whichever agent you already use, start a thread, and describe what you want to build — a web app, a bug fix, or a blinking LED sequencer.

## Development

Kilby is a TypeScript monorepo. You need Node 26 (see `.nvmrc` / `engines`) and pnpm via Vite+ (`vp`).

```bash
vp i                 # install everything
vp run dev           # server + web app in development
vp run check:changed # the same checks CI runs
```

Useful pieces:

- `apps/server` — the WebSocket server that wraps provider CLIs
- `apps/web`, `apps/desktop`, `apps/mobile` — the three clients
- `packages/cad` — the parametric CAD/enclosure runtime
- `packages/contracts` — the wire contracts every surface shares

To build a desktop installer locally: `vp run dist:desktop:dmg:arm64` (unsigned builds land in `release/`). Releases are cut by `.github/workflows/release.yml` — push a `vX.Y.Z` tag and the pipeline builds and publishes everything.

Setup details, ports, and test data: [docs/operations/00_development.md](./docs/operations/00_development.md).

## License

MIT — see [LICENSE](./LICENSE). The Kilby name and logo are trademarks; forks are welcome under their own branding (see [TRADEMARK.md](./TRADEMARK.md)).
