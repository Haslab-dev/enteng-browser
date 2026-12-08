import { app, BaseWindow, clipboard, ipcMain, WebContentsView } from 'electron'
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
import { SessionManager } from './sessionManager'
import { PersistedData, StateStore } from './store'

const TOOLBAR_HEIGHT = 44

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

  private spaces: Space[]
  private activeSpaceId: string
  private favorites: ShortcutItem[]
  private folders: BookmarkFolder[]
  private tabs: TabState[]
  private activeTabId: string | null
  private settings: BrowserSettings

  private views = new Map<string, WebContentsView>()
  private downloads = new Map<string, DownloadStatus>()
  private commandBarOpen = false
  private findInPageOpen = false
  private sleepTimer: NodeJS.Timeout | null = null
  private memTimer: NodeJS.Timeout | null = null
  private lastMemory: MemoryStats = { activeTabs: 0, sleepingTabs: 0, totalMemoryMB: 0 }

  constructor (win: BaseWindow, uiView: WebContentsView, store: StateStore, adblocker: AdblockManager) {
    this.win = win
    this.uiView = uiView
    this.store = store
    this.adblocker = adblocker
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

    // Ensure every space session is initialized (with adblocker & permissions)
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
    this.store.saveNow(this.snapshotForPersist())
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

    const activeView = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    if (!activeView) return

    // When Command Bar or Find-in-Page overlay is open, keep webview below or behind UI
    // Note: in Electron BaseWindow, later-added child views are on top; we keep uiView on top
    // only when overlays are open, otherwise we size WebContentsView to the content area.
    const sidebarW = this.settings.sidebarVisible ? this.settings.sidebarWidth : 0
    const bounds = {
      x: sidebarW,
      y: TOOLBAR_HEIGHT,
      width: Math.max(0, winW - sidebarW),
      height: Math.max(0, winH - TOOLBAR_HEIGHT)
    }
    activeView.setBounds(bounds)
  }

  setOverlayState (commandBar: boolean, findBar: boolean): void {
    this.commandBarOpen = commandBar
    this.findInPageOpen = findBar
    this.syncZOrder()
  }

  private syncZOrder (): void {
    // Ensure uiView stays on top when Command Bar or Find-in-Page overlay is active
    if (this.commandBarOpen || this.findInPageOpen) {
      this.win.contentView.addChildView(this.uiView)
    } else if (this.activeTabId) {
      const activeView = this.views.get(this.activeTabId)
      if (activeView) {
        this.win.contentView.addChildView(activeView)
      }
    }
  }

  openTab (rawInput: string, focus = true): TabState {
    const url = normalizeInputURL(rawInput)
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

    // Hide previous active view
    if (this.activeTabId && this.activeTabId !== tabId) {
      const prevView = this.views.get(this.activeTabId)
      if (prevView) {
        prevView.setVisible(false)
      }
    }

    this.activeSpaceId = tab.spaceId
    this.activeTabId = tab.id
    tab.lastActive = Date.now()

    const view = this.ensureTabView(tab)
    view.setVisible(true)
    this.layoutViews()
    this.syncZOrder()
    if (!this.commandBarOpen && !this.findInPageOpen) {
      view.webContents.focus()
    }

    this.persistAndEmit()
  }

  closeTab (tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId)
    if (idx === -1) return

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
    this.persistAndEmit()
  }

  navigateActive (rawInput: string): void {
    const url = normalizeInputURL(rawInput)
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

  sleepTab (tabId: string): void {
    if (tabId === this.activeTabId) return
    const tab = this.tabs.find((t) => t.id === tabId)
    if (!tab || tab.sleeping) return
    this.destroyTabView(tab.id)
    tab.sleeping = true
    tab.loading = false
    tab.audible = false
    this.persistAndEmit()
  }

  sleepIdleTabs (forceAllInactive = false): number {
    const now = Date.now()
    const maxIdleMs = this.settings.autoSleepMinutes * 60 * 1000
    let slept = 0

    for (const tab of this.tabs) {
      if (tab.id === this.activeTabId || tab.sleeping) continue
      const reason = this.getProtectedReason(tab)
      tab.protectedReason = reason
      if (reason) continue

      if (forceAllInactive || (maxIdleMs > 0 && now - tab.lastActive >= maxIdleMs)) {
        this.destroyTabView(tab.id)
        tab.sleeping = true
        tab.loading = false
        tab.audible = false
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
    try {
      const host = new URL(tab.url).hostname.toLowerCase()
      if (WHITELISTED_HOST_PATTERNS.some((p) => host === p || host.endsWith('.' + p))) {
        return 'meeting'
      }
    } catch {
      // ignore invalid URL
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

    // OAuth popups & target="_blank" handling
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!url) return { action: 'deny' }
      // Allow real OAuth/auth popups as small child windows so postMessage/opener works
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
      // Regular target="_blank" opens as a new tab in Enteng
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
      this.persistAndEmit()
    })

    wc.on('did-navigate', (_e, url) => {
      tab.url = url
      tab.canGoBack = wc.navigationHistory.canGoBack()
      tab.canGoForward = wc.navigationHistory.canGoForward()
      tab.protectedReason = this.getProtectedReason(tab)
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
    ipcMain.on('browser:openTab', (_e, url: string) => this.openTab(url, true))
    ipcMain.on('browser:selectTab', (_e, tabId: string) => this.activateTab(tabId))
    ipcMain.on('browser:closeTab', (_e, tabId: string) => this.closeTab(tabId))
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

    // Active tab navigation controls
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
    ipcMain.on('tab:toggleMute', () => {
      const tab = this.tabs.find((t) => t.id === this.activeTabId)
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
    ipcMain.on('ui:overlayState', (_e, commandBar: boolean, findBar: boolean) => {
      this.setOverlayState(commandBar, findBar)
    })
    ipcMain.on('tab:scrollY', (e, y: number) => {
      for (const [id, view] of this.views.entries()) {
        if (view.webContents.id === e.sender.id) {
          const tab = this.tabs.find((t) => t.id === id)
          if (tab) tab.scrollY = y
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
      memory: this.lastMemory,
      downloads: Array.from(this.downloads.values())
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
}

function normalizeInputURL (raw: string): string {
  const s = raw.trim()
  if (!s) return 'https://www.google.com'
  if (/^(https?|file):\/\//i.test(s)) return s
  if (!s.includes(' ') && (s.includes('.') || s.startsWith('localhost'))) {
    return `https://${s}`
  }
  return `https://www.google.com/search?q=${encodeURIComponent(s)}`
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
