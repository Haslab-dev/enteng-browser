# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

[inferred] macOS power users, developers, and knowledge workers (especially on 8 GB RAM Macs) who juggle many workstreams, cloud consoles, docs, and calls simultaneously and want Arc/Dia-level organization without Chromium memory bloat.

## Product Purpose

Enteng is a lightweight, Arc- and Dia-inspired macOS desktop browser built on Electron (`BaseWindow` + `WebContentsView`) with aggressive memory management, Space-isolated sessions, a macOS Keychain-backed Password Vault, Ghostery adblocking, Split View, Peek, and Arc/Dia/Chrome profile migration.

## Positioning

Combines full Chromium web compatibility (`process-per-site`) and Arc/Dia spatial ergonomics (Spaces, 3-column Favorites, Bookmark Folders, Split View, Peek, Command Bar) with aggressive idle-tab sleeping (`WebContentsView` destruction + scroll/URL preservation) and local-first privacy—without heavy background sync or bloated multi-gigabyte overhead.

## Operating Context

- Desktop macOS window (`titleBarStyle: 'hiddenInset'`, macOS traffic lights inset at top-left).
- Keyboard-centric daily workflow: `⌘T` Command Bar, `⌘S` Toggle Sidebar, `⌘L` Address Bar, `⌘F` Find in Page, `⌘,` Settings, `⌘⇧S` Sleep Idle Tabs, `⌘⇧T` Reopen Closed Tab, `⌘⇧C` Copy URL, `Shift+Click` Peek.
- Multi-Space isolation: Work, Personal, Research (and user-created Spaces), each backed by an isolated Electron session partition (`persist:space-*`).
- Migration from Arc, Dia, and Chrome (Spaces, bookmarks HTML, history, search engine, passwords CSV).

## Capabilities and Constraints

- **Architecture Constraint:** Browser chrome renders in `uiView` (`src/renderer/index.html`, `styles.css`, `app.ts`) while web pages render in separate native `WebContentsView`s positioned by `BrowserManager.layoutViews()` (`src/main/viewManager.ts`). Any toolbar height, sidebar width, split-view divider/header, or inset changes must stay synchronized between main process bounds and renderer CSS.
- **Preserved Features:** All existing IPC actions in `src/preload/uiPreload.ts`, Space switching & creation, 3-column/grid Favorites + drag-and-drop reordering, collapsible Folders with context menus/inline rename/color/icon accents, Today tabs with drag-to-split/folder/favorites, auto-sleep + protected tab detection (audio, mic/cam, Meet/Teams), Mini-Player, Peek, Find bar, Downloads bar, Password Vault CRUD + auto-save prompt, and Arc/Dia/Chrome importer.
- **Revamp Scope:** [inferred] Redesign the browser shell, sidebar, toolbar, Split View headers, Command Bar, Settings modal, and built-in History/Tab-layout UX to match the visual craft and interaction model of the user's attached Dia Browser screenshots—without fabricating non-existent AI chat or cloud sync backends.

## Brand Commitments

- **Product Name:** Enteng (`com.hasdev.enteng`), using existing app icons (`assets/icon.png`, `assets/icon.icns`).
- **Pinned Aesthetic Reference:** The user explicitly requested an **Arc / Dia Browser** revamp and supplied 5 Dia Browser reference screenshots covering main browsing, hover card preview, Split View, `dia://history/`, and Settings (`Tabs` and `Privacy` panes).

## Evidence on Hand

- Source code: `package.json`, `src/main/index.ts`, `src/main/viewManager.ts`, `src/main/store.ts`, `src/preload/uiPreload.ts`, `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.ts`, `src/renderer/icons.ts`, `src/shared/types.ts`.
- Reference screenshots: `.forge/attachments/Screenshot 2026-12-08 at 22.01.18.png`, `22.01.38.png`, `22.02.17.png`, `22.02.34.png`, `22.03.05.png`.
- **Absences (do not fabricate):** No AI LLM chat backend or cloud account sync server exists in the codebase; all persistence is local (`enteng-state.json`, history store, macOS Keychain vault).

## Product Principles

1. **Content leads, chrome recedes:** Thin, unified window framing and quiet surface contrast keep focus on the active webpage or split panes.
2. **Spatial permanence over tab sprawl:** Favorites tiles, Space-scoped folders, and Today tabs establish clear temporal and functional hierarchy.
3. **Visible, frictionless memory discipline:** Active, sleeping, and protected (audio/meeting) states remain immediately legible without clutter.
4. **Native macOS restraint:** Crisp system typography, consistent iconography, disciplined elevation, and purposeful 150–250 ms state transitions.
