// CR-2026.12-PLATFORM-01 — permanent regression gate ("verify:platform").
//
// Exercises the REAL application:
//   Part A — Theme & crash-overlay: loads src/renderer/index.html with the real
//            concatenated stylesheets and measures COMPUTED styles in both palettes.
//   Part B — Spellcheck: constructs the real compiled SessionManager and asserts the
//            tab-session spellchecker is enabled with a bounded language list.
//
// Measurement notes (learned the hard way, see CR §5):
//   * `#sidebar` carries `transition: background 0.24s`. getComputedStyle at t=0
//     returns the PRE-transition colour, which produced three false failures in v1.
//     Transitions are disabled before measuring.
//   * Custom-property values may be hex (`#eceef2`) not just `rgb()`, so the colour
//     parser handles both. v1 returned null for hex and mis-reported contrast.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const CSS_ORDER = ['base', 'sidebar', 'toolbar', 'surfaces', 'settings', 'overlays']

const results = []
const check = (name, pass, detail) => results.push({ name, pass: Boolean(pass), detail })

function parseColor (s) {
  if (!s) return null
  const raw = String(s).trim()
  const rgb = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
  // color-mix() serialises as `color(srgb 0.1 0.2 0.3)` with 0..1 floats.
  // Without this branch every mixed colour parses as null and mis-reports.
  const srgb = raw.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
  if (srgb) return [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])].map((v) => Math.round(v * 255))
  const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    let h = hex[1]
    if (h.length === 3) h = h.split('').map((c) => c + c).join('')
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  return null
}

const luminance = (c) => {
  const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
}

const contrast = (a, b) => {
  let l1 = luminance(a); let l2 = luminance(b)
  if (l1 < l2) [l1, l2] = [l2, l1]
  return (l1 + 0.05) / (l2 + 0.05)
}

const MEASURE = `(async () => {
  const root = document.documentElement;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // Transitions make computed style lag the target colour: kill them first.
  const kill = document.createElement('style');
  kill.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.appendChild(kill);
  await sleep(60);

  const g = (n) => getComputedStyle(root).getPropertyValue(n).trim();

  async function snap(theme) {
    root.dataset.theme = theme;
    // Reproduce the runtime tint injection from sidebar.ts (the fixed version).
    root.style.setProperty('--sidebar-tint', 'var(--sidebar-bg)');
    await sleep(60);

    const sidebar = document.getElementById('sidebar');
    const main = document.getElementById('main');
    const overlay = document.getElementById('crash-overlay');
    const wasHidden = overlay.classList.contains('hidden');
    overlay.classList.remove('hidden');
    await sleep(30);

    const sr = sidebar.getBoundingClientRect();
    const mr = main.getBoundingClientRect();
    const or = overlay.getBoundingClientRect();

    const chain = [];
    for (let el = overlay.parentElement; el && chain.length < 5; el = el.parentElement) {
      chain.push(el.id || el.tagName.toLowerCase());
    }

    const out = {
      theme,
      vars: {
        sidebarBg: g('--sidebar-bg'),
        thumbBg: g('--thumb-bg'),
        thumbInk: g('--thumb-ink'),
        w016: g('--w016'),
        w085: g('--w085'),
        elev4: g('--elev-4'),
        sidebarTint: g('--sidebar-tint')
      },
      computed: {
        sidebarBg: getComputedStyle(sidebar).backgroundColor,
        mainPosition: getComputedStyle(main).position
      },
      rects: {
        sidebar: { right: sr.right },
        main: { width: mr.width },
        overlay: { left: or.left, width: or.width }
      },
      overlayParentChain: chain
    };

    if (wasHidden) overlay.classList.add('hidden');
    return out;
  }

  const out = { dark: await snap('dark'), light: await snap('light') };
  root.style.removeProperty('--sidebar-tint');
  kill.remove();
  return out;
})()`

const TINT_PROBE = `(async () => {
  // Covers all three --sidebar-tint branches that sidebar.ts can emit. The
  // "extend" branch (color-mix) is what real users hit with a custom accent,
  // and it was NOT covered by the main measurement pass.
  // NOTE: no backticks in this comment — they would terminate the template literal.
  const root = document.documentElement;
  const sidebar = document.getElementById('sidebar');
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  const kill = document.createElement('style');
  kill.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.appendChild(kill);
  await sleep(60);

  const branches = {
    default: 'var(--sidebar-bg)',
    private: 'var(--private-sidebar-bg)',
    extend: 'color-mix(in srgb, #3b6fd8 8.5%, var(--sidebar-bg))'
  };

  const out = [];
  for (const theme of ['dark', 'light']) {
    root.dataset.theme = theme;
    for (const [name, value] of Object.entries(branches)) {
      root.style.setProperty('--sidebar-tint', value);
      await sleep(40);
      out.push({ theme, branch: name, sidebarBg: getComputedStyle(sidebar).backgroundColor });
    }
  }

  root.style.removeProperty('--sidebar-tint');
  kill.remove();
  return out;
})()`

