import { AppStateSnapshot, HistoryEntry, ImportSourceInfo } from '../shared/types'

declare global {
  interface Window {
    enteng: {
      getState: () => Promise<AppStateSnapshot>
      searchHistory: (query: string) => Promise<HistoryEntry[]>
      detectImportSources: () => Promise<ImportSourceInfo[]>
      runImport: (sourceId: string) => Promise<{
        spacesImported: number
        foldersImported: number
        bookmarksImported: number
        historyImported: number
      }>
      importVaultCSV: () => Promise<{ imported: number }>
      openTab: (url: string) => void
      selectTab: (tabId: string) => void
      toggleSplit: (tabId: string) => void
      closeTab: (tabId: string) => void
      togglePinTab: (tabId: string) => void
      pinActiveToFavorites: () => void
      createSpace: (name: string) => void
      createFolder: (name: string) => void
      navigate: (input: string) => void
      switchSpace: (spaceId: string) => void
      toggleSidebar: () => void
      sleepTab: (tabId: string) => void
      sleepAllIdle: () => void
      bookmarkActive: () => void
      toggleFolder: (folderId: string) => void
      setAutoSleepMinutes: (mins: number) => void
      toggleAdblock: () => void
      back: () => void
      forward: () => void
      reload: () => void
      toggleMute: (tabId?: string) => void
      toggleDevTools: () => void
      findInPage: (query: string, forward: boolean) => void
      stopFindInPage: () => void
      closePeek: () => void
      expandPeek: () => void
      setOverlayOpen: (open: boolean) => void
      onState: (cb: (state: AppStateSnapshot) => void) => void
      onShortcut: (channel: string, cb: (payload?: unknown) => void) => void
    }
  }
}

let state: AppStateSnapshot | null = null
let commandBarOpen = false
let findBarOpen = false
let importOpen = false
let cmdSelectedIndex = 0
let historyMatches: HistoryEntry[] = []
let inlineCreateTarget: 'space' | 'folder' | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const sidebarEl = $<HTMLElement>('sidebar')
const toolbarEl = $<HTMLElement>('toolbar')
const spaceDotEl = $<HTMLElement>('space-dot')
const spaceNameEl = $<HTMLElement>('space-name')
const favoritesGridEl = $<HTMLElement>('favorites-grid')
const foldersListEl = $<HTMLElement>('folders-list')
const tabsListEl = $<HTMLElement>('tabs-list')
const spaceSwitcherEl = $<HTMLElement>('space-switcher')
const ramBarEl = $<HTMLElement>('ram-bar')
const btnAdblockEl = $<HTMLButtonElement>('btn-adblock')
const btnAutoSleepEl = $<HTMLButtonElement>('btn-autosleep')

const inlineCreateBoxEl = $<HTMLElement>('inline-create-box')
const inlineCreateInputEl = $<HTMLInputElement>('inline-create-input')

const miniPlayerEl = $<HTMLElement>('mini-player')
const miniPlayerTitleEl = $<HTMLElement>('mini-player-title')
const miniPlayerMuteEl = $<HTMLButtonElement>('mini-player-mute')

const btnBackEl = $<HTMLButtonElement>('btn-back')
const btnForwardEl = $<HTMLButtonElement>('btn-forward')
const btnReloadEl = $<HTMLButtonElement>('btn-reload')
const btnPinFavEl = $<HTMLButtonElement>('btn-pin-fav')
const btnBookmarkEl = $<HTMLButtonElement>('btn-bookmark')
const btnMuteEl = $<HTMLButtonElement>('btn-mute')
const btnDevToolsEl = $<HTMLButtonElement>('btn-devtools')
const addrFormEl = $<HTMLFormElement>('addr-form')
const addrInputEl = $<HTMLInputElement>('addr-input')

const cmdOverlayEl = $<HTMLElement>('cmd-overlay')
const cmdInputEl = $<HTMLInputElement>('cmd-input')
const cmdResultsEl = $<HTMLElement>('cmd-results')

