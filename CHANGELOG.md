# Changelog

All notable changes to **Enteng Browser** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-14

### Added
- **Dia Browser Parity:**
  - Collapsed folder hover sneak-peek popover (`#folder-peek-popover`) displaying folder bookmarks with favicons and 1-click open.
  - Space switcher popover (`#space-popover`) with `✓` active indicator, `⌃1`–`⌃9` keyboard shortcut hints, **New Space...**, and **Space Settings**, plus global `Ctrl+1`–`Ctrl+9` Space switching.
  - **Settings → Spaces:** Added **New windows open with** (`Last Active Space` or specific Space) and **Remove** Space button.
  - Dia-style Command Bar & New Tab autocomplete: prioritizes Open Tabs / Favorites / History for domain/prefix queries, prioritizes Google Search (`Google ↵`) when typing space-separated phrases while keeping related History below, and supports multi-word tokenized History matching.
  - Compact toolbar with a `⋯` **Page & Developer Tools** dropdown (`#more-menu-popover`) grouping Page Tools, Save & Organize, and Developer actions.
- **Developer Experience & Browser Parity:**
  - **Hard Reload (Bypass Cache)** (`⌘⇧R`), **View Page Source** (`⌘U`), **1-Click Clear Site Data (Current Origin)**, and **Copy Current Origin** in App Menu, page context menu, SSL popover, and Command Bar.
  - **Find-in-Page Match Counter** (`found-in-page`), **Hover Link URL Preview** (`update-target-url`), **Toolbar Zoom Pill** (`#btn-zoom-pill`), `will-prevent-unload` confirmation dialog, and `certificate-error` TLS warning prompt.
- **Accessibility, Security & Testing:**
  - `aria-label` on icon-only buttons and inputs, `role="dialog" aria-modal="true"` with focus trapping & restoration (`src/renderer/solid/a11y.ts`), `aria-live` status/alert regions, and `Enter`/`Space` keyboard activation on interactive rows.
  - Enabled `sandbox: true` on `uiView`, added `CODESIGN_IDENTITY` support in `scripts/install-mac.sh`, and added `bun test` unit tests (`tests/core.test.ts`) wired into `bun run verify`.

### Changed
- **8 GB Mac Memory Tuning:** Disabled `BackForwardCache`, lowered `renderer-process-limit` from `8` to `4`, and lowered default `maxActiveTabs` (`5` → `3`) and `autoSleepMinutes` (`3` → `2`) without imposing a global V8 heap cap so heavy apps like Figma continue running smoothly.

### Fixed
- **SolidJS Bundle & Startup:** Added `format: 'iife'` in `scripts/build-ui.mjs` so `solid-js/web`'s internal `addEventListener` no longer shadows `window.addEventListener`, and wrapped reactive effects in `createRoot`.
- **Hover Flicker:** Added an early-return guard in `BrowserManager.setOverlayOpen()` to avoid redundant `addChildView` z-order thrashing, and removed `backdrop-filter` from floating popovers over sibling `WebContentsView`s.
- **Autofill Identity Detection:** Expanded `USER_FIELD_RE` (`identity`, `nik`, `nip`, `phone`, `inapas`, `<label>` text, and form-proximity fallback) in `src/preload/tabPreload.ts` so autofill appears on username/email/ID fields as well as password fields.
- **Persistent Login Cookies:** Promoted `session: true` cookies on `persist:*` partitions to 14-day persistent cookies and added 400ms debounced `flushStore()` on cookie changes so logins survive `bun run dev` restarts and `Ctrl+C`.

## [0.2.0] - 2026-12-14

### Added
- **SolidJS Renderer Migration:** Migrated the entire renderer UI (`src/renderer/`) to SolidJS (`solid-js@^1.9.11`) with a reactive signal store (`src/renderer/solid/store.ts`), custom `Bun.build` + `babel-preset-solid` pipeline (`scripts/build-ui.mjs`), and `tsconfig.ui.json` typechecking.
- **Graceful Session & Cookie Flush:** Added `flushAllPersistentSessions()` in `SessionManager` and wired `before-quit` + `SIGINT`/`SIGTERM` handlers in `src/main/index.ts` so `persist:*` cookies and storage are flushed cleanly on quit or `bun run dev` restart.

