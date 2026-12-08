---
name: Enteng Browser
description: Quiet graphite spatial desktop browser shell inspired by Arc and Dia Browser
colors:
  graphite-frame: "#1b1c20"
  obsidian-rail: "#18191d"
  slate-canvas: "#222328"
  surface-subtle: "rgba(255, 255, 255, 0.06)"
  surface-hover: "rgba(255, 255, 255, 0.105)"
  surface-active: "rgba(255, 255, 255, 0.145)"
  border-hairline: "rgba(255, 255, 255, 0.08)"
  text-primary: "#eceef2"
  text-secondary: "#b5b9c5"
  text-muted: "#8f94a3"
  dia-green: "#2c7a26"
  dia-green-hover: "#24661f"
  emerald-live: "#34d399"
  lavender-sleep: "#a78bfa"
  cobalt-loading: "#3b82f6"
  coral-danger: "#f87171"
typography:
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.35
rounded:
  sm: "7px"
  md: "10px"
  lg: "12px"
  xl: "14px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  xl: "22px"
components:
  button-primary:
    backgroundColor: "{colors.dia-green}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "5px 11px"
  button-primary-hover:
    backgroundColor: "{colors.dia-green-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-subtle}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "5px 11px"
  fav-tile:
    backgroundColor: "rgba(255, 255, 255, 0.07)"
    textColor: "{colors.text-primary}"
    rounded: "11px"
    height: "46px"
  settings-nav-active:
    backgroundColor: "{colors.dia-green}"
    textColor: "#ffffff"
    rounded: "8px"
    height: "33px"
---

# Design System: Enteng Browser

## Overview

**Creative North Star: "The Quiet Graphite Frame"**

Enteng treats browser chrome as an unobtrusive architectural frame around live web content. A matte dark graphite sidebar and thin top bar hold spatial permanence—Space identity, a 3-column grid of favorite web apps, collapsible folders, and active/sleeping Today tabs—while live `WebContentsView`s sit inset with rounded corners so pages feel framed rather than clipped against raw window edges.

**Key Characteristics:**
- Tactile 3-column Favorite app tiles (`46px` height, `11px` radius) with delayed hover preview cards.
- Dual-mode tab navigation: classic `252px` left Sidebar or compact `34px` Top bar strip.
- Split View automatically bifurcates the `38px` toolbar into independent left and right pane headers.
- WCAG AA compliant emerald-forest accent (`dia-green`) reserved for active Settings navigation, switches, and primary confirm actions.

## Colors

The palette is restrained dark graphite with Space-tinted neutral surfaces and strict semantic status accents.

### Primary
- **Forest Action Green** (`dia-green` / `dia-green-hover`): Active navigation pills in Settings, macOS-style switch tracks, and primary save/confirm buttons.
- **Emerald Live** (`emerald-live`): Live tab indicators, active call mini-player dot, protected media tags, and active Ghostery adblocker badge.

### Secondary
- **Lavender Sleep** (`lavender-sleep`): Sleeping tab status dots and compact `zzz` badges indicating destroyed `WebContentsView`s.
- **Cobalt Loading** (`cobalt-loading`): Active page-load indicators and split-dropzone highlight.

### Neutral
- **Graphite Frame & Obsidian Rail** (`graphite-frame`, `obsidian-rail`, `slate-canvas`): Layered dark surfaces separating the window chrome from empty/history canvases; tinted subtly by the active Space accent when `extendTint` is enabled.
- **Hairline & Translucent Surfaces** (`surface-subtle`, `surface-hover`, `surface-active`, `border-hairline`): Subtle white-alpha layering for tiles, active pills, and 1px card dividers.
- **Text Hierarchy** (`text-primary`, `text-secondary`, `text-muted`): High-legibility cool off-whites and grays tuned for dark macOS displays.

**The Quiet Chrome Rule.** Saturated greens and semantic accents never appear on inactive tabs, collapsed folders, or decorative chrome; color signals state or primary action only.

## Typography

**UI & Body Font:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif`

- **Title** (600, `15px`, `1.3` line-height, `-0.01em` tracking): Modal headers (`Settings`, `History` brand).
- **Body** (400–500, `13px`, `1.4` line-height): Settings labels, history titles, command bar inputs.
- **Label & Meta** (500, `12px`, `1.35` line-height): Tab titles, folder headers, address bar `host / title`, descriptions, and tabular RAM/timestamp readouts (`font-variant-numeric: tabular-nums`).

## Layout

- **Sidebar Mode (Default):** `252px` left sidebar (with `38px` macOS traffic-light top drag region) beside a flexible main column (`6px` right and bottom insets).
- **Top Bar Mode:** Sidebar collapses; a `34px` top tab strip with traffic-light inset (`74px` left padding) sits above the `38px` toolbar (`72px` total top offset synchronized with `BrowserManager.layoutViews()`).
- **Split View:** Left and right `WebContentsView`s share available viewport width with a `6px` center gutter, paired directly beneath dual `flex: 1` pane headers.

## Elevation & Depth

Surfaces inside the window shell use flat tonal layering and crisp `1px` hairline borders (`border-hairline`) at rest. Offset shadows (`0 16px 38px rgba(0,0,0,0.55)` and `0 24px 60px rgba(0,0,0,0.65)`) are reserved strictly for floating overlays (`fav-preview`, `space-popover`, `cmd-modal`, `settings-modal`) that rise above `WebContentsView`s via transparent `uiView` z-order switching.

## Shapes

- **Live Viewports & Internal Canvases:** `10px` rounded corners (`WebContentsView.setBorderRadius(10)` and `#empty-view` / `#history-view`).
- **Favorites Tiles:** `11px` rounded squares (`46px` height).
- **Modals & Cards:** `12px–14px` corners; small buttons and row highlights use `7px–8px`; switches, search bars, and active History nav pills use `999px` capsule radii.

## Components

- **3-Column Favorites Grid & Hover Preview:** `repeat(3, 1fr)` grid with `7px` gap; `280ms` hover intent opens a floating preview popover anchored below the tile with title, host, and 4 quick actions (Open/Reset, Copy Link, Open in Split, Sleep/Unload).
- **Inline Address Bar:** Displays `host / Title` at rest and expands into a full editable URL input on click or `⌘L`.
- **Dia-style Settings Dialog:** `740px × 520px` two-pane modal with `< >` section history arrows, visual `Top bar` / `Sidebar` thumbnail selectors, macOS pill switches, and segmented auto-sleep controls.
- **Built-in History Surface:** Two-column `All History` / `Most Visited` view with live search, tabular timestamps, per-item deletion, and two-click `Clear browsing data` confirmation.

## Do's and Don'ts

### Do:
- **Do** synchronize any change to toolbar height, top-strip height, sidebar width, or `CONTENT_INSET` between `src/main/viewManager.ts` and `src/renderer/styles.css`.
- **Do** keep `uiView` transparent over live tab viewports (`#app.has-live-tab`) so overlays float cleanly above real webpages.
- **Do** use `font-variant-numeric: tabular-nums` on RAM counters, timestamps, and duration pills.

### Don't:
- **Don't** render functional UI labels below `11px` or place white text on bright green backgrounds below WCAG AA `4.5:1` contrast.
- **Don't** fabricate cloud sync banners or AI chat backends that are not backed by real functionality.
- **Don't** nest heavy bordered boxes inside collapsed sidebar folders.
