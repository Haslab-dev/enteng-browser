import { AppStateSnapshot, HistoryEntry, ImportSourceInfo, VaultDetail, VaultListItem } from '../shared/types'
import { tablerIcon } from './icons'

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
      importBookmarksHTML: () => Promise<{ foldersImported: number; bookmarksImported: number }>
      importVaultCSV: () => Promise<{ imported: number }>
      listVault: (query: string) => Promise<VaultListItem[]>
      getVaultDetail: (id: string) => Promise<VaultDetail | null>
      saveVaultItem: (payload: {
        id: string | null
        origin: string
        username: string
        password: string
        note?: string
      }) => Promise<VaultListItem | null>
      deleteVaultItem: (id: string) => Promise<boolean>
      openTab: (url: string) => void
      openShortcut: (sourceId: string, url: string, title: string) => void
      unloadShortcut: (tabId: string) => void
      selectTab: (tabId: string) => void
      toggleSplit: (tabId: string) => void
      closeTab: (tabId: string) => void
      reopenClosedTab: () => void
      reorderTab: (fromId: string, toId: string) => void
      reorderFavorite: (fromId: string, toId: string) => void
      moveTabToFolder: (tabId: string, folderId: string) => void
      moveTabToFavorites: (tabId: string) => void
      showDownloadInFinder: (id: string) => void
      openDownload: (id: string) => void
      clearDownloads: () => void
      confirmSavePassword: (override?: { origin?: string; username?: string; password?: string }) => void
      dismissSavePassword: () => void
      openSidebarContextMenu: (opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) => void
      openFolderContextMenu: (folderId: string) => void
      renameFolder: (folderId: string, newName: string) => void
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
      copyURL: () => void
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
let settingsOpen = false
let cmdSelectedIndex = 0
let historyMatches: HistoryEntry[] = []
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
const ramTextEl = $<HTMLElement>('ram-text')

const miniPlayerEl = $<HTMLElement>('mini-player')
const miniPlayerTitleEl = $<HTMLElement>('mini-player-title')
const miniPlayerMuteEl = $<HTMLButtonElement>('mini-player-mute')

const btnBackEl = $<HTMLButtonElement>('btn-back')
const btnForwardEl = $<HTMLButtonElement>('btn-forward')
const btnReloadEl = $<HTMLButtonElement>('btn-reload')
const btnPinFavEl = $<HTMLButtonElement>('btn-pin-fav')
const btnBookmarkEl = $<HTMLButtonElement>('btn-bookmark')
const btnCopyUrlEl = $<HTMLButtonElement>('btn-copy-url')
const btnMuteEl = $<HTMLButtonElement>('btn-mute')
const btnDevToolsEl = $<HTMLButtonElement>('btn-devtools')
const addrFormEl = $<HTMLFormElement>('addr-form')
const addrInputEl = $<HTMLInputElement>('addr-input')
const emptySearchFormEl = $<HTMLFormElement>('empty-search-form')
const emptySearchInputEl = $<HTMLInputElement>('empty-search-input')

const cmdOverlayEl = $<HTMLElement>('cmd-overlay')
const cmdInputEl = $<HTMLInputElement>('cmd-input')
const cmdResultsEl = $<HTMLElement>('cmd-results')

const settingsOverlayEl = $<HTMLElement>('settings-overlay')
const settingsTitleEl = $<HTMLElement>('settings-title')
const setAdblockBtn = $<HTMLButtonElement>('set-adblock')
const setAutoSleepBtn = $<HTMLButtonElement>('set-autosleep')
const importSourcesEl = $<HTMLElement>('import-sources')
const importStatusEl = $<HTMLElement>('import-status')
const vaultStatsEl = $<HTMLElement>('vault-stats')
const vaultStatusEl = $<HTMLElement>('vault-status')
const vaultSearchEl = $<HTMLInputElement>('vault-search')
const vaultListEl = $<HTMLElement>('vault-list')
const vaultListViewEl = $<HTMLElement>('vault-list-view')
const vaultDetailViewEl = $<HTMLElement>('vault-detail-view')
const vaultDetailTitleEl = $<HTMLElement>('vault-detail-title')
const vdOriginEl = $<HTMLInputElement>('vd-origin')
const vdUsernameEl = $<HTMLInputElement>('vd-username')
const vdPasswordEl = $<HTMLInputElement>('vd-password')
const vdNoteEl = $<HTMLInputElement>('vd-note')
const vdDeleteBtn = $<HTMLButtonElement>('vd-delete')
const vdTogglePassBtn = $<HTMLButtonElement>('vd-toggle-pass')
let activeVaultEditId: string | null = null