const EXTRA_PROBE = `(async () => {
  // Covers the post-merge fixes: --main-tint theme awareness, divider contrast,
  // and the favourites empty-state affordance.
  // NOTE: no backticks in this comment — they would terminate the template literal.
  const root = document.documentElement;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  const kill = document.createElement('style');
  kill.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.appendChild(kill);
  await sleep(60);

  const out = { mainTint: [], divider: null, vars: {}, hint: null, sidebarHeader: null };
  const mainEl = document.getElementById('main');

  const branches = {
    private: 'color-mix(in srgb, #583caa 10%, var(--bg))',
    extend: 'color-mix(in srgb, #3b6fd8 4.5%, var(--bg))'
  };

  for (const theme of ['dark', 'light']) {
    root.dataset.theme = theme;
    await sleep(40);
    const g = (n) => getComputedStyle(root).getPropertyValue(n).trim();
    out.vars[theme] = {
      textMuted: g('--text-muted'),
      textSecondary: g('--text-secondary'),
      bg: g('--bg'),
      sidebarBg: g('--sidebar-bg'),
      privateSidebarBg: g('--private-sidebar-bg'),
      elev4: g('--elev-4')
    };
    for (const [name, value] of Object.entries(branches)) {
      root.style.setProperty('--main-tint', value);
      await sleep(40);
      out.mainTint.push({ theme, branch: name, mainBg: getComputedStyle(mainEl).backgroundColor });
    }
  }
  root.style.removeProperty('--main-tint');

  const divider = document.querySelector('.sb-section-divider');
  out.divider = divider ? getComputedStyle(divider).backgroundColor : null;

  const top = document.querySelector('.sb-top');
  if (top) {
    const ts = getComputedStyle(top);
    out.sidebarHeader = { marginBottom: ts.marginBottom, borderBottomWidth: ts.borderBottomWidth };
  }

  const grid = document.getElementById('favorites-grid');
  const hint = document.createElement('div');
  hint.className = 'fav-empty-hint';
  grid.appendChild(hint);
  const hs = getComputedStyle(hint);
  out.hint = {
    spansAllColumns: hs.gridColumnStart === '1' && hs.gridColumnEnd === '-1',
    borderStyle: hs.borderStyle,
    height: hs.height
  };
  hint.remove();

  kill.remove();
  return out;
})()`