#### Platform Polish (`CR-2026.12-PLATFORM-01`)
- **System Theme Integration (`WS-01`):** New **Settings → Tabs → Appearance** segmented control (*System* / *Light* / *Dark*). `nativeTheme.themeSource` is resolved before the first window is created, so the shell adopts the macOS appearance without a dark/light flash, and a `nativeTheme.on('updated')` listener re-broadcasts state so live OS appearance changes apply in under a second. Ships a full light palette via `:root[data-theme="light"]` plus an adaptive window `backgroundColor`.
- **Page Crash & Hang Recovery (`WS-02`):** `render-process-gone`, `unresponsive`, and `responsive` listeners per tab surface a recovery card (*Reload Page* / *Close Tab*) instead of an unexplained blank view, with a red marker on the affected sidebar tab. Deliberate tab sleeps and `clean-exit` are ignored so auto-sleep never raises a false crash.
- **Spellcheck for Web Content (`WS-03`):** Tab sessions now call `setSpellCheckerEnabled(true)` with the dictionary bound to `app.getLocale()`. Application chrome inputs (Command Bar, Settings, Scratchpad) keep `spellcheck="false"`.

### Changed
- **Async `safeStorage` Vault API:** Migrated `PasswordVault` (`src/main/vault.ts`) and its IPC handlers (`src/main/globalIpc.ts`) from deprecated synchronous `safeStorage.isEncryptionAvailable` / `decryptString` / `encryptString` to `isAsyncEncryptionAvailable` / `decryptStringAsync` / `encryptStringAsync`.
- `BrowserSettings` gained optional `themeMode`, and `TabState` gained optional `crashed` / `unresponsive`. All new fields are optional with read-time fallbacks, so existing `state.json` files load unchanged without migration.
- **Themed surface tokens (`WS-01b`):** 81 inline `rgba(255, 255, 255, a)` values and 13 hardcoded dark surfaces were replaced by 26 `--w*` surface/divider tokens and 12 `--elev-*` elevation tokens, all inverted under `:root[data-theme="light"]`. Raised surfaces (Settings modal, History, Peek bar, Scratchpad) now follow the active palette instead of staying dark.
- `--sidebar-tint` is now resolved against the active palette (`var(--sidebar-bg)`, `var(--private-sidebar-bg)`, or `color-mix(in srgb, <accent> 8.5%, var(--sidebar-bg))`) instead of a raw hex baked from a dark base.

### Fixed
- **Light Mode contrast (`WS-01b`):** borders, hover states, and glass panels lost their definition under the light palette; the hand-written white alphas they relied on are now theme-aware tokens.
- **Light Mode sidebar stayed dark (`WS-01b`):** `sidebar.ts` injected `--sidebar-tint` as a raw hex computed from a dark base, so the sidebar and toolbar rendered near-black behind a light shell regardless of the CSS palette.
- **Crash recovery card covered the sidebar (`WS-02`):** `.crash-overlay` used `position: absolute; inset: 0` while `#main` was not a containing block, so the card spanned the whole window. The element now lives inside `#main`, which gained `position: relative`.

### Added (verification)
- `scripts/verify-platform.cjs` boots the real renderer offscreen and asserts 34 theme/overlay/spellcheck/sidebar behaviours against **computed** styles, wired as `bun run verify:platform` and `bun run verify`. This catches regressions that `typecheck` and `build` cannot see.

#### Post-merge consolidation (`CR-001` / `CR-002` reconciliation)
- **Favourites empty state:** with no pinned favourites the grid rendered nothing, leaving the sidebar blank directly under *New Tab*. A dashed full-width affordance ("Drag a tab here to pin it") now fills that space and doubles as the drop target hint.

