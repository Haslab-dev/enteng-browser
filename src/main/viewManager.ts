import { app, BaseWindow, clipboard, dialog, ipcMain, WebContentsView } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import {
  AppStateSnapshot,
  BookmarkFolder,
  BrowserSettings,
  DownloadStatus,
  MemoryStats,
  ShortcutItem,
  Space,
  TabState
} from '../shared/types'
import { AdblockManager } from './adblocker'
import { HistoryStore } from './historyStore'
import { detectImportSources, runBrowserImport } from './importer'
import { SessionManager } from './sessionManager'
import { PersistedData, StateStore } from './store'
import { PasswordVault } from './vault'

const TOOLBAR_HEIGHT = 38
const CONTENT_INSET = 6

const WHITELISTED_HOST_PATTERNS = [
  'meet.google.com',
  'teams.microsoft.com',
  'teams.live.com'
]

export class BrowserManager {
  private win: BaseWindow
  private uiView: WebContentsView
  private store: StateStore
  private adblocker: AdblockManager
  private sessionMgr: SessionManager
  private history: HistoryStore
  private vault: PasswordVault

  private spaces: Space[]
  private activeSpaceId: string
  private favorites: ShortcutItem[]
  private folders: BookmarkFolder[]
  private tabs: TabState[]
  private activeTabId: string | null
  private splitTabId: string | null = null
  private settings: BrowserSettings

  private views = new Map<string, WebContentsView>()
  private peekView: WebContentsView | null = null
  private peekUrl: string | null = null
  private downloads = new Map<string, DownloadStatus>()

  private overlayOpen = false
  private sleepTimer: NodeJS.Timeout | null = null
  private memTimer: NodeJS.Timeout | null = null
  private lastMemory: MemoryStats = { activeTabs: 0, sleepingTabs: 0, totalMemoryMB: 0 }

  constructor (win: BaseWindow, uiView: WebContentsView, store: StateStore, adblocker: AdblockManager) {
    this.win = win
    this.uiView = uiView
    this.store = store
    this.adblocker = adblocker
    this.history = new HistoryStore()
    this.vault = new PasswordVault()
    this.sessionMgr = new SessionManager(adblocker, (dl) => {
      this.downloads.set(dl.id, dl)
      this.emitState()
      if (dl.state !== 'progressing') {
        setTimeout(() => {
          this.downloads.delete(dl.id)
          this.emitState()
        }, 4000)
      }
    })

    const data = this.store.load()
    this.spaces = data.spaces
    this.activeSpaceId = data.activeSpaceId
    this.favorites = data.favorites
    this.folders = data.folders
    this.tabs = data.tabs
    this.activeTabId = data.activeTabId
    this.settings = data.settings

    for (const sp of this.spaces) {
      this.sessionMgr.getSessionForPartition(sp.partition)
    }

    this.registerIPC()
    this.startTimers()
  }

  initFirstView (): void {
    this.layoutViews()
    if (this.activeTabId) {
      const tab = this.tabs.find((t) => t.id === this.activeTabId)
      if (tab) {
        this.activateTab(tab.id)
        return
      }
    }
    this.emitState()
  }

  shutdown (): void {
    if (this.sleepTimer) clearInterval(this.sleepTimer)
    if (this.memTimer) clearInterval(this.memTimer)
    this.closePeek()
    this.store.saveNow(this.snapshotForPersist())
    this.history.saveNow()
    for (const view of this.views.values()) {
      try {
        view.webContents.close()
      } catch {
        // ignore
      }
    }
    this.views.clear()
  }

  layoutViews (): void {
    const [winW, winH] = this.win.getContentSize()
    this.uiView.setBounds({ x: 0, y: 0, width: winW, height: winH })

    const sidebarW = this.settings.sidebarVisible ? this.settings.sidebarWidth : 0
    const availW = Math.max(0, winW - sidebarW - CONTENT_INSET)
    const availH = Math.max(0, winH - TOOLBAR_HEIGHT - CONTENT_INSET)

    const activeView = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    const splitView =
      this.splitTabId && this.splitTabId !== this.activeTabId ? this.views.get(this.splitTabId) : undefined

    if (activeView && splitView) {
      const leftW = Math.floor(availW / 2) - 3
      const rightW = Math.max(0, availW - leftW - 6)
      activeView.setBounds({ x: sidebarW, y: TOOLBAR_HEIGHT, width: leftW, height: availH })
      splitView.setBounds({ x: sidebarW + leftW + 6, y: TOOLBAR_HEIGHT, width: rightW, height: availH })
    } else if (activeView) {
      activeView.setBounds({ x: sidebarW, y: TOOLBAR_HEIGHT, width: availW, height: availH })
    }

    if (this.peekView) {
      const pw = Math.round(winW * 0.72)
      const ph = Math.round(winH * 0.76)
      const px = Math.round((winW - pw) / 2)
      const py = Math.round((winH - ph) / 2) + 18
      this.peekView.setBounds({ x: px, y: py, width: pw, height: ph })
    }
  }

