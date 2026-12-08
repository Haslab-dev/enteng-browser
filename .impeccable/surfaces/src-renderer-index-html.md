---
version: 1
slug: "src-renderer-index-html"
primary_target: "src/renderer/index.html"
related_targets: ["src/renderer/styles.css","src/renderer/app.ts","src/renderer/icons.ts","src/main/viewManager.ts"]
---

# Surface Brief: Enteng Browser Shell

- **Scope & Mode:** `src/renderer/index.html` (plus `styles.css`, `app.ts`, `icons.ts`, and synchronized layout bounds in `src/main/viewManager.ts`). Mode: **Operate**.
- **Audience & Job:** macOS developers and knowledge workers juggling multiple Spaces, pinned apps, folders, split views, and memory-managed tabs daily.
- **Constraints:** Preserve all existing IPC APIs, Space isolation, auto-sleep tab engine, Keychain Password Vault, Ghostery adblocker, Peek, Command Bar, and Downloads shelf. No fabricated AI chat or cloud sync claims.

## Direction contract

- **THESIS:** Enteng transforms from a generic dark Electron wrapper into a tactile, spatial macOS browser shell modeled on the user-pinned Arc/Dia grammar—where quiet dark graphite chrome frames live rounded `WebContentsView`s, 3-column pinned app tiles offer instant hover previews, and Split View splits the top toolbar into independent per-pane headers. It refuses crowded horizontal browser tab bars and heavy nested card borders.
- **OWN-WORLD:** Deep graphite window shell (`#1a1b1f` sidebar / `#1e1f23` outer frame with optional Space accent tint), elevated neutral tiles (`rgba(255,255,255,0.065)`), crisp 1px hairlines (`rgba(255,255,255,0.08)`), restrained semantic status dots (emerald live, lavender sleeping, blue loading), Dia-inspired green (`#4ea845`) active navigation/toggle accents inside Settings, `-apple-system` / `SF Pro Text` tabular typography, and `setBorderRadius(10)` rounded live viewports.
- **STORY:** On launch, the user immediately sees their Space identity, a tactile 3-column grid of favorite web apps, clean collapsible folders, Today tabs with clear active/sleeping distinction, and a serene `domain / Title` top bar—with instant access to Split View pane controls, built-in History (`enteng://history`), and a macOS-grade Settings dialog.
- **FIRST VIEWPORT:** Left `252px` sidebar (traffic-light inset header with Space dot/name & switcher, 3-column Favorites grid with delayed hover preview card, minimal Folders tree + `+ New Tab` + Today tabs, subtle Mini-Player, footer with Settings/History icons, Space dots, and RAM/Sleep pill) beside a full-height main region containing a `38px` unified (or split dual-pane) toolbar and a `10px`-rounded live viewport frame (or clean command-first New Tab / History canvas).
- **FORM:** Pinned Arc/Dia spatial browser shell (user-pinned reference screenshots overriding candidate index 3 of grounded list; seed key `8809f82b`; raised with disciplined spacing rhythm, crisp tabular RAM/time numerals, and per-pane split headers).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