### Fixed (post-merge)
- **`--main-tint` reintroduced the Light Mode bug:** `CR-001` added a second runtime tint (`--main-tint`) using a raw `rgba()` / `hexToRgba()` baked from a dark base, so the canvas region stayed darkened under the light palette. It now resolves via `color-mix(in srgb, <accent> 4.5%, var(--bg))`, and the now-unused `hexToRgba` helper was dropped.
- **Sidebar had no vertical rhythm:** `#sidebar` is a flex column with no `gap`, so the Space header sat flush against the favourites grid and tab list. `.sb-top` gained an 8px bottom margin plus a hairline `border-bottom`.
- **Section divider was invisible:** `.sb-section-divider` used `var(--w006)` (alpha 0.06), imperceptible on the CR-002 charcoal sidebar. Raised to `var(--w012)`.
- **Dark elevation ramp carried a blue cast:** the `--elev-*` / `--thumb-*` surfaces were still tuned to the pre-`CR-002` blue-tinted base (up to B−R = +10), clashing with the new neutral charcoal. Retuned to a neutral, monotonic ramp (B−R ≤ +2).
- **Light-mode muted text failed contrast:** `--text-muted` was `#737884`, only 4.05:1 on `--bg` and 3.63:1 on the private sidebar — below the 4.5:1 body-text threshold. Now `#5d626a`, clearing 5.03:1 against every light surface.

## [0.1.0] - 2026-12-09

Initial public release of **Enteng** — a lightweight, Arc/Dia-inspired desktop browser for macOS built on Electron with aggressive RAM/CPU management, E2EE vault sync, and developer-focused daily workflows.

### Added

#### Security, Permissions & Privacy
- **Site Permissions Prompt & Manager (`CR-01`):** Interactive permission popover below the address bar (*Allow*, *Block*, *Remember for this site*) for `media` (camera/mic), `geolocation`, `notifications`, and `clipboard-read`, with per-origin management and revocation in **Settings → Privacy**.
- **SSL / Connection Security Indicator (`CR-01`):** HTTPS lock / HTTP *Not Secure* badge in the address bar with click-to-inspect connection & site-permission popover.
- **Granular Clear Browsing Data (`CR-04`):** Select scope (*Current Space* or *All Spaces*), time range (*Last Hour*, *Last 24 Hours*, *All Time*), and data types (*Browsing History*, *HTTP Cache*, *Cookies & Site Data*).
- **Network Ad & Tracker Blocking:** Built-in `@ghostery/adblocker-electron` integration with toolbar toggle pill and per-session engine setup.
- **Private / Incognito Windows (`CR-06`):** `⌘⇧N` launches isolated windows with non-persistent in-memory partitions (`incognito-*`), skipping disk history and clearing cache/cookies on close, visually marked with a **Private** badge.

#### Navigation, Multi-Window & Workspace Power Tools
- **Multi-Window & Space Isolation (`CR-06`, `CR-15`):** `⌘N` multi-window support alongside isolated cookie/storage Spaces, per-Space accent color tinting, and visual Sidebar or compact Topbar tab layouts with auto-peek hover when collapsed.
- **Little Enteng & URL Space Routing (`CR-17`):** Wildcard URL routing rules (`*jira*`, `*gitlab*`, `*youtube*`, etc.) in **Settings → Spaces** plus a lightweight frameless **Little Enteng** mini window (`840×640`) for macOS `open-url` links and `Shift+Alt+Click` (`⌘O` moves into the matched Space, `Esc` closes).
- **Command Bar `⌘T` Omnibox & Quick Actions (`CR-05`, `CR-22`):** Debounced Google/DuckDuckGo search autocomplete (`AbortController`), fuzzy open-tab/favorite/history search, `>` Quick Actions, and a built-in safe recursive-descent **Calculator & Unit/FX Converter** (`Enter` copies result).
- **Ctrl+Tab Visual MRU Switcher (`CR-21`):** Centered floating Most-Recently-Used tab switcher card for up to 6 tabs per Space; release `Ctrl` to switch.
- **Split View & Peek:** Dual-pane Split View (via drag-drop or tab actions) and `Shift+Click` Peek overlay.
- **Workspace Presets (`CR-23`):** Save a Space's open tabs and Split View pair as named presets and restore them in 1 click (respecting `maxActiveTabs`).
- **Quick Markdown Scratchpad (`CR-22`):** Built-in `scratchpad.md` note editor with Markdown preview and side-by-side Split View support without extra Chromium renderer processes.