  setOverlayOpen (open: boolean): void {
    this.overlayOpen = open
    this.syncZOrder()
  }

  private syncZOrder (): void {
    if (this.overlayOpen) {
      this.win.contentView.addChildView(this.uiView)
      if (this.peekView) {
        this.win.contentView.addChildView(this.peekView)
      }
      return
    }
    if (this.activeTabId) {
      const activeView = this.views.get(this.activeTabId)
      if (activeView) this.win.contentView.addChildView(activeView)
    }
    if (this.splitTabId && this.splitTabId !== this.activeTabId) {
      const splitView = this.views.get(this.splitTabId)
      if (splitView) this.win.contentView.addChildView(splitView)
    }
    if (this.peekView) {
      this.win.contentView.addChildView(this.peekView)
    }
  }

  openTab (rawInput: string, focus = true): TabState {
    const url = this.normalizeInputURL(rawInput)
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const tab: TabState = {
      id,
      spaceId: this.activeSpaceId,
      title: shortTitleFromURL(url),
      url,
      sleeping: !focus,
      loading: focus,
      audible: false,
      muted: false,
      canGoBack: false,
      canGoForward: false,
      scrollY: 0,
      lastActive: Date.now()
    }
    this.tabs.push(tab)
    if (focus) {
      this.activateTab(id)
    } else {
      this.persistAndEmit()
    }
    return tab
  }

  activateTab (tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId)
    if (!tab) return

    if (this.activeTabId && this.activeTabId !== tabId && this.activeTabId !== this.splitTabId) {
      const prevView = this.views.get(this.activeTabId)
      if (prevView) prevView.setVisible(false)
    }

    this.activeSpaceId = tab.spaceId
    this.activeTabId = tab.id
    if (this.splitTabId === tab.id) {
      this.splitTabId = null
    }
    tab.lastActive = Date.now()

    const view = this.ensureTabView(tab)
    view.setVisible(true)
    this.layoutViews()
    this.syncZOrder()
    if (!this.overlayOpen && !this.peekView) {
      view.webContents.focus()
    }

