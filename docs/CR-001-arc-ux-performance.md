# CR-001: Arc-style UX Immersion + Performance Hot-Path Overhaul

**Status:** Implemented
**Date:** 2026-12-10
**Scope:** Main process hot paths, renderer render pipeline, CSS motion/immersion layer
**Goal:** Make Enteng feel like Arc Browser (space-tinted window, smooth overlay motion) while pushing Electron CPU/RAM usage as low as practical.

---

## 1. Audit Findings (evidence-based)

### Main process (perf)

| # | File | Issue | Severity |
|---|------|-------|----------|
| M1 | `viewManager.ts` | `persistAndEmit()` ran `refreshMemoryStats()` (full `app.getAppMetrics()` + per-tab `getOSProcessId()` scan) on **every** favicon/title/audio/nav event, outside the 6s `memTimer` | High |
| M2 | `viewManager.ts` | `emitState()` 16ms throttle → up to 60 full `buildSnapshot()` deep copies/sec during page-load churn (favicon + title + audio events each trigger) | High |
| M3 | `shortcutHandler.ts` | `before-input-event` (fires on **every keystroke in every page**) called `bm.buildSnapshot().peekUrl` — a full snapshot serialization just to read one boolean | High |
| M4 | `contentTools.ts` | `matchSpaceForUrl` compiled a `new RegExp` per rule per navigation, and constructed the same regex **twice** in the wildcard branch | High |
| M5 | `store.ts` | `saveNow()` pretty-printed JSON (`null, 2`) of the entire app state with sync fs — inflates stringify time and file size on every 350ms debounced save | Medium |
| M6 | `faviconCache.ts` | `memCache` is an unbounded Map of base64 data-URL strings retained for process lifetime | Medium |
| M7 | `globalIpc.ts` | `tab:scrollY` fires continuously while scrolling; each event pays `resolveBm` linear window scan + `views` Map scan + `tabs.find` | Medium |
| M8 | `index.ts` | No `renderer-process-limit`; Chromium may spawn unbounded utility/renderers | Low |

### Renderer (perf + Arc-feel)

| # | File | Issue | Severity |
|---|------|-------|----------|
| R1 | `app.ts` + `settings.ts` | `renderSettingsState()` rebuilt 4 lists (spaces, rules, permissions, vault stats) with full `innerHTML=''` + per-row closures on **every state push**, even while the settings modal was hidden | High |
| R2 | `sidebar.ts` | `renderFolders`/`renderTodayTabs`/`renderFavoritesGrid` rebuilt all sidebar DOM on every push → favicon `<img>` re-decode flicker, no way to animate | High |
| R3 | `toolbar.ts` | `btnReloadEl.innerHTML = tablerIcon(...)` etc. re-parsed SVG strings 5–8× per push even when loading/mute state unchanged | Medium |
| R4 | All overlays | Command bar, settings, find bar, downloads drawer, MRU, popovers all opened via bare `.hidden` `display:none` toggle — zero entrance/exit motion (Arc springs these) | High (UX) |
| R5 | Space tint | Tint applied to sidebar only; `#main` canvas stayed constant `#1b1c20` — Arc tints the whole window | Medium (UX) |
| R6 | `sidebar.css` | `.tab-row:hover .tab-actions` used `display:none → flex` (layout thrash per row hover) | Low |

## 2. Implemented Changes

### Phase A — Main-process hot paths

1. **`viewManager.ts`**
   - `persistAndEmit()` no longer calls `refreshMemoryStats()`; memory UI is owned by the 6s `memTimer` + `emitMemoryStats(force)` (`browser:clearCache` still forces refresh explicitly).
   - `emitState()` throttle raised 16ms → 90ms (11 snapshots/sec ceiling).
   - `peekUrl` made public (`peekUrlValue`-style access not needed); `browserTypes.ts` controller interface updated with `readonly peekUrl: string | null`.