const importOverlayEl = $<HTMLElement>('import-overlay')
const importSourcesEl = $<HTMLElement>('import-sources')
const vaultStatsEl = $<HTMLElement>('vault-stats')
const importStatusEl = $<HTMLElement>('import-status')

const peekOverlayEl = $<HTMLElement>('peek-overlay')
const peekUrlEl = $<HTMLElement>('peek-url')

const findBarEl = $<HTMLElement>('find-bar')
const findInputEl = $<HTMLInputElement>('find-input')
const toastEl = $<HTMLElement>('toast')
const downloadsBarEl = $<HTMLElement>('downloads-bar')

interface CommandCandidate {
  label: string
  sub: string
  run: () => void
}

function showToast (msg: string): void {
  toastEl.textContent = msg
  toastEl.classList.remove('hidden')
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200)
}

function syncOverlays (): void {
  window.enteng.setOverlayOpen(commandBarOpen || findBarOpen || importOpen)
}

function openCommandBar (): void {
  commandBarOpen = true
  cmdSelectedIndex = 0
  cmdOverlayEl.classList.remove('hidden')
  cmdInputEl.value = ''
  void refreshCommandHistory('')
  syncOverlays()
  cmdInputEl.focus()
}

function closeCommandBar (): void {
  commandBarOpen = false
  cmdOverlayEl.classList.add('hidden')
  syncOverlays()
}

async function refreshCommandHistory (q: string): Promise<void> {
  historyMatches = await window.enteng.searchHistory(q)
  renderCommandResults()
}

function openFindBar (): void {
  findBarOpen = true
  findBarEl.classList.remove('hidden')
  syncOverlays()
  findInputEl.focus()
  findInputEl.select()
}

function closeFindBar (): void {
  findBarOpen = false
  findBarEl.classList.add('hidden')
  window.enteng.stopFindInPage()
  syncOverlays()
}

async function openImportModal (): Promise<void> {
  importOpen = true
  importStatusEl.textContent = ''
  importOverlayEl.classList.remove('hidden')
  syncOverlays()

  const sources = await window.enteng.detectImportSources()
  importSourcesEl.innerHTML = ''
  if (sources.length === 0) {
    importSourcesEl.innerHTML = '<div class="cmd-item-sub">No Arc, Dia, or Chrome profiles detected.</div>'
  } else {
    for (const src of sources) {
      const card = document.createElement('div')
      card.className = 'import-card'
      const flags = [
        src.hasSidebar ? 'Spaces' : '',
        src.hasBookmarks ? 'Bookmarks' : '',
        src.hasHistory ? 'History' : '',
        src.hasPreferences ? 'Prefs' : ''
      ]
        .filter(Boolean)
        .join(' · ')
      card.innerHTML = `<div><strong>${escapeHTML(src.name)}</strong><div class="cmd-item-sub">${escapeHTML(flags)}</div></div>`
      const btn = document.createElement('button')
      btn.className = 'pill-btn'
      btn.textContent = 'Import All'
      btn.onclick = async () => {
        btn.disabled = true
        btn.textContent = 'Importing...'
        const res = await window.enteng.runImport(src.id)
        btn.textContent = 'Done'
        importStatusEl.textContent = `Imported ${res.spacesImported} spaces, ${res.foldersImported} folders, ${res.bookmarksImported} bookmarks, ${res.historyImported} history items.`
      }
      card.appendChild(btn)
      importSourcesEl.appendChild(card)
    }
  }
}

function closeImportModal (): void {
  importOpen = false
  importOverlayEl.classList.add('hidden')
  syncOverlays()
}

