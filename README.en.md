# dsh-pet-chat-plus

> Replace the one-shot input box of your DSH desktop pet with a **real chat window**: persistent, with history, voice input, abort, retry — and a mood you can actually see.

![light theme](docs/screenshot-light.png)

## Why

The stock dialog closes on Enter, and the reply only lives in a bubble for ~10 seconds. Two turns in, the context is gone.
This patch swaps `PetShared.mountChatDialog` for a persistent panel and adds what the original never had.

| | Stock | This patch |
|---|---|---|
| Dialog | one-shot, closes on send | **persistent**, draggable |
| History | none (bubble only) | **last 40 rounds**, scrollable |
| Voice | hold `M`, sends immediately | hold `🎤`/`M`, **text lands in the box for editing** |
| Abort | — | **「Stop」** while generating |
| Retry | retype it | **one-click retry**, keeps your text |
| Copy | select manually | **click a message** |
| Paste image | drag / screenshot key | **`Ctrl+V`** |
| Themes | — | **light / night / sakura**, persisted |
| Avatar | maid portrait | **built-in whale (blue) SVG** — vector, no asset files, recolors with the theme |
| Name | hard-coded | **double-click the title to rename**; stored in the memory file |
| Mood | — | avatar glow reflects her mood |
| Affinity | — | **Lv.1–10**, local, +1 per exchange |
| Quick phrases | — | type **`/`** and pick one |
| Export | — | copy the whole thread as **Markdown** |
| Global hotkey | — | **`Ctrl+Shift+L`**, works from anywhere |
| Sees your screen | — | **`👁` look**, **crop picker** (5 regions at native pixels), **watch mode** |
| Memory | — | **callsign, topics, affinity in a JSON file** — survives restarts |
| Walks to you | — | **9-cell position pad** (or just say “go to the middle”); real walk cycle, feet in sync |
| Testable | — | ships an **offline harness** |

## Install

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Idempotent: backs up `index.html` / `main.js` / `preload.js`, drops in `chat-panel.js` and `maid-main.js`,
appends one `<script>` tag and one `require` line, patches two preload methods, restarts the pet renderer.
Use `-DshHome "C:\path\to\dsh"` if your DSH_HOME is not `D:\dsh`.

Uninstall with `.\uninstall.ps1`.

## Usage

**`Ctrl+Shift+L`** from anywhere, or hover the pet and press **`L`**, or right-click → 对话.

`Enter` send · `Shift+Enter` newline · `Esc` close · hold `🎤`/`M` to talk · click a message to copy · `Ctrl+V` to paste an image · `/` for quick phrases · `🎨` theme · `💾` export · `🔊` read aloud · `🧹` clear (press twice) · `👁` look at screen · `放大` crop picker · `盯屏` watch mode.

## Memory

Affinity, discussed topics, the callsign she uses for you, first-met and last-seen timestamps live in
`<userData>/dsh-maid-memory.json` (e.g. `%APPDATA%\dsh-pet-electron-helper\dsh-maid-memory.json` on Windows).
It is injected into the context when the panel opens, so she remembers you across restarts and reinstalls.
Say "call me boss" and she will adopt it. Delete the file to start over.

## How it works

Zero dependencies, no build step, two files:

| File | Where | Role |
|---|---|---|
| `chat-panel.js` | renderer, one extra `<script>` in `index.html` | the whole window |
| `maid-main.js` | main process, one extra `require` in `main.js` | global hotkey + memory file |

dsh-pet routes every "open chat" entry point through `S.mountChatDialog(...)`, so overriding that single function takes over both the right-click menu and the `L` hotkey. The main-process patch only registers `globalShortcut` and two `ipcMain.handle` channels for the memory file.

Backend is dsh-pet's own `GET/POST/DELETE <prefix>/chat` and `POST <prefix>/voice/hear` — **no extra API key**, it follows your current default model.

## Requirements

dsh-pet `>= 0.4.0` · DSH `0.3.x` · Windows / macOS / Linux.

Upgrading dsh-pet overwrites `node_modules`; just re-run `install.ps1`.

## Test

```bash
npm run check
npm test    # Electron harness: fake mic/AudioContext/fetch, full interaction assertions
```

## License

[MIT](LICENSE). Not an official dsh-pet project; no telemetry.

## Credits

This project is a **patch on top of** [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) by **PC2005-cloud** (MIT).
The pet window, renderer, sprite animations, the `/chat` and `/voice/hear` endpoints, and the pet artwork all come from
that project; this repo only replaces its one-shot `PetShared.mountChatDialog` and adds one `require` plus two preload
methods. The whale avatar here is hand-drawn SVG — no upstream image files are redistributed.

Thanks also to **DeepSeek Harness** (host, MIT) and **Cordis** (plugin framework).
Full per-item attribution in **[CREDITS.md](CREDITS.md)**.