    this.persistAndEmit()
  }

  toggleSplitTab (tabId: string): void {
    if (!this.activeTabId || tabId === this.activeTabId) return
    if (this.splitTabId === tabId) {
      const old = this.views.get(tabId)
      if (old) old.setVisible(false)
      this.splitTabId = null
    } else {
      if (this.splitTabId) {
        const prevSplit = this.views.get(this.splitTabId)
        if (prevSplit) prevSplit.setVisible(false)
      }
      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) return
      this.splitTabId = tab.id
      tab.lastActive = Date.now()
      const view = this.ensureTabView(tab)
      view.setVisible(true)
    }
    this.layoutViews()
    this.syncZOrder()
    this.persistAndEmit()
  }

  closeTab (tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId)
    if (idx === -1) return
    const tab = this.tabs[idx]

    // Arc behavior: Cmd+W on a pinned tab resets to pinnedUrl instead of closing
    if (tab.pinned && tab.pinnedUrl && tab.url !== tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
      const view = this.views.get(tab.id)
      if (view && !view.webContents.isDestroyed()) {
        void view.webContents.loadURL(tab.pinnedUrl)
      }
      this.persistAndEmit()
      return
    }

    if (this.splitTabId === tabId) {
      this.splitTabId = null
    }

    const [closing] = this.tabs.splice(idx, 1)
    this.destroyTabView(closing.id)

    if (this.activeTabId === tabId) {
      this.activeTabId = null
      const sameSpaceTabs = this.tabs.filter((t) => t.spaceId === this.activeSpaceId)
      const next = sameSpaceTabs[Math.min(idx, sameSpaceTabs.length - 1)] || sameSpaceTabs[0]
      if (next) {
        this.activateTab(next.id)
        return
      }
    }
    this.layoutViews()
    this.persistAndEmit()
  }

  navigateActive (rawInput: string): void {
    const url = this.normalizeInputURL(rawInput)
    if (!this.activeTabId) {
      this.openTab(url, true)
      return
    }
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    if (!tab) {
      this.openTab(url, true)
      return
    }
    tab.url = url
    tab.loading = true
    tab.scrollY = 0
    tab.lastActive = Date.now()
    const view = this.ensureTabView(tab)
    void view.webContents.loadURL(url)
    this.persistAndEmit()
  }

  switchSpace (spaceId: string): void {
    if (this.activeSpaceId === spaceId) return
    if (this.activeTabId) {
      const prev = this.views.get(this.activeTabId)
      if (prev) prev.setVisible(false)
    }
    if (this.splitTabId) {
      const prevSplit = this.views.get(this.splitTabId)
      if (prevSplit) prevSplit.setVisible(false)
      this.splitTabId = null
    }

    this.activeSpaceId = spaceId
    this.activeTabId = null

    const spaceTab = this.tabs.find((t) => t.spaceId === spaceId)
    if (spaceTab) {
      this.activateTab(spaceTab.id)
    } else {
      this.persistAndEmit()
    }
  }

  toggleSidebar (): void {
    this.settings.sidebarVisible = !this.settings.sidebarVisible
    this.layoutViews()
    this.persistAndEmit()
  }

  openPeek (rawUrl: string): void {
    const url = this.normalizeInputURL(rawUrl)
    this.closePeek()

    const space = this.spaces.find((s) => s.id === this.activeSpaceId) || this.spaces[0]
    const sess = this.sessionMgr.getSessionForPartition(space.partition)
    const view = new WebContentsView({
      webPreferences: {
        session: sess,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.peekView = view
    this.peekUrl = url
    this.attachShortcutInterceptor(view.webContents)
    this.win.contentView.addChildView(this.uiView)
    this.win.contentView.addChildView(view)
    this.layoutViews()
    void view.webContents.loadURL(url)
    this.emitState()
  }

  closePeek (): void {
    if (!this.peekView) return
    try {
      this.win.contentView.removeChildView(this.peekView)
      if (!this.peekView.webContents.isDestroyed()) {
        this.peekView.webContents.close()
      }
    } catch {
      // ignore
    }
    this.peekView = null
    this.peekUrl = null
    this.syncZOrder()
    this.emitState()
  }

  expandPeekToTab (): void {
    const url = this.peekUrl
    this.closePeek()
    if (url) {
      this.openTab(url, true)
    }
  }

  sleepTab (tabId: string): void {
    if (tabId === this.activeTabId || tabId === this.splitTabId) return
    const tab = this.tabs.find((t) => t.id === tabId)
    if (!tab || tab.sleeping) return
    this.destroyTabView(tab.id)
    tab.sleeping = true
    tab.loading = false
    tab.audible = false
    tab.capturingMedia = false
    this.persistAndEmit()
  }

  sleepIdleTabs (forceAllInactive = false): number {
    const now = Date.now()
    const maxIdleMs = this.settings.autoSleepMinutes * 60 * 1000
    const archiveMs = this.settings.archiveHours * 3600 * 1000
    let slept = 0

    // Auto-archive old non-pinned inactive tabs
    if (archiveMs > 0) {
      const before = this.tabs.length
      this.tabs = this.tabs.filter((t) => {
        if (t.id === this.activeTabId || t.id === this.splitTabId || t.pinned) return true
        if (now - t.lastActive >= archiveMs) {
          this.destroyTabView(t.id)
          return false
        }
        return true
      })
      if (this.tabs.length !== before) slept++
    }

    for (const tab of this.tabs) {
      if (tab.id === this.activeTabId || tab.id === this.splitTabId || tab.sleeping) continue
      const reason = this.getProtectedReason(tab)
      tab.protectedReason = reason
      if (reason) continue

      if (forceAllInactive || (maxIdleMs > 0 && now - tab.lastActive >= maxIdleMs)) {
        this.destroyTabView(tab.id)
        tab.sleeping = true
        tab.loading = false
        tab.audible = false
        tab.capturingMedia = false
        slept++
      }
    }

    if (slept > 0) {
      this.persistAndEmit()
    }
    return slept
  }

  copyActiveURL (): string | null {
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    if (!tab || !tab.url) return null
    clipboard.writeText(tab.url)
    return tab.url
  }

  bookmarkActiveTab (): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    if (!tab || !tab.url) return
    let folder = this.folders.find((f) => f.spaceId === this.activeSpaceId) || this.folders[0]
    if (!folder) {
      folder = {
        id: `fld-${Date.now()}`,
        name: 'Bookmarks',
        spaceId: this.activeSpaceId,
        expanded: true,
        items: []
      }
      this.folders.push(folder)
    }
    if (!folder.items.some((i) => i.url === tab.url)) {
      const title = tab.title || shortTitleFromURL(tab.url)
      folder.items.push({
        id: `bm-${Date.now()}`,
        title,
        url: tab.url,
        badge: title.slice(0, 2).toUpperCase()
      })
      folder.expanded = true
      this.persistAndEmit()
    }
  }

  private getProtectedReason (tab: TabState): string | undefined {
    if (tab.audible) return 'audio'
    if (tab.capturingMedia) return 'mic/cam'
    try {
      const host = new URL(tab.url).hostname.toLowerCase()
      if (WHITELISTED_HOST_PATTERNS.some((p) => host === p || host.endsWith('.' + p))) {
        return 'meeting'
      }
    } catch {
      // ignore
    }
    return undefined
  }

  private ensureTabView (tab: TabState): WebContentsView {
    const existing = this.views.get(tab.id)
    if (existing && !existing.webContents.isDestroyed()) {
      return existing
    }

    const space = this.spaces.find((s) => s.id === tab.spaceId) || this.spaces[0]
    const sess = this.sessionMgr.getSessionForPartition(space.partition)

    const view = new WebContentsView({
      webPreferences: {
        session: sess,
        preload: path.join(__dirname, '../preload/tabPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    this.views.set(tab.id, view)
    this.win.contentView.addChildView(view)

    const wc = view.webContents
    wc.setAudioMuted(tab.muted)
    this.attachShortcutInterceptor(wc)

    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!url) return { action: 'deny' }
      if (disposition === 'new-window' || isLikelyAuthPopup(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            webPreferences: {
              session: sess,
              contextIsolation: true,
              nodeIntegration: false
            }
          }
        }
      }
      this.openTab(url, true)
      return { action: 'deny' }
    })

    wc.on('did-start-loading', () => {
      tab.loading = true
      this.emitState()
    })

    wc.on('did-stop-loading', () => {
      tab.loading = false
      tab.canGoBack = wc.navigationHistory.canGoBack()
      tab.canGoForward = wc.navigationHistory.canGoForward()
      this.history.recordVisit(tab.url, tab.title)
      this.persistAndEmit()
    })

    wc.on('did-navigate', (_e, url) => {
      tab.url = url
      tab.canGoBack = wc.navigationHistory.canGoBack()
      tab.canGoForward = wc.navigationHistory.canGoForward()
      tab.protectedReason = this.getProtectedReason(tab)
      this.history.recordVisit(url, tab.title)
      this.persistAndEmit()
    })

    wc.on('did-navigate-in-page', (_e, url) => {
      tab.url = url
      tab.canGoBack = wc.navigationHistory.canGoBack()
      tab.canGoForward = wc.navigationHistory.canGoForward()
      this.persistAndEmit()
    })

    wc.on('page-title-updated', (_e, title) => {
      if (title) {
        tab.title = title
        this.history.recordVisit(tab.url, title)
        this.persistAndEmit()
      }
    })

    wc.on('page-favicon-updated', (_e, favicons) => {
      if (favicons.length > 0) {
        tab.favicon = favicons[0]
        this.emitState()
      }
    })

    wc.on('audio-state-changed', (e) => {
      tab.audible = e.audible
      tab.protectedReason = this.getProtectedReason(tab)
      this.emitState()
    })

    wc.on('did-finish-load', () => {
      if (tab.scrollY > 0) {
        void wc.executeJavaScript(`window.scrollTo(0, ${Math.round(tab.scrollY)});`).catch(() => {})
      }
    })

    tab.sleeping = false
    tab.loading = true
    void wc.loadURL(tab.url)
    return view
  }

  private attachShortcutInterceptor (wc: Electron.WebContents): void {
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const mod = process.platform === 'darwin' ? input.meta : input.control
      const key = input.key.toLowerCase()

      if (key === 'escape' && this.peekView) {
        event.preventDefault()
        this.closePeek()
        return
      }
      if (!mod) return

      const focusUI = (channel: string, payload?: unknown) => {
        if (!this.uiView.webContents.isDestroyed()) {
          this.uiView.webContents.focus()
          this.uiView.webContents.send(channel, payload)
        }
      }

      if (key === 't' && !input.shift && !input.alt) {
        event.preventDefault()
        focusUI('shortcut:commandBar')
      } else if (key === 's' && !input.shift && !input.alt) {
        event.preventDefault()
        this.toggleSidebar()
      } else if (key === 's' && input.shift && !input.alt) {
        event.preventDefault()
        const count = this.sleepIdleTabs(true)
        focusUI('shortcut:toast', count > 0 ? `Slept ${count} idle tab(s)` : 'No idle tabs to sleep')
      } else if (key === 'l' && !input.shift && !input.alt) {
        event.preventDefault()
        focusUI('shortcut:addressBar')
      } else if (key === 'w' && !input.shift && !input.alt) {
        event.preventDefault()
        if (this.peekView) this.closePeek()
        else if (this.activeTabId) this.closeTab(this.activeTabId)
      } else if (key === 'f' && !input.shift && !input.alt) {
        event.preventDefault()
        focusUI('shortcut:find')
      } else if (key === 'c' && input.shift && !input.alt) {
        event.preventDefault()
        const copied = this.copyActiveURL()
        if (copied) focusUI('shortcut:toast', 'URL copied to clipboard')
      } else if (key === ',' && !input.shift && !input.alt) {
        event.preventDefault()
        focusUI('shortcut:settings')
      }
    })
  }

  private destroyTabView (tabId: string): void {
    const view = this.views.get(tabId)
    if (!view) return
    this.views.delete(tabId)
    try {
      this.win.contentView.removeChildView(view)
    } catch {
      // ignore
    }
    try {
      if (!view.webContents.isDestroyed()) {
        view.webContents.close()
      }
    } catch {
      // ignore
    }
  }

  private registerIPC (): void {
    ipcMain.handle('browser:getState', () => this.buildSnapshot())
    ipcMain.handle('history:search', (_e, query: string) => this.history.search(query, 12))
    ipcMain.handle('import:detect', () => detectImportSources())
    ipcMain.handle('import:run', async (_e, sourceId: string) => {
      const res = await runBrowserImport(
        sourceId,
        this.activeSpaceId,
        this.spaces,
        this.favorites,
        this.folders,
        (entries) => this.history.importBulk(entries),
        (searchUrl) => {
          this.settings.searchEngineUrl = searchUrl
        }
      )
      for (const sp of this.spaces) {
        this.sessionMgr.getSessionForPartition(sp.partition)
      }
      this.persistAndEmit()
      return res
    })
    ipcMain.handle('vault:importCSV', async () => {
      const pick = await dialog.showOpenDialog({
        title: 'Import Passwords CSV (Chrome / Arc / Dia)',
        filters: [{ name: 'CSV Files', extensions: ['csv'] }],
        properties: ['openFile']
      })
      if (pick.canceled || pick.filePaths.length === 0) return { imported: 0 }
      const content = fs.readFileSync(pick.filePaths[0], 'utf-8')
      const imported = this.vault.importCSV(content)
      this.emitState()
      return { imported }
    })
    ipcMain.handle('vault:getForPage', (e) => {
      const url = e.sender.getURL()
      return this.vault.getCredentialsForURL(url)
    })

    ipcMain.on('browser:openTab', (_e, url: string) => this.openTab(url, true))
    ipcMain.on('browser:selectTab', (_e, tabId: string) => this.activateTab(tabId))
    ipcMain.on('browser:toggleSplit', (_e, tabId: string) => this.toggleSplitTab(tabId))
    ipcMain.on('browser:closeTab', (_e, tabId: string) => this.closeTab(tabId))
    ipcMain.on('browser:togglePinTab', (_e, tabId: string) => {
      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) return
      tab.pinned = !tab.pinned
      tab.pinnedUrl = tab.pinned ? tab.url : undefined
      this.persistAndEmit()
    })
    ipcMain.on('browser:pinActiveToFavorites', () => {
      const tab = this.tabs.find((t) => t.id === this.activeTabId)
      if (!tab || !tab.url) return
      if (!this.favorites.some((f) => f.url === tab.url)) {
        const title = tab.title || shortTitleFromURL(tab.url)
        this.favorites.push({
          id: `fav-${Date.now()}`,
          title: title.slice(0, 20),
          url: tab.url,
          badge: title.trim().slice(0, 2).toUpperCase() || '★'
        })
        this.persistAndEmit()
      }
    })
    ipcMain.on('browser:createSpace', (_e, name: string) => {
      const clean = name.trim()
      if (!clean) return
      const accents = ['#34D399', '#60A5FA', '#F472B6', '#FBBF24', '#A78BFA']
      const id = `space-${Date.now().toString(36)}`
      const sp: Space = {
        id,
        name: clean,
        accent: accents[this.spaces.length % accents.length],
        partition: `persist:${id}`
      }
      this.spaces.push(sp)
      this.sessionMgr.getSessionForPartition(sp.partition)
      this.switchSpace(id)
    })
    ipcMain.on('browser:createFolder', (_e, name: string) => {
      const clean = name.trim()
      if (!clean) return
      this.folders.push({
        id: `fld-${Date.now()}`,
        name: clean,
        spaceId: this.activeSpaceId,
        expanded: true,
        items: []
      })
      this.persistAndEmit()
    })
    ipcMain.on('browser:navigate', (_e, input: string) => this.navigateActive(input))
    ipcMain.on('browser:switchSpace', (_e, spaceId: string) => this.switchSpace(spaceId))
    ipcMain.on('browser:toggleSidebar', () => this.toggleSidebar())
    ipcMain.on('browser:sleepTab', (_e, tabId: string) => this.sleepTab(tabId))
    ipcMain.on('browser:sleepAllIdle', () => {
      this.sleepIdleTabs(true)
    })
    ipcMain.on('browser:bookmarkActive', () => this.bookmarkActiveTab())
    ipcMain.on('browser:toggleFolder', (_e, folderId: string) => {
      const fld = this.folders.find((f) => f.id === folderId)
      if (fld) {
        fld.expanded = !fld.expanded
        this.persistAndEmit()
      }
    })
    ipcMain.on('browser:setAutoSleepMinutes', (_e, mins: number) => {
      this.settings.autoSleepMinutes = mins
      this.persistAndEmit()
    })
    ipcMain.on('browser:toggleAdblock', () => {
      this.settings.adblockEnabled = !this.settings.adblockEnabled
      this.adblocker.setEnabled(this.settings.adblockEnabled)
      this.persistAndEmit()
    })

    ipcMain.on('tab:back', () => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (view && view.webContents.navigationHistory.canGoBack()) {
        view.webContents.navigationHistory.goBack()
      }
    })
    ipcMain.on('tab:forward', () => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (view && view.webContents.navigationHistory.canGoForward()) {
        view.webContents.navigationHistory.goForward()
      }
    })
    ipcMain.on('tab:reload', () => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (!view) return
      if (view.webContents.isLoading()) view.webContents.stop()
      else view.webContents.reload()
    })
    ipcMain.on('tab:toggleMute', (_e, tabId?: string) => {
      const targetId = tabId || this.activeTabId
      const tab = this.tabs.find((t) => t.id === targetId)
      if (!tab) return
      tab.muted = !tab.muted
      const view = this.views.get(tab.id)
      if (view && !view.webContents.isDestroyed()) {
        view.webContents.setAudioMuted(tab.muted)
      }
      this.persistAndEmit()
    })
    ipcMain.on('tab:toggleDevTools', () => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (!view) return
      if (view.webContents.isDevToolsOpened()) view.webContents.closeDevTools()
      else view.webContents.openDevTools({ mode: 'detach' })
    })
    ipcMain.on('tab:find', (_e, query: string, forward: boolean) => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (!view) return
      if (!query) {
        view.webContents.stopFindInPage('clearSelection')
      } else {
        view.webContents.findInPage(query, { forward })
      }
    })
    ipcMain.on('tab:stopFind', () => {
      const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
      if (view) view.webContents.stopFindInPage('clearSelection')
    })
    ipcMain.on('tab:peek', (_e, url: string) => this.openPeek(url))
    ipcMain.on('browser:copyURL', () => {
      const copied = this.copyActiveURL()
      if (copied && !this.uiView.webContents.isDestroyed()) {
        this.uiView.webContents.send('shortcut:toast', 'URL copied to clipboard')
      }
    })
    ipcMain.on('peek:close', () => this.closePeek())
    ipcMain.on('peek:expand', () => this.expandPeekToTab())
    ipcMain.on('ui:overlayOpen', (_e, open: boolean) => this.setOverlayOpen(open))
    ipcMain.on('tab:scrollY', (e, y: number) => {
      for (const [id, view] of this.views.entries()) {
        if (view.webContents.id === e.sender.id) {
          const tab = this.tabs.find((t) => t.id === id)
          if (tab) tab.scrollY = y
          break
        }
      }
    })
    ipcMain.on('tab:mediaCapture', (e, capturing: boolean) => {
      for (const [id, view] of this.views.entries()) {
        if (view.webContents.id === e.sender.id) {
          const tab = this.tabs.find((t) => t.id === id)
          if (tab) {
            tab.capturingMedia = capturing
            tab.protectedReason = this.getProtectedReason(tab)
            this.emitState()
          }
          break
        }
      }
    })
  }

  private startTimers (): void {
    this.sleepTimer = setInterval(() => {
      this.sleepIdleTabs(false)
    }, 30_000)

    this.refreshMemoryStats()
    this.memTimer = setInterval(() => {
      this.refreshMemoryStats()
      this.emitState()
    }, 5000)
  }

  private refreshMemoryStats (): void {
    const metrics = app.getAppMetrics()
    const totalKB = metrics.reduce((sum, m) => sum + (m.memory?.workingSetSize || 0), 0)
    const activeTabs = this.tabs.filter((t) => !t.sleeping).length
    const sleepingTabs = this.tabs.filter((t) => t.sleeping).length
    this.lastMemory = {
      activeTabs,
      sleepingTabs,
      totalMemoryMB: Math.round(totalKB / 1024)
    }
  }

  private findMiniPlayerTab (): TabState | null {
    return (
      this.tabs.find(
        (t) => !t.sleeping && (t.audible || t.protectedReason === 'meeting' || t.protectedReason === 'mic/cam')
      ) || null
    )
  }

  private snapshotForPersist (): PersistedData {
    return {
      spaces: this.spaces,
      activeSpaceId: this.activeSpaceId,
      favorites: this.favorites,
      folders: this.folders,
      tabs: this.tabs,
      activeTabId: this.activeTabId,
      settings: this.settings
    }
  }

  private buildSnapshot (): AppStateSnapshot {
    return {
      ...this.snapshotForPersist(),
      splitTabId: this.splitTabId,
      peekUrl: this.peekUrl,
      miniPlayerTab: this.findMiniPlayerTab(),
      memory: this.lastMemory,
      downloads: Array.from(this.downloads.values()),
      historyCount: this.history.count(),
      vaultCount: this.vault.count()
    }
  }

  private persistAndEmit (): void {
    this.store.scheduleSave(this.snapshotForPersist())
    this.refreshMemoryStats()
    this.emitState()
  }

  private emitState (): void {
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.send('browser:state', this.buildSnapshot())
    }
  }

  private normalizeInputURL (raw: string): string {
    const s = raw.trim()
    if (!s) return 'https://www.google.com'
    if (/^(https?|file):\/\//i.test(s)) return s
    if (!s.includes(' ') && (s.includes('.') || s.startsWith('localhost'))) {
      return `https://${s}`
    }
    const base = this.settings.searchEngineUrl || 'https://www.google.com/search?q='
    return `${base}${encodeURIComponent(s)}`
  }
}

function shortTitleFromURL (raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, '') || raw
  } catch {
    return raw
  }
}

function isLikelyAuthPopup (url: string): boolean {
  const lower = url.toLowerCase()
  return (
    lower.includes('accounts.google.com') ||
    lower.includes('login.microsoftonline.com') ||
    lower.includes('github.com/login/oauth') ||
    lower.includes('/oauth') ||
    lower.includes('/auth/')
  )
}