function getCommandCandidates (): CommandCandidate[] {
  const q = cmdInputEl.value.trim()
  const lower = q.toLowerCase()
  const items: CommandCandidate[] = []

  if (q) {
    const isUrl = !q.includes(' ') && (q.includes('.') || q.startsWith('http') || q.startsWith('localhost'))
    items.push({
      label: isUrl ? `Open ${q}` : `Search for "${q}"`,
      sub: 'New Tab',
      run: () => window.enteng.openTab(q)
    })
  }

  if (state) {
    for (const t of state.tabs) {
      if (!lower || t.title.toLowerCase().includes(lower) || t.url.toLowerCase().includes(lower)) {
        items.push({
          label: `${t.sleeping ? '💤 ' : ''}${t.title || t.url}`,
          sub: t.url,
          run: () => window.enteng.selectTab(t.id)
        })
      }
    }

    for (const f of state.favorites) {
      if (!lower || f.title.toLowerCase().includes(lower) || f.url.toLowerCase().includes(lower)) {
        items.push({
          label: `Favorite: ${f.title}`,
          sub: f.url,
          run: () => window.enteng.openTab(f.url)
        })
      }
    }
  }

  for (const h of historyMatches) {
    if (!items.some((x) => x.sub === h.url)) {
      items.push({
        label: `History: ${h.title || h.url}`,
        sub: h.url,
        run: () => window.enteng.openTab(h.url)
      })
    }
  }

  if (!lower || 'sleep'.includes(lower)) {
    items.push({
      label: 'Action: Sleep All Idle Tabs',
      sub: 'Free RAM from background tabs',
      run: () => window.enteng.sleepAllIdle()
    })
  }

  if (!lower || 'import'.includes(lower) || 'arc'.includes(lower)) {
    items.push({
      label: 'Action: Open Arc / Dia / Chrome Migration',
      sub: 'Import Spaces, Bookmarks, History & Passwords',
      run: () => void openImportModal()
    })
  }

  return items.slice(0, 14)
}

function renderCommandResults (): void {
  const candidates = getCommandCandidates()
  if (cmdSelectedIndex >= candidates.length) cmdSelectedIndex = 0
  cmdResultsEl.innerHTML = ''

  candidates.forEach((item, idx) => {
    const btn = document.createElement('button')
    btn.className = `cmd-item${idx === cmdSelectedIndex ? ' selected' : ''}`
    btn.innerHTML = `<span>${escapeHTML(item.label)}</span><span class="cmd-item-sub">${escapeHTML(item.sub)}</span>`
    btn.onclick = () => {
      closeCommandBar()
      item.run()
    }
    cmdResultsEl.appendChild(btn)
  })
}

