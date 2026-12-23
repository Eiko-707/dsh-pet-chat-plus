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
| Mood | — | avatar glow reflects her mood |
| Affinity | — | **Lv.1–10**, local, +1 per exchange |
| Quick phrases | — | type **`/`** and pick one |
| Export | — | copy the whole thread as **Markdown** |
| Testable | — | ships an **offline harness** |

## Install

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Idempotent: backs up `index.html`, drops in `chat-panel.js`, appends one `<script>` tag, restarts the pet renderer.
Use `-DshHome "C:\path\to\dsh"` if your DSH_HOME is not `D:\dsh`.

Uninstall with `.\uninstall.ps1`.

## Usage

Hover the pet and press **`L`** (or right-click → 对话).

`Enter` send · `Shift+Enter` newline · `Esc` close · hold `🎤`/`M` to talk · click a message to copy · `Ctrl+V` to paste an image · `/` for quick phrases · `🎨` theme · `💾` export · `🔊` read aloud · `🧹` clear (press twice).

## How it works

One file, zero dependencies, no build step. dsh-pet routes every "open chat" entry point through `S.mountChatDialog(...)`, so overriding that single function takes over both the right-click menu and the `L` hotkey.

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