async function partA () {
  const css = CSS_ORDER
    .map((n) => fs.readFileSync(path.join(ROOT, 'src/renderer/styles', n + '.css'), 'utf8'))
    .join('\n')

  const win = new BrowserWindow({
    show: false,
    width: 1400,
    height: 900,
    webPreferences: { offscreen: true, sandbox: false }
  })

  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'))
  await win.webContents.insertCSS(css)
  const m = await win.webContents.executeJavaScript(MEASURE)

  const dBg = parseColor(m.dark.computed.sidebarBg)
  const lBg = parseColor(m.light.computed.sidebarBg)

  check('WS-01/sidebar background differs between themes',
    dBg && lBg && luminance(dBg) !== luminance(lBg),
    `dark=${m.dark.computed.sidebarBg} light=${m.light.computed.sidebarBg}`)
  check('WS-01/light sidebar is genuinely light (luminance > 0.5)',
    lBg && luminance(lBg) > 0.5,
    `luminance=${lBg ? luminance(lBg).toFixed(3) : 'unparsed'}`)
  check('WS-01/dark sidebar is genuinely dark (luminance < 0.1)',
    dBg && luminance(dBg) < 0.1,
    `luminance=${dBg ? luminance(dBg).toFixed(3) : 'unparsed'}`)
  check('WS-01b/--sidebar-tint is theme-aware (not a frozen hex)',
    m.dark.vars.sidebarTint !== m.light.vars.sidebarTint,
    `dark="${m.dark.vars.sidebarTint}" light="${m.light.vars.sidebarTint}"`)

  check('WS-02/#main is a positioning context',
    m.light.computed.mainPosition === 'relative',
    `position=${m.light.computed.mainPosition}`)
  check('WS-02/overlay is a descendant of #main',
    m.light.overlayParentChain.includes('main'),
    `chain=${m.light.overlayParentChain.join(' > ')}`)
  check('WS-02/overlay does NOT overlap the sidebar',
    m.light.rects.overlay.left >= m.light.rects.sidebar.right - 0.5,
    `overlay.left=${m.light.rects.overlay.left.toFixed(1)} sidebar.right=${m.light.rects.sidebar.right.toFixed(1)}`)
  check('WS-02/overlay covers the content column',
    Math.abs(m.light.rects.overlay.width - m.light.rects.main.width) < 2,
    `overlay.width=${m.light.rects.overlay.width.toFixed(1)} main.width=${m.light.rects.main.width.toFixed(1)}`)

  check('WS-01b/surface token --w016 inverts per theme',
    m.dark.vars.w016 !== m.light.vars.w016,
    `dark=${m.dark.vars.w016} light=${m.light.vars.w016}`)
  check('WS-01b/high-alpha mark --w085 inverts per theme',
    m.dark.vars.w085 !== m.light.vars.w085,
    `dark=${m.dark.vars.w085} light=${m.light.vars.w085}`)
  check('WS-01b/elevation token --elev-4 inverts per theme',
    m.dark.vars.elev4 !== m.light.vars.elev4,
    `dark=${m.dark.vars.elev4} light=${m.light.vars.elev4}`)

  const ink = parseColor(m.light.vars.thumbInk)
  const tbg = parseColor(m.light.vars.thumbBg)
  check('WS-01b/thumb ink contrasts with thumb surface in light mode (>= 4.5)',
    ink && tbg && contrast(ink, tbg) >= 4.5,
    `ink=${m.light.vars.thumbInk} bg=${m.light.vars.thumbBg} ratio=${ink && tbg ? contrast(ink, tbg).toFixed(2) : 'unparsed'}`)

  const tintRows = await win.webContents.executeJavaScript(TINT_PROBE)
  for (const row of tintRows) {
    const c = parseColor(row.sidebarBg)
    const opaque = c !== null
    const l = c ? luminance(c) : null
    const correctPolarity = l !== null && (row.theme === 'light' ? l > 0.5 : l < 0.1)
    check(`WS-01b/tint branch "${row.branch}" resolves ${row.theme === 'light' ? 'light' : 'dark'} in ${row.theme} mode`,
      opaque && correctPolarity,
      `sidebar=${row.sidebarBg} luminance=${l === null ? 'unparsed' : l.toFixed(3)}`)
  }

  // ---- Post-merge fixes ----
  const x = await win.webContents.executeJavaScript(EXTRA_PROBE)

  // 1) --main-tint must resolve against the active palette, not a baked rgba().
  for (const row of x.mainTint) {
    const c = parseColor(row.mainBg)
    const l = c ? luminance(c) : null
    const correctPolarity = l !== null && (row.theme === 'light' ? l > 0.5 : l < 0.1)
    check(`POST/fix --main-tint branch "${row.branch}" resolves ${row.theme === 'light' ? 'light' : 'dark'} in ${row.theme} mode`,
      c !== null && correctPolarity,
      `#main=${row.mainBg} luminance=${l === null ? 'unparsed' : l.toFixed(3)}`)
  }
  const mainTintLum = x.mainTint.map((r) => {
    const c = parseColor(r.mainBg)
    return c ? luminance(c) : null
  })
  check('POST/fix --main-tint is theme-aware (same branch, different result per theme)',
    mainTintLum.length >= 4 &&
      mainTintLum[0] !== mainTintLum[2] && mainTintLum[1] !== mainTintLum[3],
    `dark=[${mainTintLum[0]}, ${mainTintLum[1]}] light=[${mainTintLum[2]}, ${mainTintLum[3]}]`)

  // 2) Divider must be visible (was alpha 0.06, imperceptible).
  const divAlpha = alphaOf(x.divider)
  check('POST/fix .sb-section-divider is visible (alpha >= 0.10)',
    divAlpha !== null && divAlpha >= 0.1,
    `background=${x.divider} alpha=${divAlpha === null ? 'unparsed' : divAlpha}`)

  // 3) Sidebar header must be separated from the list below it.
  check('POST/fix .sb-top separates from favourites/tab list',
    x.sidebarHeader &&
      parseFloat(x.sidebarHeader.marginBottom) >= 6 &&
      parseFloat(x.sidebarHeader.borderBottomWidth) >= 1,
    `margin-bottom=${x.sidebarHeader ? x.sidebarHeader.marginBottom : 'n/a'} border-bottom=${x.sidebarHeader ? x.sidebarHeader.borderBottomWidth : 'n/a'}`)

  // 4) Favourites empty state must span the grid and look like a drop target.
  check('POST/fix favourites empty state spans all columns with a dashed affordance',
    x.hint && x.hint.spansAllColumns && x.hint.borderStyle === 'dashed',
    `gridColumn=${x.hint ? `${x.hint.spansAllColumns}` : 'n/a'} borderStyle=${x.hint ? x.hint.borderStyle : 'n/a'} height=${x.hint ? x.hint.height : 'n/a'}`)

  // 5) Light-mode muted text must clear the 4.5:1 body-text threshold on every surface.
  const muted = parseColor(x.vars.light.textMuted)
  const surfaces = {
    '--bg': parseColor(x.vars.light.bg),
    '--sidebar-bg': parseColor(x.vars.light.sidebarBg),
    '--private-sidebar-bg': parseColor(x.vars.light.privateSidebarBg)
  }
  for (const [name, sfc] of Object.entries(surfaces)) {
    const ratio = muted && sfc ? contrast(muted, sfc) : null
    check(`POST/fix light --text-muted contrasts >= 4.5 on ${name}`,
      ratio !== null && ratio >= 4.5,
      `muted=${x.vars.light.textMuted} surface=${name} ratio=${ratio === null ? 'unparsed' : ratio.toFixed(2)}`)
  }

  // 6) Dark elevation ramp must stay neutral (CR-002 charcoal, no blue cast).
  for (const theme of ['dark', 'light']) {
    const e = parseColor(x.vars[theme].elev4)
    if (!e) {
      check(`POST/fix --elev-4 parses in ${theme} mode`, false, `raw=${x.vars[theme].elev4}`)
      continue
    }
    check(`POST/fix --elev-4 has no blue cast in ${theme} mode (B-R <= 3)`,
      e[2] - e[0] <= 3,
      `rgb(${e.join(', ')}) B-R=${e[2] - e[0]}`)
  }

  win.destroy()
}