const peekOverlayEl = $<HTMLElement>('peek-overlay')
const peekUrlEl = $<HTMLElement>('peek-url')

const findBarEl = $<HTMLElement>('find-bar')
const findInputEl = $<HTMLInputElement>('find-input')
const toastEl = $<HTMLElement>('toast')
const downloadsBarEl = $<HTMLElement>('downloads-bar')
const splitDropzoneEl = $<HTMLElement>('split-dropzone')
const savePassBannerEl = $<HTMLElement>('save-pass-banner')
const savePassHostEl = $<HTMLElement>('save-pass-host')
const spOriginEl = $<HTMLInputElement>('sp-origin')
const spUsernameEl = $<HTMLInputElement>('sp-username')
const spPasswordEl = $<HTMLInputElement>('sp-password')
const spTogglePassBtn = $<HTMLButtonElement>('sp-toggle-pass')
let lastPromptedOrigin = ''

let draggingTabId: string | null = null
let draggingFavId: string | null = null
let renamingFolderId: string | null = null

interface CommandCandidate {
  group: string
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
  const hasPassBanner = Boolean(state?.pendingSaveCredential)
  window.enteng.setOverlayOpen(commandBarOpen || findBarOpen || settingsOpen || hasPassBanner)
}

function openCommandBar (): void {
  if (settingsOpen) closeSettingsModal()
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

async function openSettingsModal (tab: 'general' | 'migration' | 'vault' | 'shortcuts' = 'general'): Promise<void> {
  if (commandBarOpen) closeCommandBar()
  settingsOpen = true
  settingsOverlayEl.classList.remove('hidden')
  switchSettingsTab(tab)
  syncOverlays()
  await loadImportSources()
}

function closeSettingsModal (): void {
  settingsOpen = false
  settingsOverlayEl.classList.add('hidden')
  syncOverlays()
}

function switchSettingsTab (tab: 'general' | 'migration' | 'vault' | 'shortcuts'): void {
  const titles: Record<string, string> = {
    general: 'General & Memory',
    migration: 'Migration & Import',
    vault: 'Password Vault',
    shortcuts: 'Keyboard Shortcuts'
  }
  settingsTitleEl.textContent = titles[tab]
  document.querySelectorAll('.snav-item').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-tab') === tab)
  })
  document.querySelectorAll('.stab-content').forEach((el) => {
    el.classList.toggle('hidden', el.id !== `stab-${tab}`)
  })
  if (tab === 'vault') {
    void showVaultList()
  }
}

async function showVaultList (): Promise<void> {
  vaultDetailViewEl.classList.add('hidden')
  vaultListViewEl.classList.remove('hidden')
  const items = await window.enteng.listVault(vaultSearchEl.value.trim())
  vaultListEl.innerHTML = ''
  if (items.length === 0) {
    vaultListEl.innerHTML = '<div class="srow"><span class="sdesc">No saved passwords yet. Click Add or Import CSV.</span></div>'
    return
  }
  for (const item of items) {
    const row = document.createElement('button')
    row.className = 'vault-row'
    const iconUrl = faviconForURL(item.origin)
    row.innerHTML = `
      ${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : tablerIcon('key', 15)}
      <div style="flex:1;min-width:0">
        <div class="tab-title">${escapeHTML(item.origin.replace(/^https?:\/\//, ''))}</div>
        <div class="sdesc">${escapeHTML(item.username || '(no username)')}</div>
      </div>
      ${tablerIcon('chevron-right', 14)}
    `
    row.onclick = () => void openVaultDetail(item.id)
    vaultListEl.appendChild(row)
  }
}

