# CR-002: Dia Browser UI/Experience Revamp

**Status:** Implemented
**Date:** 2026-12-10
**Depends on:** CR-001 (Arc UX + performance groundwork)
**Goal:** Close the remaining visual-craft gap between Enteng's shell and the user's three Dia Browser reference screenshots (main window, hover preview card, Edit Profile modal), without changing main-process view geometry or fabricating non-existent features (per PRODUCT.md: no fake AI Chat pill, no cloud sync).

---

## 1. Reference → Surface Mapping (evidence: 3 Dia screenshots, 2026-12-10)

| Dia pattern | Enteng surface | Gap found in discovery |
|---|---|---|
| Charcoal near-neutral palette (not blue-tinted) | `base.css` tokens | Current `--bg #1b1c20` / `--sidebar-bg #18191d` are blue-purple tinted; text grays tinted |
| Large icon-only favorites tiles, 3-col, radius ~14 | `sidebar.css` `.fav-tile` | 46px height / 11px radius / 19px icon — too small vs Dia's proportional tiles |
| Folder rows with disclosure chevron + inline expanded items | `.folder-hdr` / `.folder-group` | Structure already matches; polish hover/active states |
| Hover preview card: bold title, gray host, divider, icon action row | `overlays.css` `.fav-preview` + `favorites.ts` | Structure matches (5 actions incl. sleep); polish: radius 14, blur 28, softer border, bigger hit targets |
| Settings as large modal, left icon nav, back/fwd arrows, circle theme swatches, danger footer | `settings.css` + `index.html` (`.settings-modal`, `.snav-item`, `.sarrow-btn`) | Nav/arrows/history already implemented; needs Dia-scale modal styling + circle swatches |
| Monochrome topbar: centered inline host/title, right icon cluster | `toolbar.css` (`.addr-display/.addr-host/.addr-sep/.addr-title`) | Already Dia-style from prior pass; minor contrast polish |

**Deliberately skipped (fabrication guard):** Dia's "Chat" pill (no LLM backend exists), avatar/account cluster, separate-window settings with own traffic lights (Enteng uses in-window overlay — functionally equivalent, lower risk).

## 2. Implemented Changes (CSS-first, zero geometry changes)

1. **`base.css` — Dia palette tokens:** neutral charcoal surfaces (`#1a1a1c` window, `#17171a` sidebar, canvas `#1f1f22`), neutral text ramp (`#f4f4f6` / `#9d9da3` / `#6f6f75`), white-alpha surfaces, `--radius-card: 14px`; focus ring and selection color neutralized to match; scrollbar thumb neutral.
2. **`sidebar.css`:** favorites tiles 46→60px, radius 13, 22px icons, hover lift (`translateY(-1px)`); folder/tab rows keep 32px but gain neutral active pills (`rgba(255,255,255,0.07)`); footer dots enlarged; private mode tint moved to neutral purple-gray.
3. **`overlays.css`:** `.fav-preview` → 14px radius, `blur(28px)` on `rgba(24,24,27,0.92)`, softer 1px border + deeper offset shadow (Dia card depth), action buttons 30px.
4. **`settings.css`:** modal max-width 780px, radius 18, layered shadow; `.snav-item` 34px flat rows with 8px-pill active; section titles small-caps muted; swatches restyled as 20px circles with active ring (matches Dia Theme Color row).
5. **`toolbar.css`:** addr hover pill neutral, `.icon-btn` 28px, security badge colors unchanged (state legibility rule from PRODUCT.md principle 3).

## 3. Constraints honored

- `TOOLBAR_HEIGHT` (38px) and all `layoutViews()` bounds untouched — no main-process sync risk.
- No TS behavior changes in sidebar/favorites beyond none; CR-001 signature-skip unaffected (class-only changes).
- All transitions ≤250ms, exponential ease-out (craft-floor motion rule).

## 4. Verification

- `bun run build` passes (tsc + renderer bundle).
- App relaunches; sidebar tiles/folders, hover preview card, settings modal visually match Dia references.
- No regression of CR-001: overlay spring-in, Space tint cross-fade, tab-action fades still active.