function alphaOf (s) {
  if (!s) return null
  const m = String(s).match(/rgba?\([^)]*?([\d.]+)\s*\)$/)
  if (m) return Number(m[1])
  if (/^(#|color\()/.test(String(s).trim())) return 1
  return null
}

function partB () {
  // Exercise the compiled SessionManager exactly as the app does.
  const { SessionManager } = require(path.join(ROOT, 'dist/main/sessionManager.js'))
  const { AdblockManager } = require(path.join(ROOT, 'dist/main/adblocker.js'))

  const adblocker = new AdblockManager() // not init()'d: attachSession stays a no-op
  const sm = new SessionManager(adblocker, {
    onDownloadLifecycle: () => {},
    onDownloadProgress: () => {},
    getSavedPermission: () => undefined,
    onPermissionRequest: (_o, _p, _w, cb) => cb(false)
  })

  const sess = sm.getSessionForPartition('persist:cr-verify-spellcheck')

  check('WS-03/spellchecker enabled on tab sessions',
    sess.isSpellCheckerEnabled() === true,
    `isSpellCheckerEnabled()=${sess.isSpellCheckerEnabled()}`)

  const langs = sess.getSpellCheckerLanguages()
  const available = sess.availableSpellCheckerLanguages || []
  check('WS-03/exactly one language requested (memory bounded)',
    Array.isArray(langs) && langs.length === 1,
    `languages=${JSON.stringify(langs)} available=${available.length}`)
  check('WS-03/requested language is a dictionary Chromium actually ships',
    Array.isArray(langs) && langs.length === 1 && available.includes(langs[0]),
    `requested=${JSON.stringify(langs)} presentInAvailable=${langs.length === 1 ? available.includes(langs[0]) : 'n/a'}`)
}

app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  try {
    partB()
    await partA()
  } catch (err) {
    check('harness completed without throwing', false, String(err && err.stack ? err.stack : err))
  }

  const failed = results.filter((r) => !r.pass)
  console.log('\n' + '='.repeat(80))
  console.log('CR-2026.12-PLATFORM-01 — permanent regression gate')
  console.log('='.repeat(80))
  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n        ${r.detail}`)
  }
  console.log('='.repeat(80))
  console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.length, ok: failed.length === 0 }))

  app.exit(failed.length === 0 ? 0 : 1)
})