#### Customization, Media & Capture
- **Per-Site Page Boosts (`CR-19`):** Quick **Force Dark Filter** toggle and live custom CSS editor (`wc.insertCSS`) persisted per hostname.
- **Built-in Area Screenshot (`CR-20`):** `⌘⇧X` / `⌘⌥S` crosshair selection capture using `WebContents.capturePage(rect)`, instant clipboard copy, and preview toast with **Save PNG** to Downloads.
- **Reader Mode (`CR-09`):** `⌘⌥R` distraction-free article extractor with Dark, Sepia, and Light themes and adjustable font size.
- **Auto Picture-in-Picture (`CR-08`):** Configurable toggle in **Settings → Tabs** that requests PiP for active HTML5 `<video>` playback when switching tabs and exits when returning.
- **Tab Audio Badge (`CR-07`):** Inline speaker/mute toggle button directly on audible or muted tab rows plus floating Mini-Player.

#### Downloads, Vault, Sync & Migration
- **Full Downloads Manager (`CR-02`):** Persistent download history drawer (`⌘⇧J`) with 250ms throttled IPC progress bars, *Pause / Resume / Cancel / Open / Show in Finder / Clear Completed*.
- **E2EE Password Vault & Auto-Save (`CR-12`, `CR-16`):** `scrypt` + `AES-256-GCM` encrypted `vault.enc` with derived key cached locally in macOS `safeStorage` (`enteng-vault.key`), form-submit *Save / Update / Never* prompt, inline autofill, and cryptographic **Strong Password Generator**.
- **Offline-First Cross-Device Folder Sync (`CR-12`):** Sync `spaces-bookmarks.json` (LWW with tombstones), `history-<deviceId>.jsonl` (append-only incremental JSONL), `vault.enc`, and `scratchpad.md` via iCloud Drive, Syncthing, or Google Drive folders.
- **Browser Migration:** Auto-detect and import Spaces, Bookmarks HTML, History, and Passwords CSV from Arc, Dia, Chrome, Brave, and Firefox.
- **Bookmark & Tab Organization (`CR-07`):** Drag-and-drop reordering across Favorites, bookmark folders (with drop-position indicator), and Today tabs, plus custom folder icons/colors and inline rename.

#### Developer Ergonomics, Performance & Packaging
- **Memory & CPU Engine (`CR-18`):** `backgroundThrottling`, `process-per-site`, bounded disk cache, configurable `autoSleepMinutes` / `maxActiveTabs` / `archiveHours`, media/meeting sleep protection, and **Tab Bloat Guard** RAM/CPU warning toast.
- **Muscle Memory & OS Integration (`CR-03`, `CR-10`, `CR-13`, `CR-14`):** `⌘1–⌘8` Favorites jump, `⌘9` last tab jump, `⌘⇧T` reopen up to 25 closed tabs per Space, per-domain zoom (`⌘+`/`⌘-`/`⌘0`), `⌘⌥I` DevTools, Print (`⌘P`), Export PDF (`⌘⇧P`), external app protocol prompt, right-click *Search / Copy Image / Save Image / Inspect Element*, and macOS `http`/`https` Default Browser registration (`CR-11`).
- **macOS Packaging (`CR-11`):** `electron-builder` targets for macOS `dmg` and `dir` (`arm64` & `x64`) with `bun run package`, `bun run package:dir`, and `bun run install:mac`.

[0.1.0]: https://github.com/Haslab-dev/enteng-browser/releases/tag/v0.1.0