async function openVaultDetail (id: string | null): Promise<void> {
  vaultStatusEl.textContent = ''
  vdPasswordEl.type = 'password'
  vdTogglePassBtn.innerHTML = tablerIcon('eye', 15)

  if (!id) {
    activeVaultEditId = null
    vaultDetailTitleEl.textContent = 'Add Password'
    vdOriginEl.value = ''
    vdUsernameEl.value = ''
    vdPasswordEl.value = ''
    vdNoteEl.value = ''
    vdDeleteBtn.classList.add('hidden')
  } else {
    const detail = await window.enteng.getVaultDetail(id)
    if (!detail) return
    activeVaultEditId = detail.id
    vaultDetailTitleEl.textContent = detail.origin.replace(/^https?:\/\//, '')
    vdOriginEl.value = detail.origin
    vdUsernameEl.value = detail.username
    vdPasswordEl.value = detail.password
    vdNoteEl.value = detail.note || ''
    vdDeleteBtn.classList.remove('hidden')
  }

  vaultListViewEl.classList.add('hidden')
  vaultDetailViewEl.classList.remove('hidden')
}

async function loadImportSources (): Promise<void> {
  const sources = await window.enteng.detectImportSources()
  importSourcesEl.innerHTML = ''
  if (sources.length === 0) {
    importSourcesEl.innerHTML = '<div class="srow"><span class="sdesc">No Arc, Dia, or Chrome profiles detected.</span></div>'
    return
  }
  for (const src of sources) {
    const row = document.createElement('div')
    row.className = 'srow'
    const flags = [
      src.hasSidebar ? 'Spaces' : '',
      src.hasBookmarks ? 'Bookmarks' : '',
      src.hasHistory ? 'History' : '',
      src.hasPreferences ? 'Prefs' : ''
    ]
      .filter(Boolean)
      .join(' · ')
    row.innerHTML = `<div><div class="slabel">${escapeHTML(src.name)}</div><div class="sdesc">${escapeHTML(flags)}</div></div>`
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
    row.appendChild(btn)
    importSourcesEl.appendChild(row)
  }
}

function getCommandCandidates (): CommandCandidate[] {
  const q = cmdInputEl.value.trim()
  const lower = q.toLowerCase()
  const items: CommandCandidate[] = []

  if (q) {
    const isUrl = !q.includes(' ') && (q.includes('.') || q.startsWith('http') || q.startsWith('localhost'))
    items.push({
      group: 'Search / Navigate',
      label: isUrl ? `Open ${q}` : `Search "${q}"`,
      sub: 'New Tab',
      run: () => window.enteng.openTab(q)
    })
  }

  if (state) {
    for (const t of state.tabs) {
      if (!lower || t.title.toLowerCase().includes(lower) || t.url.toLowerCase().includes(lower)) {
        items.push({
          group: 'Open Tabs',
          label: `${t.sleeping ? '[zzz] ' : ''}${t.title || t.url}`,
          sub: t.url,
          run: () => window.enteng.selectTab(t.id)
        })
      }
    }

    for (const f of state.favorites) {
      if (!lower || f.title.toLowerCase().includes(lower) || f.url.toLowerCase().includes(lower)) {
        items.push({
          group: 'Favorites',
          label: f.title,
          sub: f.url,
          run: () => window.enteng.openShortcut(f.id, f.url, f.title)
        })
      }
    }
  }

  for (const h of historyMatches) {
    if (!items.some((x) => x.sub === h.url)) {
      items.push({
        group: 'History',
        label: h.title || h.url,
        sub: h.url,
        run: () => window.enteng.openTab(h.url)
      })
    }
  }

  if (!lower || 'sleep'.includes(lower)) {
    items.push({
      group: 'Actions',
      label: 'Sleep All Idle Tabs',
      sub: '⌘⇧S',
      run: () => window.enteng.sleepAllIdle()
    })
  }
  if (!lower || 'settings'.includes(lower) || 'import'.includes(lower) || 'arc'.includes(lower)) {
    items.push({
      group: 'Actions',
      label: 'Open Settings & Arc/Dia Migration',
      sub: '⌘,',
      run: () => void openSettingsModal('migration')
    })
  }

  return items.slice(0, 14)
}

function renderCommandResults (): void {
  const candidates = getCommandCandidates()
  if (cmdSelectedIndex >= candidates.length) cmdSelectedIndex = 0
  cmdResultsEl.innerHTML = ''

  let lastGroup = ''
  candidates.forEach((item, idx) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group
      const hdr = document.createElement('div')
      hdr.className = 'cmd-section'
      hdr.textContent = lastGroup
      cmdResultsEl.appendChild(hdr)
    }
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

function faviconForURL (rawUrl: string): string | null {
  try {
    const host = new URL(rawUrl).hostname
    if (!host) return null
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`
  } catch {
    return null
  }
}

function hexToRgba (hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(30, 31, 35, 1)`
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  // Blend subtle Space tint into #1e1f23
  const br = Math.round(30 * (1 - alpha) + r * alpha)
  const bg = Math.round(31 * (1 - alpha) + g * alpha)
  const bb = Math.round(35 * (1 - alpha) + b * alpha)
  return `rgb(${br}, ${bg}, ${bb})`
}

function render (s: AppStateSnapshot): void {
  state = s
  const activeSpace = s.spaces.find((sp) => sp.id === s.activeSpaceId) || s.spaces[0]
  const activeTab = s.tabs.find((t) => t.id === s.activeTabId)

  sidebarEl.classList.toggle('hidden', !s.settings.sidebarVisible)
  toolbarEl.classList.toggle('with-traffic-lights', !s.settings.sidebarVisible)

  // CR-07: Space Theme Tinting
  if (activeSpace) {
    spaceDotEl.style.background = activeSpace.accent
    spaceNameEl.textContent = activeSpace.name
    sidebarEl.style.setProperty('--sidebar-tint', hexToRgba(activeSpace.accent, 0.08))
  }

  // 4-column Favorites Grid (CR-05 cached favicon + CR-08 DnD)
  favoritesGridEl.innerHTML = ''
  favoritesGridEl.ondragover = (e) => {
    if (draggingTabId) {
      e.preventDefault()
      favoritesGridEl.classList.add('drag-over')
    }
  }
  favoritesGridEl.ondragleave = () => favoritesGridEl.classList.remove('drag-over')
  favoritesGridEl.ondrop = (e) => {
    e.preventDefault()
    favoritesGridEl.classList.remove('drag-over')
    if (draggingTabId) {
      window.enteng.moveTabToFavorites(draggingTabId)
      draggingTabId = null
    }
  }

  for (const fav of s.favorites) {
    const linkedTab = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === fav.id)
    const isFavActive = Boolean(linkedTab && linkedTab.id === s.activeTabId)
    const tile = document.createElement('button')
    tile.className = `fav-tile${isFavActive ? ' active' : ''}`
    tile.title = fav.title
    tile.draggable = true
    tile.ondragstart = () => {
      draggingFavId = fav.id
    }
    tile.ondragend = () => {
      draggingFavId = null
    }
    tile.ondragover = (e) => {
      if (draggingFavId && draggingFavId !== fav.id) e.preventDefault()
    }
    tile.ondrop = (e) => {
      if (draggingFavId && draggingFavId !== fav.id) {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.reorderFavorite(draggingFavId, fav.id)
        draggingFavId = null
      }
    }

    const iconUrl = fav.favicon || faviconForURL(fav.url)
    if (iconUrl) {
      const img = document.createElement('img')
      img.className = 'fav-icon'
      img.src = iconUrl
      img.onerror = () => {
        tile.innerHTML = `<span class="fav-badge">${escapeHTML(fav.badge)}</span>`
      }
      tile.appendChild(img)
    } else {
      tile.innerHTML = `<span class="fav-badge">${escapeHTML(fav.badge)}</span>`
    }
    tile.onclick = () => window.enteng.openShortcut(fav.id, fav.url, fav.title)
    tile.oncontextmenu = (e) => {
      e.preventDefault()
      e.stopPropagation()
      window.enteng.openSidebarContextMenu({ sourceId: fav.id, url: fav.url, title: fav.title })
    }
    favoritesGridEl.appendChild(tile)
  }

  // Bookmark Folders (CR-06 visual hierarchy + collapsed active-items + CR-08 drop target + right-click actions)
  foldersListEl.innerHTML = ''
  const spaceFolders = s.folders.filter((f) => f.spaceId === s.activeSpaceId)
  for (const fld of spaceFolders) {
    const visibleItems = fld.expanded
      ? fld.items
      : fld.items.filter((bm) => {
          const lt = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
          return Boolean(lt && !lt.sleeping)
        })

    const container = document.createElement('div')
    if (fld.expanded || visibleItems.length > 0) container.className = 'folder-group'

    if (renamingFolderId === fld.id) {
      const renameRow = document.createElement('div')
      renameRow.className = 'folder-hdr'
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.value = fld.name
      inp.style.cssText =
        'flex:1;min-width:0;height:22px;background:var(--surface);border:1px solid var(--accent);border-radius:5px;color:var(--text);padding:0 6px;font-size:12px;outline:none;'
      const commit = () => {
        const val = inp.value.trim()
        renamingFolderId = null
        if (val && val !== fld.name) {
          window.enteng.renameFolder(fld.id, val)
        } else if (state) {
          render(state)
        }
      }
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') commit()
        else if (ev.key === 'Escape') {
          renamingFolderId = null
          if (state) render(state)
        }
      }
      inp.onblur = () => commit()
      renameRow.appendChild(inp)
      container.appendChild(renameRow)
      setTimeout(() => {
        inp.focus()
        inp.select()
      }, 0)
    } else {
      const hdr = document.createElement('button')
      hdr.className = 'folder-hdr'
      const fIconSvg = tablerIcon(fld.icon || 'folder', 15)
      const fColor = fld.color || '#9396A2'
      hdr.innerHTML = `<span style="color:${escapeHTML(fColor)};display:flex">${fIconSvg}</span><span class="tab-title">${escapeHTML(fld.name)}</span><span class="folder-chevron">${tablerIcon('chevron-right', 12)}</span>`
      if (fld.expanded) {
        const chev = hdr.querySelector('.folder-chevron') as HTMLElement | null
        if (chev) chev.style.transform = 'rotate(90deg)'
      }
      hdr.onclick = () => window.enteng.toggleFolder(fld.id)
      hdr.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.openFolderContextMenu(fld.id)
      }
      hdr.ondragover = (e) => {
        if (draggingTabId) {
          e.preventDefault()
          hdr.classList.add('drag-over')
        }
      }
      hdr.ondragleave = () => hdr.classList.remove('drag-over')
      hdr.ondrop = (e) => {
        e.preventDefault()
        hdr.classList.remove('drag-over')
        if (draggingTabId) {
          window.enteng.moveTabToFolder(draggingTabId, fld.id)
          draggingTabId = null
        }
      }
      container.appendChild(hdr)
    }

    for (const bm of visibleItems) {
      const linkedTab = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
      const isBmActive = Boolean(linkedTab && linkedTab.id === s.activeTabId)
      const isLoaded = Boolean(linkedTab && !linkedTab.sleeping)

      const row = document.createElement('div')
      row.className = `bm-row${isBmActive ? ' active' : ''}`
      row.title = bm.url
      const iconUrl = bm.favicon || faviconForURL(bm.url)
      row.innerHTML = `${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : ''}<span class="tab-title">${escapeHTML(bm.title)}</span>`

      if (isLoaded && linkedTab) {
        const closeLinkBtn = document.createElement('button')
        closeLinkBtn.className = 'bm-close-btn'
        closeLinkBtn.innerHTML = tablerIcon('minus', 13)
        closeLinkBtn.title = 'Close active link'
        closeLinkBtn.onclick = (e) => {
          e.stopPropagation()
          window.enteng.unloadShortcut(linkedTab.id)
        }
        row.appendChild(closeLinkBtn)
      }

      row.onclick = () => window.enteng.openShortcut(bm.id, bm.url, bm.title)
      row.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.openSidebarContextMenu({ sourceId: bm.id, url: bm.url, title: bm.title })
      }
      container.appendChild(row)
    }
    foldersListEl.appendChild(container)
  }

  // Today Tabs for active Space (unpinned tabs only — Favorites & Folders stay in place!)
  tabsListEl.innerHTML = ''
  const spaceTabs = s.tabs.filter((t) => t.spaceId === s.activeSpaceId && !t.sourceId)
  for (const tab of spaceTabs) {
    const isSplit = tab.id === s.splitTabId
    const row = document.createElement('div')
    row.className = `tab-row${tab.id === s.activeTabId ? ' active' : ''}${isSplit ? ' split' : ''}${tab.sleeping ? ' sleeping' : ''}${tab.loading ? ' loading' : ''}`
    row.draggable = true
    row.ondragstart = () => {
      draggingTabId = tab.id
      if (s.activeTabId && s.activeTabId !== tab.id) {
        splitDropzoneEl.classList.remove('hidden')
        window.enteng.setOverlayOpen(true)
      }
    }
    row.ondragend = () => {
      draggingTabId = null
      splitDropzoneEl.classList.add('hidden')
      syncOverlays()
    }
    row.ondragover = (e) => {
      if (draggingTabId && draggingTabId !== tab.id) e.preventDefault()
    }
    row.ondrop = (e) => {
      if (draggingTabId && draggingTabId !== tab.id) {
        e.preventDefault()
        window.enteng.reorderTab(draggingTabId, tab.id)
        draggingTabId = null
      }
    }
    row.onclick = () => window.enteng.selectTab(tab.id)
    row.oncontextmenu = (e) => {
      e.preventDefault()
      window.enteng.openSidebarContextMenu({ tabId: tab.id })
    }

    if (tab.favicon && !tab.sleeping) {
      const img = document.createElement('img')
      img.className = 'tab-favicon'
      img.src = tab.favicon
      row.appendChild(img)
    } else {
      const dot = document.createElement('span')
      dot.className = 'tab-dot'
      row.appendChild(dot)
    }

    const title = document.createElement('span')
    title.className = 'tab-title'
    title.textContent = tab.title || tab.url
    if (tab.pinned) {
      const pinEl = document.createElement('span')
      pinEl.style.display = 'flex'
      pinEl.innerHTML = tablerIcon('pin', 12)
      row.appendChild(pinEl)
    }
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

    if (tab.id !== s.activeTabId && s.activeTabId) {
      const splitBtn = document.createElement('button')
      splitBtn.className = 'tab-mini-btn'
      splitBtn.innerHTML = tablerIcon('layout-columns', 13)
      splitBtn.title = isSplit ? 'Close Split' : 'Split View'
      splitBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.toggleSplit(tab.id)
      }
      actions.appendChild(splitBtn)
    }

    if (!tab.sleeping && tab.id !== s.activeTabId && !isSplit) {
      const sleepBtn = document.createElement('button')
      sleepBtn.className = 'tab-mini-btn'
      sleepBtn.innerHTML = tablerIcon('moon', 13)
      sleepBtn.title = 'Sleep tab'
      sleepBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.sleepTab(tab.id)
      }
      actions.appendChild(sleepBtn)
    }

    const closeBtn = document.createElement('button')
    closeBtn.className = 'tab-mini-btn'
    closeBtn.innerHTML = tablerIcon('x', 13)
    closeBtn.title = 'Close tab'
    closeBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.closeTab(tab.id)
    }
    actions.appendChild(closeBtn)

    row.appendChild(actions)
    tabsListEl.appendChild(row)
  }

  // Mini-Player
  if (s.miniPlayerTab) {
    const mp = s.miniPlayerTab
    miniPlayerEl.classList.remove('hidden')
    miniPlayerTitleEl.textContent = mp.title || mp.url
    miniPlayerMuteEl.innerHTML = tablerIcon(mp.muted ? 'volume-off' : 'volume', 13)
    $<HTMLElement>('mini-player-jump').onclick = () => window.enteng.selectTab(mp.id)
    miniPlayerMuteEl.onclick = () => window.enteng.toggleMute(mp.id)
  } else {
    miniPlayerEl.classList.add('hidden')
  }

  // Space Pagination Dots
  spaceSwitcherEl.innerHTML = ''
  for (const sp of s.spaces) {
    const btn = document.createElement('button')
    btn.className = `space-dot-btn${sp.id === s.activeSpaceId ? ' active' : ''}`
    btn.title = sp.name
    btn.onclick = () => window.enteng.switchSpace(sp.id)
    spaceSwitcherEl.appendChild(btn)
  }

  // Footer & Settings states
  ramTextEl.textContent = `${s.memory.activeTabs}/${s.memory.activeTabs + s.memory.sleepingTabs} · ${s.memory.totalMemoryMB}M`
  setAdblockBtn.textContent = s.settings.adblockEnabled ? 'ON' : 'OFF'
  setAdblockBtn.classList.toggle('on', s.settings.adblockEnabled)
  setAutoSleepBtn.textContent = s.settings.autoSleepMinutes > 0 ? `${s.settings.autoSleepMinutes}m` : 'Off'
  vaultStatsEl.textContent = `${s.vaultCount} saved credential(s) · ${s.historyCount} history URL(s)`

  // Peek
  if (s.peekUrl) {
    peekUrlEl.textContent = s.peekUrl
    peekOverlayEl.classList.remove('hidden')
  } else {
    peekOverlayEl.classList.add('hidden')
  }

  // Toolbar
  btnBackEl.disabled = !activeTab || !activeTab.canGoBack
  btnForwardEl.disabled = !activeTab || !activeTab.canGoForward
  btnReloadEl.disabled = !activeTab
  btnReloadEl.innerHTML = tablerIcon(activeTab?.loading ? 'x' : 'refresh', 15)
  btnPinFavEl.disabled = !activeTab
  btnBookmarkEl.disabled = !activeTab
  btnCopyUrlEl.disabled = !activeTab
  btnMuteEl.disabled = !activeTab
  btnMuteEl.innerHTML = tablerIcon(activeTab?.muted ? 'volume-off' : 'volume', 15)
  btnDevToolsEl.disabled = !activeTab

  if (document.activeElement !== addrInputEl) {
    addrInputEl.value = activeTab?.url || ''
  }

  // CR-10: Downloads Shelf Popover (Show in Finder / Open)
  if (s.downloads.length > 0) {
    const latest = s.downloads[s.downloads.length - 1]
    const pct = latest.totalBytes > 0 ? Math.round((latest.receivedBytes / latest.totalBytes) * 100) : 0
    const statusLabel = latest.state === 'progressing' ? `${pct}%` : latest.state
    downloadsBarEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span class="tab-title" title="${escapeHTML(latest.filename)}">${escapeHTML(latest.filename)}</span>
        <span class="tab-tag">${escapeHTML(statusLabel)}</span>
      </div>
    `
    if (latest.state === 'completed') {
      const act = document.createElement('div')
      act.className = 'dl-actions'
      const finderBtn = document.createElement('button')
      finderBtn.className = 'pill-btn'
      finderBtn.textContent = 'Show in Finder'
      finderBtn.onclick = () => window.enteng.showDownloadInFinder(latest.id)
      const openBtn = document.createElement('button')
      openBtn.className = 'pill-btn'
      openBtn.textContent = 'Open'
      openBtn.onclick = () => window.enteng.openDownload(latest.id)
      const clrBtn = document.createElement('button')
      clrBtn.className = 'pill-btn'
      clrBtn.textContent = '×'
      clrBtn.onclick = () => window.enteng.clearDownloads()
      act.append(finderBtn, openBtn, clrBtn)
      downloadsBarEl.appendChild(act)
    }
    downloadsBarEl.classList.remove('hidden')
  } else {
    downloadsBarEl.classList.add('hidden')
  }

  // CR-11: Password Vault Auto-Save Modal (editable link, email, password)
  if (s.pendingSaveCredential) {
    const key = `${s.pendingSaveCredential.origin}|${s.pendingSaveCredential.username}`
    if (savePassBannerEl.classList.contains('hidden') || lastPromptedOrigin !== key) {
      lastPromptedOrigin = key
      savePassHostEl.textContent = `Simpan password untuk ${s.pendingSaveCredential.host}?`
      spOriginEl.value = s.pendingSaveCredential.origin
      spUsernameEl.value = s.pendingSaveCredential.username
      spPasswordEl.value = s.pendingSaveCredential.password
      spPasswordEl.type = 'password'
      spTogglePassBtn.innerHTML = tablerIcon('eye', 15)
    }
    savePassBannerEl.classList.remove('hidden')
    syncOverlays()
  } else {
    lastPromptedOrigin = ''
    savePassBannerEl.classList.add('hidden')
    syncOverlays()
  }
}

function escapeHTML (str: string): string {
  return str.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch))
}

// Local UI keyboard fallback (when focus is in uiView)
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey
  if (e.key === 'Escape') {
    if (commandBarOpen) closeCommandBar()
    else if (settingsOpen) closeSettingsModal()
    else if (findBarOpen) closeFindBar()
    else if (state?.peekUrl) window.enteng.closePeek()
    return
  }
  if (!mod) return
  const key = e.key.toLowerCase()
  if (key === 't' && !e.shiftKey) {
    e.preventDefault()
    openCommandBar()
  } else if (key === 't' && e.shiftKey) {
    e.preventDefault()
    window.enteng.reopenClosedTab()
  } else if (key === 's' && !e.shiftKey) {
    e.preventDefault()
    window.enteng.toggleSidebar()
  } else if (key === 'l' && !e.shiftKey) {
    e.preventDefault()
    addrInputEl.focus()
    addrInputEl.select()
  } else if (key === ',' && !e.shiftKey) {
    e.preventDefault()
    void openSettingsModal('general')
  }
})

// Event bindings
$('save-pass-yes').onclick = () => {
  window.enteng.confirmSavePassword({
    origin: spOriginEl.value.trim(),
    username: spUsernameEl.value.trim(),
    password: spPasswordEl.value
  })
  showToast('Password tersimpan ke Keychain Vault')
}
$('save-pass-no').onclick = () => window.enteng.dismissSavePassword()
$('save-pass-skip').onclick = () => window.enteng.dismissSavePassword()
spTogglePassBtn.onclick = () => {
  const show = spPasswordEl.type === 'password'
  spPasswordEl.type = show ? 'text' : 'password'
  spTogglePassBtn.innerHTML = tablerIcon(show ? 'eye-off' : 'eye', 15)
}

splitDropzoneEl.ondragover = (e) => {
  if (draggingTabId) e.preventDefault()
}
splitDropzoneEl.ondrop = (e) => {
  e.preventDefault()
  splitDropzoneEl.classList.add('hidden')
  if (draggingTabId) {
    window.enteng.toggleSplit(draggingTabId)
    draggingTabId = null
  }
  syncOverlays()
}

$('btn-sidebar').onclick = () => window.enteng.toggleSidebar()
$('btn-sleep-all').onclick = () => {
  window.enteng.sleepAllIdle()
  showToast('Slept idle tabs')
}
$('btn-settings').onclick = () => void openSettingsModal('general')
$('settings-close').onclick = () => closeSettingsModal()
settingsOverlayEl.onclick = (e) => {
  if (e.target === settingsOverlayEl) closeSettingsModal()
}
document.querySelectorAll('.snav-item').forEach((el) => {
  el.addEventListener('click', () => {
    const tab = el.getAttribute('data-tab') as 'general' | 'migration' | 'vault' | 'shortcuts'
    if (tab) switchSettingsTab(tab)
  })
})

$('new-space-btn').onclick = () => {
  const inp = $<HTMLInputElement>('new-space-input')
  if (inp.value.trim()) {
    window.enteng.createSpace(inp.value.trim())
    inp.value = ''
    showToast('Space created')
  }
}
$('new-folder-btn').onclick = () => {
  const inp = $<HTMLInputElement>('new-folder-input')
  if (inp.value.trim()) {
    window.enteng.createFolder(inp.value.trim())
    inp.value = ''
    showToast('Folder created')
  }
}

$('btn-import-html').onclick = async () => {
  const res = await window.enteng.importBookmarksHTML()
  if (res.foldersImported > 0 || res.bookmarksImported > 0) {
    importStatusEl.textContent = `Imported ${res.foldersImported} new folder(s) and ${res.bookmarksImported} bookmark(s) from HTML.`
  }
}
$('btn-import-csv').onclick = async () => {
  const res = await window.enteng.importVaultCSV()
  if (res.imported > 0) {
    vaultStatusEl.textContent = `Imported ${res.imported} credential(s) into Keychain Vault.`
    void showVaultList()
  }
}
vaultSearchEl.oninput = () => void showVaultList()
$('btn-vault-add').onclick = () => void openVaultDetail(null)
$('vault-back').onclick = () => void showVaultList()
vdTogglePassBtn.onclick = () => {
  const show = vdPasswordEl.type === 'password'
  vdPasswordEl.type = show ? 'text' : 'password'
  vdTogglePassBtn.innerHTML = tablerIcon(show ? 'eye-off' : 'eye', 15)
}
$('vd-copy-user').onclick = () => {
  if (vdUsernameEl.value) {
    void navigator.clipboard.writeText(vdUsernameEl.value)
    showToast('Username copied')
  }
}
$('vd-copy-pass').onclick = () => {
  if (vdPasswordEl.value) {
    void navigator.clipboard.writeText(vdPasswordEl.value)
    showToast('Password copied')
  }
}
$('vd-save').onclick = async () => {
  if (!vdOriginEl.value.trim() || !vdPasswordEl.value) return
  await window.enteng.saveVaultItem({
    id: activeVaultEditId,
    origin: vdOriginEl.value.trim(),
    username: vdUsernameEl.value.trim(),
    password: vdPasswordEl.value,
    note: vdNoteEl.value.trim()
  })
  vaultStatusEl.textContent = 'Password saved to Keychain Vault.'
  void showVaultList()
}
vdDeleteBtn.onclick = async () => {
  if (!activeVaultEditId) return
  await window.enteng.deleteVaultItem(activeVaultEditId)
  vaultStatusEl.textContent = 'Password deleted.'
  void showVaultList()
}
$('btn-new-tab').onclick = () => openCommandBar()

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
btnCopyUrlEl.onclick = () => window.enteng.copyURL()
btnMuteEl.onclick = () => window.enteng.toggleMute()
btnDevToolsEl.onclick = () => window.enteng.toggleDevTools()

setAdblockBtn.onclick = () => window.enteng.toggleAdblock()
setAutoSleepBtn.onclick = () => {
  const cycle = [1, 3, 5, 0]
  const cur = state?.settings.autoSleepMinutes ?? 3
  const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length]
  window.enteng.setAutoSleepMinutes(next)
}

addrFormEl.onsubmit = (e) => {
  e.preventDefault()
  const val = addrInputEl.value.trim()
  if (val) window.enteng.navigate(val)
  addrInputEl.blur()
}

emptySearchFormEl.onsubmit = (e) => {
  e.preventDefault()
  const val = emptySearchInputEl.value.trim()
  if (val) {
    window.enteng.openTab(val)
    emptySearchInputEl.value = ''
  }
}

cmdOverlayEl.onclick = (e) => {
  if (e.target === cmdOverlayEl) closeCommandBar()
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

findInputEl.oninput = () => window.enteng.findInPage(findInputEl.value, true)
findInputEl.onkeydown = (e) => {
  if (e.key === 'Escape') closeFindBar()
  else if (e.key === 'Enter') window.enteng.findInPage(findInputEl.value, !e.shiftKey)
}
$('find-next').onclick = () => window.enteng.findInPage(findInputEl.value, true)
$('find-prev').onclick = () => window.enteng.findInPage(findInputEl.value, false)
$('find-close').onclick = () => closeFindBar()

// Shortcuts from Main Process
window.enteng.onShortcut('shortcut:commandBar', () => openCommandBar())
window.enteng.onShortcut('shortcut:settings', () => void openSettingsModal('general'))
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
window.enteng.onShortcut('shortcut:renameFolder', (folderId) => {
  if (typeof folderId === 'string') {
    renamingFolderId = folderId
    if (state) render(state)
  }
})

// Hydrate static Tabler icons from data-icon attributes
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
  const name = el.getAttribute('data-icon') || 'folder'
  const size = Number(el.getAttribute('data-size')) || 15
  el.innerHTML = tablerIcon(name, size)
})

window.enteng.onState((s) => render(s))
void window.enteng.getState().then((s) => render(s))