2. **`shortcutHandler.ts`** — Escape/Cmd+W now read `bm.peekUrl` directly (zero allocations on the keystroke path).
3. **`contentTools.ts`** — module-level `RegExp` cache keyed by compiled pattern; removed duplicate regex construction; cache is bounded (512 entries, FIFO-evicted) so user-added rules can't grow it forever.
4. **`store.ts`** — compact JSON persistence (no pretty-print).
5. **`faviconCache.ts`** — `memCache` capped at 256 hosts; oldest entries evicted FIFO (Map preserves insertion order).
6. **`globalIpc.ts`** — `tab:scrollY` persistence throttled to ~2Hz per sender (latest value kept in a module Map, flushed by timer); in-memory `tab.scrollY` updates stay immediate for active tab restore semantics.
7. **`index.ts`** — added `renderer-process-limit=8`.

### Phase B — Renderer render gating

1. **`app.ts`** — `renderSettingsState(s)` only runs while `ui.settingsOpen` (settings lists are invisible otherwise; the open path re-renders immediately).
2. **`settings.ts`** — `renderSettingsState()` early-returns when modal closed (defensive).
3. **`sidebar.ts`** — signature-skip for the expensive sidebar region: a cheap string signature over (activeSpaceId, tab id/title/url/loading/sleeping/audible/muted/pinned/protected/favicon per tab, folder ids/names/expanded/item ids+titles, favorites ids, activeTabId, splitTabId, miniPlayer, renaming state). When unchanged, `renderFavoritesGrid` + `renderFolders` + `renderTodayTabs` + `renderTopbarStrip` are skipped entirely. Memory-stat pushes, download progress, permission events no longer rebuild the sidebar.
4. **`toolbar.ts`** — icon swaps guarded by `dataset.icon` check (innerHTML only written when the icon name actually changes).

### Phase C — Arc immersion & motion (CSS-first, zero-TS where possible)

1. **Window-wide Space tint** (`sidebar.ts` + `base.css` + `sidebar.css`): new `--main-tint` variable derived from the Space accent (`hexToRgba(accent, 0.05)`, private = deep purple wash); `#main` background transitions `.35s` so Space switching cross-fades the whole window.
2. **Overlay spring-in** (`overlays.css`): shared `@keyframes pop-in` (opacity 0→1, scale .97→1, translateY −6px→0, 170ms `--ease-out`) applied to `.cmd-modal`, `.settings-modal`, `.preset-modal`, `.find-bar`, `.downloads-drawer`, `.mru-switcher`, `.save-pass-modal`, `.boosts-popover`, `.perm-popover`, `.ssl-popover`, `.space-popover`; `@keyframes fade-in` on `.overlay` backdrops. CSS animations restart on `display:none → block`, so open/close TS code is untouched.
3. **Row hover polish** (`sidebar.css`): `.tab-actions` now fades (opacity + visibility transition) instead of `display` swap — no layout thrash; `.folder-chevron` gets a 180ms transform transition so folder expand rotates smoothly; `.bm-row`/`.tab-row`/`.space-dot-btn` background transitions smoothed.
4. Toolbar structural auto-hide (floating pill) is **explicitly deferred** — it requires coupling `TOOLBAR_HEIGHT`/`layoutViews()` bounds with mouse-tracking in the main process; tracked as follow-up CR-002 to avoid destabilizing view geometry late in this CR.

## 3. Risks & Notes

- Signature-skip must be invalidated on rename flow: `ui.renamingFolderId` is part of the signature key.
- Compact JSON makes `enteng-state.json` diff-unfriendly; acceptable for a machine-written file.
- `renderer-process-limit=8` bounds memory on heavy tab sessions; per-site process isolation (`process-per-site`) unchanged.
- Scroll-throttle keeps the *latest* scrollY; a tab closed mid-window persists its final position on the flush timer or on any subsequent structural `persistAndEmit`.

## 4. Verification Criteria

- `bun run build` (tsc main + renderer bundle) passes with zero errors.
- App relaunches; sidebar updates on navigation, favorites launch, Space switch re-tints both sidebar and canvas.
- Command bar (⌘T), settings (⌘,), find bar (⌘F), MRU (⌃Tab) show spring-in animation.
- RAM readout updates via 6s timer as before; typing in pages triggers no snapshot work.
