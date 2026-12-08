import { app, BaseWindow, clipboard, dialog, ipcMain, Menu, MenuItemConstructorOptions, shell, WebContentsView } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import {
  AppStateSnapshot,
  BookmarkFolder,
  BrowserSettings,
  DownloadStatus,
  MemoryStats,
  PendingCredentialPrompt,
  ShortcutItem,
  Space,
  TabState
} from '../shared/types'
import { AdblockManager } from './adblocker'
import { FaviconCache } from './faviconCache'
import { HistoryStore } from './historyStore'
import { detectImportSources, importBookmarksHTML, runBrowserImport } from './importer'
import { SessionManager } from './sessionManager'
import { PersistedData, StateStore } from './store'
import { PasswordVault } from './vault'

const TOOLBAR_HEIGHT = 38
const CONTENT_INSET = 6
const MAX_CLOSED_TABS = 20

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
  private faviconCache: FaviconCache

  private spaces: Space[]
  private activeSpaceId: string
  private favorites: ShortcutItem[]
  private folders: BookmarkFolder[]
  private tabs: TabState[]
  private activeTabId: string | null
  private splitTabId: string | null = null
  private settings: BrowserSettings
  private zoomLevels: Record<string, number>

  private closedTabs: TabState[] = []
  private views = new Map<string, WebContentsView>()
  private peekView: WebContentsView | null = null
  private peekUrl: string | null = null
  private downloads = new Map<string, DownloadStatus>()
  private pendingSaveCredential: PendingCredentialPrompt | null = null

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
    this.faviconCache = new FaviconCache()
    this.sessionMgr = new SessionManager(adblocker, (dl) => {
      this.downloads.set(dl.id, dl)
      this.emitState()
      if (dl.state !== 'progressing') {
        setTimeout(() => {
          this.downloads.delete(dl.id)
          this.emitState()
        }, 12000)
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
    this.zoomLevels = data.zoomLevels || {}

    for (const sp of this.spaces) {
      this.sessionMgr.getSessionForPartition(sp.partition)
    }

    this.registerIPC()
    this.startTimers()
    this.prefetchAllFavicons()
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
    for (const ch of [
      'browser:getState',
      'history:search',
      'import:detect',
      'import:run',
      'import:bookmarksHTML',
      'vault:importCSV',
      'vault:getForPage',
      'vault:list',
      'vault:getDetail',
      'vault:save',
      'vault:delete'
    ]) {
      ipcMain.removeHandler(ch)
    }
    ipcMain.removeAllListeners()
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

  openPinnedShortcut (sourceId: string, rawUrl: string, title?: string): TabState {
    const url = this.normalizeInputURL(rawUrl)
    const existing = this.tabs.find((t) => t.spaceId === this.activeSpaceId && t.sourceId === sourceId)
    if (existing) {
      this.activateTab(existing.id)
      return existing
    }
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const tab: TabState = {
      id,
      spaceId: this.activeSpaceId,
      sourceId,
      title: title || shortTitleFromURL(url),
      url,
      pinned: true,
      pinnedUrl: url,
      sleeping: false,
      loading: true,
      audible: false,
      muted: false,
      canGoBack: false,
      canGoForward: false,
      scrollY: 0,
      lastActive: Date.now()
    }
    this.tabs.push(tab)
    this.activateTab(id)
    return tab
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

  unloadShortcutTab (tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId)
    if (!tab) return
    if (this.splitTabId === tabId) this.splitTabId = null
    this.destroyTabView(tab.id)
    tab.sleeping = true
    tab.loading = false
    tab.audible = false
    tab.capturingMedia = false
    if (tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
    }
    if (this.activeTabId === tabId) {
      this.activeTabId = null
      const next = this.tabs.find((t) => t.spaceId === this.activeSpaceId && !t.sleeping && t.id !== tabId)
      if (next) {
        this.activateTab(next.id)
        return
      }
    }
    this.layoutViews()
    this.persistAndEmit()
  }

  closeTab (tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId)
    if (idx === -1) return
    const tab = this.tabs[idx]

    if (tab.pinned && tab.pinnedUrl && tab.url !== tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
      const view = this.views.get(tab.id)
      if (view && !view.webContents.isDestroyed()) {
        void view.webContents.loadURL(tab.pinnedUrl)
      }
      this.persistAndEmit()
      return
    }

    // Pinned Favorite/Folder item: unload its WebView to sleep instead of deleting, and switch focus
    if (tab.sourceId) {
      if (this.splitTabId === tabId) this.splitTabId = null
      this.destroyTabView(tab.id)
      tab.sleeping = true
      tab.loading = false
      tab.audible = false
      if (this.activeTabId === tabId) {
        this.activeTabId = null
        const sameSpace = this.tabs.filter((t) => t.spaceId === this.activeSpaceId && !t.sleeping && t.id !== tabId)
        const next = sameSpace[0]
        if (next) {
          this.activateTab(next.id)
          return
        }
      }
      this.layoutViews()
      this.persistAndEmit()
      return
    }

    if (this.splitTabId === tabId) {
      this.splitTabId = null
    }

    const [closing] = this.tabs.splice(idx, 1)
    this.pushClosedTab(closing)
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

  // CR-09: Reopen last closed tab in current Space (Cmd+Shift+T)
  reopenLastClosedTab (): boolean {
    for (let i = this.closedTabs.length - 1; i >= 0; i--) {
      if (this.closedTabs[i].spaceId === this.activeSpaceId) {
        const [item] = this.closedTabs.splice(i, 1)
        const restored: TabState = {
          ...item,
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sleeping: false,
          loading: true,
          lastActive: Date.now()
        }
        this.tabs.push(restored)
        this.activateTab(restored.id)
        return true
      }
    }
    return false
  }

  private pushClosedTab (tab: TabState): void {
    if (!tab.url) return
    this.closedTabs.push({ ...tab, sleeping: true, loading: false, audible: false })
    if (this.closedTabs.length > MAX_CLOSED_TABS * 3) {
      this.closedTabs.shift()
    }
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

  // CR-04: Per-domain Zoom
  adjustZoom (delta: number, reset = false): void {
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    if (!tab || !view || view.webContents.isDestroyed()) return

    const host = hostFromUrl(tab.url)
    const current = view.webContents.getZoomLevel()
    const next = reset ? 0 : Math.max(-3, Math.min(4, Number((current + delta).toFixed(2))))
    view.webContents.setZoomLevel(next)
    if (host) {
      if (next === 0) delete this.zoomLevels[host]
      else this.zoomLevels[host] = next
      this.store.scheduleSave(this.snapshotForPersist())
    }
    const pct = Math.round(Math.pow(1.2, next) * 100)
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.send('shortcut:toast', `Zoom ${pct}%`)
    }
  }

  private applySavedZoom (wc: Electron.WebContents, rawUrl: string): void {
    const host = hostFromUrl(rawUrl)
    if (!host) return
    const saved = this.zoomLevels[host]
    if (typeof saved === 'number' && !wc.isDestroyed()) {
      wc.setZoomLevel(saved)
    }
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
    this.attachContextMenu(view.webContents)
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
        icon: 'folder',
        color: '#60A5FA',
        items: []
      }
      this.folders.push(folder)
    }
    if (!folder.items.some((i) => i.url === tab.url)) {
      const title = tab.title || shortTitleFromURL(tab.url)
      const item: ShortcutItem = {
        id: `bm-${Date.now()}`,
        title,
        url: tab.url,
        badge: title.slice(0, 2).toUpperCase(),
        favicon: tab.favicon || this.faviconCache.getCachedDataUrl(tab.url)
      }
      folder.items.push(item)
      folder.expanded = true
      this.persistAndEmit()
      void this.faviconCache.prefetchShortcuts([item], () => this.persistAndEmit())
    }
  }

  private prefetchAllFavicons (): void {
    const all: ShortcutItem[] = [...this.favorites]
    for (const f of this.folders) {
      all.push(...f.items)
    }
    void this.faviconCache.prefetchShortcuts(all, () => this.persistAndEmit())
  }

  private getProtectedReason (tab: TabState): string | undefined {
    if (tab.audible) return 'audio'
    if (tab.capturingMedia) return 'mic/cam'
    const host = hostFromUrl(tab.url)
    if (host && WHITELISTED_HOST_PATTERNS.some((p) => host === p || host.endsWith('.' + p))) {
      return 'meeting'
    }
    return undefined
  }

  // CR-03: External Protocol Handler
  private async handleExternalProtocol (rawUrl: string): Promise<boolean> {
    if (!rawUrl) return false
    if (/^(https?|file|about|blob|data):/i.test(rawUrl)) return false
    try {
      const parsed = new URL(rawUrl)
      const proto = parsed.protocol.replace(/:$/, '')
      const choice = await dialog.showMessageBox({
        type: 'question',
        buttons: ['Open App', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
        title: 'Open External Application?',
        message: `Enteng wants to open "${proto}://" link in an external application.`,
        detail: rawUrl.slice(0, 140)
      })
      if (choice.response === 0) {
        await shell.openExternal(rawUrl)
      }
    } catch {
      // ignore malformed protocol
    }
    return true
  }

  // CR-02: Native Right-Click Context Menu
  private attachContextMenu (wc: Electron.WebContents): void {
    wc.on('context-menu', (_event, params) => {
      const template: MenuItemConstructorOptions[] = []

      if (params.linkURL) {
        template.push(
          {
            label: 'Open Link in New Tab',
            click: () => this.openTab(params.linkURL, true)
          },
          {
            label: 'Open Link in Peek',
            click: () => this.openPeek(params.linkURL)
          },
          {
            label: 'Copy Link Address',
            click: () => clipboard.writeText(params.linkURL)
          },
          { type: 'separator' }
        )
      }

      if (params.mediaType === 'image' && params.srcURL) {
        template.push(
          {
            label: 'Save Image As...',
            click: () => wc.downloadURL(params.srcURL)
          },
          {
            label: 'Copy Image Address',
            click: () => clipboard.writeText(params.srcURL)
          },
          { type: 'separator' }
        )
      }

      if (params.isEditable) {
        template.push(
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          { type: 'separator' }
        )
      } else if (params.selectionText) {
        template.push({ role: 'copy' }, { type: 'separator' })
      }

      template.push(
        {
          label: 'Back',
          enabled: wc.navigationHistory.canGoBack(),
          click: () => wc.navigationHistory.goBack()
        },
        {
          label: 'Forward',
          enabled: wc.navigationHistory.canGoForward(),
          click: () => wc.navigationHistory.goForward()
        },
        {
          label: 'Reload',
          click: () => wc.reload()
        },
        { type: 'separator' },
        {
          label: 'Inspect Element',
          click: () => wc.inspectElement(params.x, params.y)
        }
      )

      Menu.buildFromTemplate(template).popup()
    })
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
    this.attachContextMenu(wc)

    // CR-03: External protocol handler on navigation
    wc.on('will-navigate', (event, url) => {
      if (!/^(https?|file|about|blob|data):/i.test(url)) {
        event.preventDefault()
        void this.handleExternalProtocol(url)
      }
    })

    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!url) return { action: 'deny' }
      if (!/^(https?|file|about|blob|data):/i.test(url)) {
        void this.handleExternalProtocol(url)
        return { action: 'deny' }
      }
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
      this.applySavedZoom(wc, tab.url)
      this.history.recordVisit(tab.url, tab.title)
      this.persistAndEmit()
    })

    wc.on('did-navigate', (_e, url) => {
      tab.url = url
      tab.canGoBack = wc.navigationHistory.canGoBack()
      tab.canGoForward = wc.navigationHistory.canGoForward()
      tab.protectedReason = this.getProtectedReason(tab)
      this.applySavedZoom(wc, url)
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
        if (tab.sourceId) {
          const fav = this.favorites.find((f) => f.id === tab.sourceId)
          if (fav) fav.favicon = favicons[0]
          for (const fld of this.folders) {
            const bm = fld.items.find((i) => i.id === tab.sourceId)
            if (bm) bm.favicon = favicons[0]
          }
        }
        this.emitState()
      }
    })

    wc.on('audio-state-changed', (e) => {
      tab.audible = e.audible
      tab.protectedReason = this.getProtectedReason(tab)
      this.emitState()
    })

    wc.on('did-finish-load', () => {
      this.applySavedZoom(wc, tab.url)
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
      } else if (key === 't' && input.shift && !input.alt) {
        event.preventDefault()
        this.reopenLastClosedTab()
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
      } else if (key === 'i' && input.alt && !input.shift) {
        event.preventDefault()
        if (wc.isDevToolsOpened()) wc.closeDevTools()
        else wc.openDevTools({ mode: 'detach' })
      } else if ((key === '=' || key === '+') && !input.alt) {
        event.preventDefault()
        this.adjustZoom(0.5)
      } else if (key === '-' && !input.alt) {
        event.preventDefault()
        this.adjustZoom(-0.5)
      } else if (key === '0' && !input.alt) {
        event.preventDefault()
        this.adjustZoom(0, true)
      }
    })
  }

  private showSidebarContextMenu (opts: {
    tabId?: string
    sourceId?: string
    url?: string
    title?: string
  }): void {
    const tab = opts.tabId
      ? this.tabs.find((t) => t.id === opts.tabId)
      : opts.sourceId
        ? this.tabs.find((t) => t.spaceId === this.activeSpaceId && t.sourceId === opts.sourceId)
        : undefined

    const targetUrl = tab?.url || opts.url || ''
    const spaceFolders = this.folders.filter((f) => f.spaceId === this.activeSpaceId)
    const template: MenuItemConstructorOptions[] = []

    if (tab && this.activeTabId && tab.id !== this.activeTabId) {
      template.push({
        label: this.splitTabId === tab.id ? 'Close Split' : 'Open as Split',
        click: () => this.toggleSplitTab(tab.id)
      })
    } else if (opts.sourceId && targetUrl && this.activeTabId) {
      template.push({
        label: 'Open as Split',
        click: () => {
          const opened = this.openPinnedShortcut(opts.sourceId!, targetUrl, opts.title)
          if (opened.id !== this.activeTabId) {
            this.toggleSplitTab(opened.id)
          }
        }
      })
    }

    if (targetUrl) {
      template.push({
        label: 'Duplicate',
        click: () => this.openTab(targetUrl, true)
      })
    }

    if (spaceFolders.length > 0 && targetUrl) {
      template.push(
        { type: 'separator' },
        {
          label: 'Move to Folder',
          submenu: spaceFolders.map((fld) => ({
            label: fld.name,
            click: () => {
              if (tab) {
                if (!fld.items.some((i) => i.url === tab.url)) {
                  const item: ShortcutItem = {
                    id: `bm-${Date.now()}`,
                    title: tab.title || shortTitleFromURL(tab.url),
                    url: tab.url,
                    badge: (tab.title || shortTitleFromURL(tab.url)).slice(0, 2).toUpperCase(),
                    favicon: tab.favicon || this.faviconCache.getCachedDataUrl(tab.url)
                  }
                  fld.items.push(item)
                  fld.expanded = true
                  this.persistAndEmit()
                }
              } else if (opts.sourceId) {
                const title = opts.title || shortTitleFromURL(targetUrl)
                if (!fld.items.some((i) => i.url === targetUrl)) {
                  fld.items.push({
                    id: `bm-${Date.now()}`,
                    title,
                    url: targetUrl,
                    badge: title.slice(0, 2).toUpperCase(),
                    favicon: this.faviconCache.getCachedDataUrl(targetUrl)
                  })
                  fld.expanded = true
                  this.persistAndEmit()
                }
              }
            }
          }))
        }
      )
    }

    if (targetUrl) {
      template.push({
        label: 'Add to Favorites',
        click: () => {
          if (!this.favorites.some((f) => f.url === targetUrl)) {
            const title = (tab?.title || opts.title || shortTitleFromURL(targetUrl)).slice(0, 24)
            const item: ShortcutItem = {
              id: `fav-${Date.now()}`,
              title,
              url: targetUrl,
              badge: title.slice(0, 2).toUpperCase(),
              favicon: tab?.favicon || this.faviconCache.getCachedDataUrl(targetUrl)
            }
            this.favorites.push(item)
            this.persistAndEmit()
          }
        }
      })
      template.push(
        { type: 'separator' },
        {
          label: 'Copy Link',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            clipboard.writeText(targetUrl)
            if (!this.uiView.webContents.isDestroyed()) {
              this.uiView.webContents.send('shortcut:toast', 'URL copied to clipboard')
            }
          }
        }
      )
    }

    if (tab && tab.pinned && tab.pinnedUrl) {
      template.push({
        label: 'Reset to Pinned URL',
        click: () => {
          tab.url = tab.pinnedUrl!
          const view = this.views.get(tab.id)
          if (view && !view.webContents.isDestroyed()) {
            void view.webContents.loadURL(tab.pinnedUrl!)
          }
          this.persistAndEmit()
        }
      })
    }

    if (tab && !tab.sleeping) {
      template.push({
        label: tab.muted ? 'Unmute Site' : 'Mute Site',
        click: () => {
          tab.muted = !tab.muted
          const view = this.views.get(tab.id)
          if (view && !view.webContents.isDestroyed()) {
            view.webContents.setAudioMuted(tab.muted)
          }
          this.persistAndEmit()
        }
      })
      if (tab.id !== this.activeTabId) {
        template.push({
          label: 'Sleep Tab',
          click: () => this.sleepTab(tab.id)
        })
      }
    }

    if (tab) {
      template.push(
        { type: 'separator' },
        {
          label: tab.sourceId ? 'Close Active Tab' : 'Close',
          accelerator: 'CmdOrCtrl+W',
          click: () => this.closeTab(tab.id)
        }
      )
    }

    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup()
    }
  }

  private showFolderContextMenu (folderId: string): void {
    const fld = this.folders.find((f) => f.id === folderId)
    if (!fld) return

    const colors: Array<{ label: string; hex: string }> = [
      { label: 'Default (Gray)', hex: '#9396A2' },
      { label: 'Emerald', hex: '#34D399' },
      { label: 'Blue', hex: '#60A5FA' },
      { label: 'Purple', hex: '#A78BFA' },
      { label: 'Amber', hex: '#FBBF24' },
      { label: 'Pink', hex: '#F472B6' },
      { label: 'Rose', hex: '#FB7185' },
      { label: 'Orange', hex: '#FB923C' }
    ]

    const icons: Array<{ label: string; key: string }> = [
      { label: 'Folder', key: 'folder' },
      { label: 'Git / Code', key: 'git-branch' },
      { label: 'AI / Sparkles', key: 'sparkles' },
      { label: 'Docs', key: 'file-text' },
      { label: 'Cloud', key: 'cloud' },
      { label: 'Design', key: 'palette' },
      { label: 'Chat', key: 'message-circle' },
      { label: 'Tools', key: 'tool' }
    ]

    const template: MenuItemConstructorOptions[] = [
      {
        label: 'Rename...',
        click: () => {
          if (!this.uiView.webContents.isDestroyed()) {
            this.uiView.webContents.focus()
            this.uiView.webContents.send('shortcut:renameFolder', fld.id)
          }
        }
      },
      {
        label: 'Color Accent',
        submenu: colors.map((c) => ({
          label: c.label,
          type: 'radio',
          checked: (fld.color || '#9396A2').toLowerCase() === c.hex.toLowerCase(),
          click: () => {
            fld.color = c.hex
            this.persistAndEmit()
          }
        }))
      },
      {
        label: 'Change Icon...',
        submenu: icons.map((ic) => ({
          label: ic.label,
          type: 'radio',
          checked: (fld.icon || 'folder') === ic.key,
          click: () => {
            fld.icon = ic.key
            this.persistAndEmit()
          }
        }))
      },
      { type: 'separator' },
      {
        label: 'New Tab in Folder',
        click: () => {
          const tab = this.openTab('https://www.google.com', true)
          fld.expanded = true
          this.persistAndEmit()
          void tab
        }
      },
      {
        label: 'Duplicate Folder',
        click: () => {
          this.folders.push({
            id: `fld-${Date.now()}`,
            name: `${fld.name} Copy`,
            spaceId: fld.spaceId,
            expanded: fld.expanded,
            icon: fld.icon,
            color: fld.color,
            items: fld.items.map((it) => ({ ...it, id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }))
          })
          this.persistAndEmit()
        }
      },
      {
        label: 'Move to Space',
        submenu: this.spaces.map((sp) => ({
          label: sp.name,
          type: 'radio',
          checked: fld.spaceId === sp.id,
          click: () => {
            fld.spaceId = sp.id
            this.persistAndEmit()
          }
        }))
      },
      { type: 'separator' },
      {
        label: 'Copy All Links',
        enabled: fld.items.length > 0,
        click: () => {
          clipboard.writeText(fld.items.map((i) => i.url).join('\n'))
          if (!this.uiView.webContents.isDestroyed()) {
            this.uiView.webContents.send('shortcut:toast', `Copied ${fld.items.length} link(s)`)
          }
        }
      },
      { type: 'separator' },
      {
        label: 'Delete Folder',
        click: () => {
          const idx = this.folders.findIndex((f) => f.id === fld.id)
          if (idx !== -1) {
            this.folders.splice(idx, 1)
            this.persistAndEmit()
          }
        }
      }
    ]

    Menu.buildFromTemplate(template).popup()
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
      this.prefetchAllFavicons()
      this.persistAndEmit()
      return res
    })
    ipcMain.handle('import:bookmarksHTML', async () => {
      const pick = await dialog.showOpenDialog({
        title: 'Import Bookmarks HTML (Dia / Chrome / Arc / Firefox)',
        filters: [{ name: 'HTML Files', extensions: ['html', 'htm'] }],
        properties: ['openFile']
      })
      if (pick.canceled || pick.filePaths.length === 0) {
        return { foldersImported: 0, bookmarksImported: 0 }
      }
      const html = fs.readFileSync(pick.filePaths[0], 'utf-8')
      const res = importBookmarksHTML(html, this.activeSpaceId, this.folders)
      this.prefetchAllFavicons()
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
    ipcMain.handle('vault:list', (_e, query: string) => this.vault.listAll(query))
    ipcMain.handle('vault:getDetail', (_e, id: string) => this.vault.getDetail(id))
    ipcMain.handle(
      'vault:save',
      (_e, payload: { id: string | null; origin: string; username: string; password: string; note?: string }) => {
        const res = this.vault.upsertCredential(
          payload.id,
          payload.origin,
          payload.username,
          payload.password,
          payload.note
        )
        this.emitState()
        return res
      }
    )
    ipcMain.handle('vault:delete', (_e, id: string) => {
      const ok = this.vault.deleteCredential(id)
      this.emitState()
      return ok
    })

    // CR-11: Password Vault Auto-Save Prompt
    ipcMain.on('vault:offerSave', (e, payload: { username: string; password: string }) => {
      const pageUrl = e.sender.getURL()
      const host = hostFromUrl(pageUrl)
      if (!host || !payload?.password) return
      if (this.vault.hasExactCredential(pageUrl, payload.username, payload.password)) return
      this.pendingSaveCredential = {
        origin: pageUrl,
        host,
        username: payload.username,
        password: payload.password
      }
      this.emitState()
    })
    ipcMain.on(
      'vault:confirmSave',
      (_e, override?: { origin?: string; username?: string; password?: string }) => {
        if (!this.pendingSaveCredential) return
        const origin = override?.origin?.trim() || this.pendingSaveCredential.origin
        const username = override?.username !== undefined ? override.username.trim() : this.pendingSaveCredential.username
        const password = override?.password || this.pendingSaveCredential.password
        this.vault.saveCredential(origin, username, password)
        this.pendingSaveCredential = null
        this.emitState()
      }
    )
    ipcMain.on('vault:dismissSave', () => {
      this.pendingSaveCredential = null
      this.emitState()
    })

    // CR-08: Drag & Drop Tab / Favorite / Folder management
    ipcMain.on('browser:reorderTab', (_e, fromId: string, toId: string) => {
      const fromIdx = this.tabs.findIndex((t) => t.id === fromId)
      const toIdx = this.tabs.findIndex((t) => t.id === toId)
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return
      const [moved] = this.tabs.splice(fromIdx, 1)
      this.tabs.splice(toIdx, 0, moved)
      this.persistAndEmit()
    })
    ipcMain.on('browser:reorderFavorite', (_e, fromId: string, toId: string) => {
      const fromIdx = this.favorites.findIndex((f) => f.id === fromId)
      const toIdx = this.favorites.findIndex((f) => f.id === toId)
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return
      const [moved] = this.favorites.splice(fromIdx, 1)
      this.favorites.splice(toIdx, 0, moved)
      this.persistAndEmit()
    })
    ipcMain.on('browser:moveTabToFolder', (_e, tabId: string, folderId: string) => {
      const tab = this.tabs.find((t) => t.id === tabId)
      const fld = this.folders.find((f) => f.id === folderId)
      if (!tab || !fld) return
      if (!fld.items.some((i) => i.url === tab.url)) {
        const item: ShortcutItem = {
          id: `bm-${Date.now()}`,
          title: tab.title || shortTitleFromURL(tab.url),
          url: tab.url,
          badge: (tab.title || shortTitleFromURL(tab.url)).slice(0, 2).toUpperCase(),
          favicon: tab.favicon || this.faviconCache.getCachedDataUrl(tab.url)
        }
        fld.items.push(item)
        fld.expanded = true
        this.persistAndEmit()
        void this.faviconCache.prefetchShortcuts([item], () => this.persistAndEmit())
      }
    })
    ipcMain.on('browser:moveTabToFavorites', (_e, tabId: string) => {
      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab || !tab.url) return
      if (!this.favorites.some((f) => f.url === tab.url)) {
        const title = tab.title || shortTitleFromURL(tab.url)
        const item: ShortcutItem = {
          id: `fav-${Date.now()}`,
          title: title.slice(0, 24),
          url: tab.url,
          badge: title.slice(0, 2).toUpperCase(),
          favicon: tab.favicon || this.faviconCache.getCachedDataUrl(tab.url)
        }
        this.favorites.push(item)
        this.persistAndEmit()
        void this.faviconCache.prefetchShortcuts([item], () => this.persistAndEmit())
      }
    })

    // CR-10: Downloads Shelf actions
    ipcMain.on('downloads:showInFinder', (_e, id: string) => {
      const dl = this.downloads.get(id)
      if (dl?.savePath) shell.showItemInFolder(dl.savePath)
    })
    ipcMain.on('downloads:open', (_e, id: string) => {
      const dl = this.downloads.get(id)
      if (dl?.savePath) void shell.openPath(dl.savePath)
    })
    ipcMain.on('downloads:clear', () => {
      this.downloads.clear()
      this.emitState()
    })

    ipcMain.on('browser:openTab', (_e, url: string) => this.openTab(url, true))
    ipcMain.on('browser:openShortcut', (_e, sourceId: string, url: string, title: string) =>
      this.openPinnedShortcut(sourceId, url, title)
    )
    ipcMain.on('browser:unloadShortcut', (_e, tabId: string) => this.unloadShortcutTab(tabId))
    ipcMain.on(
      'sidebar:contextMenu',
      (_e, opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) => {
        this.showSidebarContextMenu(opts)
      }
    )
    ipcMain.on('sidebar:folderContextMenu', (_e, folderId: string) => {
      this.showFolderContextMenu(folderId)
    })
    ipcMain.on('browser:renameFolder', (_e, folderId: string, newName: string) => {
      const fld = this.folders.find((f) => f.id === folderId)
      const clean = newName.trim()
      if (fld && clean) {
        fld.name = clean
        this.persistAndEmit()
      }
    })
    ipcMain.on('browser:selectTab', (_e, tabId: string) => this.activateTab(tabId))
    ipcMain.on('browser:toggleSplit', (_e, tabId: string) => this.toggleSplitTab(tabId))
    ipcMain.on('browser:closeTab', (_e, tabId: string) => this.closeTab(tabId))
    ipcMain.on('browser:reopenClosedTab', () => this.reopenLastClosedTab())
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
        const item: ShortcutItem = {
          id: `fav-${Date.now()}`,
          title: title.slice(0, 20),
          url: tab.url,
          badge: title.trim().slice(0, 2).toUpperCase() || '★',
          favicon: tab.favicon || this.faviconCache.getCachedDataUrl(tab.url)
        }
        this.favorites.push(item)
        this.persistAndEmit()
        void this.faviconCache.prefetchShortcuts([item], () => this.persistAndEmit())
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
        icon: 'folder',
        color: '#60A5FA',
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
    ipcMain.on('browser:copyURL', () => {
      const copied = this.copyActiveURL()
      if (copied && !this.uiView.webContents.isDestroyed()) {
        this.uiView.webContents.send('shortcut:toast', 'URL copied to clipboard')
      }
    })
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
      settings: this.settings,
      zoomLevels: this.zoomLevels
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
      vaultCount: this.vault.count(),
      pendingSaveCredential: this.pendingSaveCredential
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

function hostFromUrl (rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return null
  }
}

function shortTitleFromURL (raw: string): string {
  return hostFromUrl(raw)?.replace(/^www\./, '') || raw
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