function render (s: AppStateSnapshot): void {
  state = s
  const activeSpace = s.spaces.find((sp) => sp.id === s.activeSpaceId) || s.spaces[0]
  const activeTab = s.tabs.find((t) => t.id === s.activeTabId)

  sidebarEl.classList.toggle('hidden', !s.settings.sidebarVisible)
  toolbarEl.classList.toggle('with-traffic-lights', !s.settings.sidebarVisible)

  if (activeSpace) {
    spaceDotEl.style.background = activeSpace.accent
    spaceNameEl.textContent = activeSpace.name
  }

  // Favorites Grid
  favoritesGridEl.innerHTML = ''
  for (const fav of s.favorites) {
    const tile = document.createElement('button')
    tile.className = 'fav-tile'
    tile.title = fav.url
    tile.innerHTML = `<span class="fav-badge">${escapeHTML(fav.badge)}</span><span class="fav-title">${escapeHTML(fav.title)}</span>`
    tile.onclick = () => window.enteng.openTab(fav.url)
    favoritesGridEl.appendChild(tile)
  }

  // Bookmark Folders
  foldersListEl.innerHTML = ''
  const spaceFolders = s.folders.filter((f) => f.spaceId === s.activeSpaceId || f.spaceId === 'work')
  for (const fld of spaceFolders) {
    const hdr = document.createElement('button')
    hdr.className = 'folder-hdr'
    hdr.innerHTML = `<span>${fld.expanded ? '▾' : '▸'}</span><span style="flex:1">${escapeHTML(fld.name)}</span><span class="tab-tag">${fld.items.length}</span>`
    hdr.onclick = () => window.enteng.toggleFolder(fld.id)
    foldersListEl.appendChild(hdr)

    if (fld.expanded) {
      for (const bm of fld.items) {
        const row = document.createElement('button')
        row.className = 'bm-row'
        row.title = bm.url
        row.innerHTML = `<span class="bm-badge">${escapeHTML(bm.badge)}</span><span class="tab-title">${escapeHTML(bm.title)}</span>`
        row.onclick = () => window.enteng.openTab(bm.url)
        foldersListEl.appendChild(row)
      }
    }
  }

  // Today Tabs for active Space
  tabsListEl.innerHTML = ''
  const spaceTabs = s.tabs.filter((t) => t.spaceId === s.activeSpaceId)
  for (const tab of spaceTabs) {
    const isSplit = tab.id === s.splitTabId
    const row = document.createElement('div')
    row.className = `tab-row${tab.id === s.activeTabId ? ' active' : ''}${isSplit ? ' split' : ''}${tab.sleeping ? ' sleeping' : ''}${tab.loading ? ' loading' : ''}`
    row.onclick = () => window.enteng.selectTab(tab.id)

    const dot = document.createElement('span')
    dot.className = 'tab-dot'

    const title = document.createElement('span')
    title.className = 'tab-title'
    title.textContent = `${tab.pinned ? '📌 ' : ''}${tab.audible && !tab.muted ? '♪ ' : ''}${tab.title || tab.url}`

    row.appendChild(dot)
    row.appendChild(title)

    if (tab.sleeping) {
      const tag = document.createElement('span')
      tag.className = 'tab-tag'
      tag.textContent = 'zzz'
      row.appendChild(tag)
    } else if (tab.protectedReason) {
      const tag = document.createElement('span')
      tag.className = 'tab-tag'
      tag.textContent = tab.protectedReason
      row.appendChild(tag)
    }

    const actions = document.createElement('div')
    actions.className = 'tab-actions'

    const pinBtn = document.createElement('button')
    pinBtn.className = 'tab-mini-btn'
    pinBtn.textContent = '📌'
    pinBtn.title = tab.pinned ? 'Unpin tab' : 'Pin tab (Cmd+W resets URL)'
    pinBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.togglePinTab(tab.id)
    }
    actions.appendChild(pinBtn)

    if (tab.id !== s.activeTabId && s.activeTabId) {
      const splitBtn = document.createElement('button')
      splitBtn.className = 'tab-mini-btn'
      splitBtn.textContent = '◫'
      splitBtn.title = isSplit ? 'Close Split View' : 'Open in Split View'
      splitBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.toggleSplit(tab.id)
      }
      actions.appendChild(splitBtn)
    }

    if (!tab.sleeping && tab.id !== s.activeTabId && !isSplit) {
      const sleepBtn = document.createElement('button')
      sleepBtn.className = 'tab-mini-btn'
      sleepBtn.textContent = '☾'
      sleepBtn.title = 'Sleep tab'
      sleepBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.sleepTab(tab.id)
      }
      actions.appendChild(sleepBtn)
    }

    const closeBtn = document.createElement('button')
    closeBtn.className = 'tab-mini-btn'
    closeBtn.textContent = '×'
    closeBtn.title = 'Close tab'
    closeBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.closeTab(tab.id)
    }
    actions.appendChild(closeBtn)

    row.appendChild(actions)
    tabsListEl.appendChild(row)
  }

  // Mini-Player for active call/audio
  if (s.miniPlayerTab) {
    const mp = s.miniPlayerTab
    miniPlayerEl.classList.remove('hidden')
    miniPlayerTitleEl.textContent = mp.title || mp.url
    miniPlayerMuteEl.textContent = mp.muted ? '🔇' : '🔊'
    $<HTMLElement>('mini-player-jump').onclick = () => window.enteng.selectTab(mp.id)
    miniPlayerMuteEl.onclick = () => window.enteng.toggleMute(mp.id)
  } else {
    miniPlayerEl.classList.add('hidden')
  }

  // Space Switcher
  spaceSwitcherEl.innerHTML = ''
  for (const sp of s.spaces) {
    const btn = document.createElement('button')
    btn.className = `space-pill${sp.id === s.activeSpaceId ? ' active' : ''}`
    btn.innerHTML = `<span class="dot" style="background:${sp.accent}"></span>${sp.id === s.activeSpaceId ? escapeHTML(sp.name) : ''}`
    btn.title = sp.name
    btn.onclick = () => window.enteng.switchSpace(sp.id)
    spaceSwitcherEl.appendChild(btn)
  }

  // Footer controls & RAM stats
  btnAdblockEl.textContent = s.settings.adblockEnabled ? 'Shield:ON' : 'Shield:OFF'
  btnAdblockEl.classList.toggle('on', s.settings.adblockEnabled)
  btnAutoSleepEl.textContent = s.settings.autoSleepMinutes > 0 ? `${s.settings.autoSleepMinutes}m` : 'Off'
  ramBarEl.textContent = `${s.memory.activeTabs} active · ${s.memory.sleepingTabs} zzz · ${s.memory.totalMemoryMB} MB`
  vaultStatsEl.textContent = `${s.vaultCount} saved credential(s) · ${s.historyCount} history URL(s)`

  // Peek overlay
  if (s.peekUrl) {
    peekUrlEl.textContent = s.peekUrl
    peekOverlayEl.classList.remove('hidden')
  } else {
    peekOverlayEl.classList.add('hidden')
  }

  // Toolbar state
  btnBackEl.disabled = !activeTab || !activeTab.canGoBack
  btnForwardEl.disabled = !activeTab || !activeTab.canGoForward
  btnReloadEl.disabled = !activeTab
  btnReloadEl.textContent = activeTab?.loading ? '✕' : '↻'
  btnPinFavEl.disabled = !activeTab
  btnBookmarkEl.disabled = !activeTab
  btnMuteEl.disabled = !activeTab
  btnMuteEl.textContent = activeTab?.muted ? '🔇' : '🔊'
  btnDevToolsEl.disabled = !activeTab

  if (document.activeElement !== addrInputEl) {
    addrInputEl.value = activeTab?.url || ''
  }

  // Downloads indicator
  if (s.downloads.length > 0) {
    const latest = s.downloads[s.downloads.length - 1]
    downloadsBarEl.textContent = `${latest.filename}: ${latest.state}`
    downloadsBarEl.classList.remove('hidden')
  } else {
    downloadsBarEl.classList.add('hidden')
  }
}

