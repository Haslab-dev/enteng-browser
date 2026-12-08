# Enteng Browser

A lightweight, Arc/Dia-inspired macOS desktop browser built on Electron (`BaseWindow` + `WebContentsView`) with aggressive RAM/CPU management, Space-isolated sessions, an end-to-end encrypted (`scrypt` + `AES-256-GCM`) Password Vault, offline-first folder sync, and developer-oriented daily workflows.

**Latest Release:** [`v0.1.0`](https://github.com/Haslab-dev/enteng-browser/releases/tag/v0.1.0) · [Changelog](./CHANGELOG.md)

---

## Key Features

### Lightweight Memory & CPU Discipline
- **Auto-Sleep Idle Tabs & Active Tab Cap:** Automatically destroys inactive `WebContentsView` instances while preserving URL and scroll position (`scrollY`), enforcing configurable `autoSleepMinutes`, `maxActiveTabs`, and `archiveHours`.
- **Smart Sleep Protection:** Never puts tabs to sleep while playing audio, capturing microphone/camera (`getUserMedia`), or running active meetings (Google Meet, Microsoft Teams).
- **Tab Bloat Guard:** Piggybacks on the 6-second process metric check (`app.getAppMetrics()` + `wc.getOSProcessId()`) to warn when a tab exceeds the configured RAM threshold (`500M` / `650M` / `900M`) or sustains >85% CPU, offering **Sleep Tab**, **Reload**, and **Ignore**.
- **Lean Chromium Tuning:** `process-per-site`, `setBackgroundThrottling(true)`, bounded 100 MB disk cache, and cached local favicons.

### Spatial Workspace & Arc/Dia UX
- **Sidebar & Topbar Layouts:** Switch between the collapsible Arc-style Sidebar (with left-edge hover auto-peek) and compact Topbar layout, with per-Space accent tinting.
- **3-Column Favorites, Folders & Today Tabs:** Drag-and-drop reordering across Favorites, folders (including drop-position indicators), and Today tabs, plus inline audio mute badges and a Mini-Player.
- **Split View & Peek:** Dual-pane Split View via drag-and-drop or tab actions, plus `Shift+Click` floating **Peek** link previews.
- **Little Enteng & URL Space Routing:** Wildcard routing rules (`*jira*`, `*gitlab*`, `*youtube*`, etc.) and a lightweight `840×640` frameless floating window for external macOS `open-url` links and `Shift+Alt+Click` (`⌘O` moves to the matched Space, `Esc` closes).
- **Workspace Presets:** Save and restore Space tab layouts + Split View pairs in one click.

### Power Navigation, Capture & Customization
- **Command Bar (`⌘T`):** Debounced Google/DuckDuckGo autocomplete (`AbortController`), fuzzy open-tab/favorite/history search, `>` Quick Actions, and a safe recursive-descent **Calculator & Unit/Currency Converter**.
- **Ctrl+Tab Visual MRU Switcher:** Centered switcher card tracking the last 6 visited tabs per Space.
- **Page Boosts:** Per-hostname **Force Dark Filter** and live custom CSS editor (`wc.insertCSS`).
- **Built-in Area Screenshot (`⌘⇧X` / `⌘⌥S`):** Interactive crosshair selection capture (`capturePage`), automatic clipboard copy, and one-click **Save PNG** to Downloads.
- **Reader Mode (`⌘⌥R`):** Distraction-free article view with Dark, Sepia, and Light themes and adjustable font size.
- **Built-in Markdown Scratchpad:** Local `scratchpad.md` note editor with Markdown preview and side-by-side Split View mode alongside active tabs.
- **Auto Picture-in-Picture:** Automatically requests PiP for playing HTML5 `<video>` when switching away from a tab and exits when returning.

### Security, Vault, Downloads & Cross-Device Sync
- **Granular Site Permissions & SSL Indicator:** Interactive *Allow / Block / Remember* prompts for camera, microphone, geolocation, notifications, and clipboard, plus HTTPS lock / HTTP *Not Secure* inspection popover and granular **Clear Browsing Data**.
- **Network Ad & Tracker Blocker:** Built-in `@ghostery/adblocker-electron` toggle.
- **Private Windows (`⌘⇧N`):** Non-persistent in-memory partitions (`incognito-*`) that skip disk history and clear cache/cookies on close.
- **Full Downloads Manager (`⌘⇧J`):** Persistent download history drawer with throttled IPC progress bars, *Pause / Resume / Cancel / Open / Show in Finder*.
- **E2EE Password Vault & Auto-Save:** Optional **Master Password** encryption (`scrypt` + `AES-256-GCM` into `vault.enc`) with the derived key cached locally in macOS `safeStorage`, form-submit *Save / Update / Never* prompt, inline autofill, and **Strong Password Generator**.
- **Folder-Based Cross-Device Sync:** Sync `spaces-bookmarks.json` (LWW with tombstones), `history-<deviceId>.jsonl` (append-only JSONL), `vault.enc`, and `scratchpad.md` through iCloud Drive, Syncthing, or Google Drive.
- **Browser Migration:** Import Spaces, Bookmarks HTML, History, and Passwords CSV from Arc, Dia, Chrome, Brave, and Firefox.

---

## Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Command Bar / Calculator / Quick Actions | `⌘T` |
| New Window / New Private Window | `⌘N` / `⌘⇧N` |
| Toggle Sidebar / Focus Address Bar | `⌘S` / `⌘L` |
| Quick Jump Favorites 1–8 / Last Today Tab | `⌘1`–`⌘8` / `⌘9` |
| Visual MRU Tab Switcher | `⌃Tab` / `⌃⇧Tab` |
| Reopen Closed Tab (25 per Space) | `⌘⇧T` |
| Sleep All Idle Tabs | `⌘⇧S` |
| Peek Link / Little Enteng Link | `Shift+Click` / `⌥Shift+Click` |
| Reader Mode / Area Screenshot | `⌘⌥R` / `⌘⇧X` or `⌘⌥S` |
| Page Zoom In / Out / Reset | `⌘+` / `⌘-` / `⌘0` |
| Downloads / History / Settings | `⌘⇧J` / `⌘Y` / `⌘,` |
| Print / Export PDF | `⌘P` / `⌘⇧P` |
| Find in Page / Copy URL / DevTools | `⌘F` / `⌘⇧C` / `⌘⌥I` |

---

## Development & Packaging

Requires **Bun** and **macOS** (Apple Silicon or Intel).

```bash
# Install dependencies
bun install

# Typecheck & run in Electron
bun run typecheck
bun run start
```

### Build & Install Commands

| Script | Description |
| --- | --- |
| `bun run typecheck` | Run TypeScript typecheck (`tsc --noEmit`) |
| `bun run build` | Compile main/preload TypeScript and bundle renderer UI (`dist/`) |
| `bun run package:dir` | Package unpacked `Enteng.app` under `release/` |
| `bun run package` | Build macOS `.dmg` installer under `release/` |
| `bun run install:mac` | Build, package, ad-hoc codesign, and install `/Applications/Enteng.app` |

---

## Architecture Overview

```text
src/
├── main/         # Electron main process (BaseWindow, WebContentsView, sync, vault, IPC, sessions)
├── preload/      # Isolated contextBridge preloads (uiPreload, tabPreload, littlePreload)
├── renderer/     # Modular UI shell, CSS partials (styles/), and feature modules (features/)
└── shared/       # Shared TypeScript domain contracts (types.ts)
```

- **Main process orchestration:** `src/main/index.ts`, `viewManager.ts`, `globalIpc.ts`, `sharedServices.ts`, `sessionManager.ts`, `syncManager.ts`, `vault.ts`, `littleEnteng.ts`, `boostsHelper.ts`, `adblocker.ts`, `importer.ts`.
- **Renderer feature modules:** `src/renderer/app.ts`, `state.ts`, plus `features/` (`sidebar.ts`, `favorites.ts`, `toolbar.ts`, `commandBar.ts`, `calculator.ts`, `capture.ts`, `overlays.ts`, `settings.ts`, `workspaceExtra.ts`).

---

## License

Private / Haslab Dev (`com.hasdev.enteng`).