function escapeHTML (str: string): string {
  return str.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch))
}

function openInlineCreate (target: 'space' | 'folder'): void {
  inlineCreateTarget = target
  inlineCreateInputEl.placeholder = target === 'space' ? 'New Space name...' : 'New Folder name...'
  inlineCreateInputEl.value = ''
  inlineCreateBoxEl.classList.remove('hidden')
  inlineCreateInputEl.focus()
}

function submitInlineCreate (): void {
  const val = inlineCreateInputEl.value.trim()
  if (val && inlineCreateTarget === 'space') {
    window.enteng.createSpace(val)
  } else if (val && inlineCreateTarget === 'folder') {
    window.enteng.createFolder(val)
  }
  inlineCreateTarget = null
  inlineCreateBoxEl.classList.add('hidden')
}

// Event bindings
$('btn-sidebar').onclick = () => window.enteng.toggleSidebar()
$('btn-sleep-all').onclick = () => window.enteng.sleepAllIdle()
$('btn-import').onclick = () => void openImportModal()
$('import-close').onclick = () => closeImportModal()
$('btn-import-csv').onclick = async () => {
  const res = await window.enteng.importVaultCSV()
  if (res.imported > 0) {
    importStatusEl.textContent = `Imported ${res.imported} credential(s) into Keychain Vault.`
  }
}
$('btn-new-tab').onclick = () => openCommandBar()
$('btn-add-folder').onclick = () => openInlineCreate('folder')
$('btn-add-space').onclick = () => openInlineCreate('space')
$('inline-create-ok').onclick = () => submitInlineCreate()
inlineCreateInputEl.onkeydown = (e) => {
  if (e.key === 'Enter') submitInlineCreate()
  else if (e.key === 'Escape') {
    inlineCreateTarget = null
    inlineCreateBoxEl.classList.add('hidden')
  }
}

$('peek-close').onclick = () => window.enteng.closePeek()
$('peek-expand').onclick = () => window.enteng.expandPeek()
peekOverlayEl.onclick = (e) => {
  if (e.target === peekOverlayEl) window.enteng.closePeek()
}

btnBackEl.onclick = () => window.enteng.back()
btnForwardEl.onclick = () => window.enteng.forward()
btnReloadEl.onclick = () => window.enteng.reload()
btnPinFavEl.onclick = () => {
  window.enteng.pinActiveToFavorites()
  showToast('Pinned to Favorites')
}
btnBookmarkEl.onclick = () => {
  window.enteng.bookmarkActive()
  showToast('Bookmarked to folder')
}
btnMuteEl.onclick = () => window.enteng.toggleMute()
btnDevToolsEl.onclick = () => window.enteng.toggleDevTools()
btnAdblockEl.onclick = () => window.enteng.toggleAdblock()
btnAutoSleepEl.onclick = () => {
  const cycle = [1, 3, 5, 0]
  const cur = state?.settings.autoSleepMinutes ?? 3
  const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length]
  window.enteng.setAutoSleepMinutes(next)
  showToast(next > 0 ? `Auto-Sleep set to ${next} min` : 'Auto-Sleep disabled')
}

addrFormEl.onsubmit = (e) => {
  e.preventDefault()
  const val = addrInputEl.value.trim()
  if (val) window.enteng.navigate(val)
  addrInputEl.blur()
}

cmdOverlayEl.onclick = (e) => {
  if (e.target === cmdOverlayEl) closeCommandBar()
}
importOverlayEl.onclick = (e) => {
  if (e.target === importOverlayEl) closeImportModal()
}

cmdInputEl.oninput = () => {
  cmdSelectedIndex = 0
  void refreshCommandHistory(cmdInputEl.value.trim())
}

cmdInputEl.onkeydown = (e) => {
  const candidates = getCommandCandidates()
  if (e.key === 'Escape') {
    closeCommandBar()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (candidates.length > 0) {
      cmdSelectedIndex = (cmdSelectedIndex + 1) % candidates.length
      renderCommandResults()
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (candidates.length > 0) {
      cmdSelectedIndex = (cmdSelectedIndex - 1 + candidates.length) % candidates.length
      renderCommandResults()
    }
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const chosen = candidates[cmdSelectedIndex]
    if (chosen) {
      closeCommandBar()
      chosen.run()
    }
  }
}

findInputEl.oninput = () => {
  window.enteng.findInPage(findInputEl.value, true)
}
findInputEl.onkeydown = (e) => {
  if (e.key === 'Escape') closeFindBar()
  else if (e.key === 'Enter') window.enteng.findInPage(findInputEl.value, !e.shiftKey)
}
$('find-next').onclick = () => window.enteng.findInPage(findInputEl.value, true)
$('find-prev').onclick = () => window.enteng.findInPage(findInputEl.value, false)
$('find-close').onclick = () => closeFindBar()

// Shortcuts from Main Menu
window.enteng.onShortcut('shortcut:commandBar', () => openCommandBar())
window.enteng.onShortcut('shortcut:addressBar', () => {
  addrInputEl.focus()
  addrInputEl.select()
})
window.enteng.onShortcut('shortcut:closeActiveTab', () => {
  if (state?.peekUrl) {
    window.enteng.closePeek()
    return
  }
  if (state?.activeTabId) window.enteng.closeTab(state.activeTabId)
})
window.enteng.onShortcut('shortcut:find', () => openFindBar())
window.enteng.onShortcut('shortcut:reload', () => window.enteng.reload())
window.enteng.onShortcut('shortcut:devtools', () => window.enteng.toggleDevTools())
window.enteng.onShortcut('shortcut:toast', (msg) => {
  if (typeof msg === 'string') showToast(msg)
})

window.enteng.onState((s) => render(s))
void window.enteng.getState().then((s) => render(s))
