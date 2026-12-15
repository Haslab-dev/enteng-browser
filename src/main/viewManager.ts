import { ClipboardItem, WebContents, WebContentsView, app, BaseWindow, clipboard, dialog, nativeTheme } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import {
  AppStateSnapshot,
  BookmarkFolder,
  BrowserSettings,
  DownloadStatus,
  MemoryStats,
  PendingCredentialPrompt,
  PermissionDecision,
  ReaderArticle,
  ShortcutItem,
  Space,
  TabState,
  WebAuthnPromptState,
  WorkspacePreset
} from '../shared/types'
import * as bookmarkOps from './bookmarkOps'
import {
  BrowserWindowController,
  CONTENT_INSET,
  MAX_CLOSED_TABS,
  PendingPermissionEntry,
  SharedServices,
  SidebarContextMenuOpts,
  TOOLBAR_HEIGHT,
  TOPBAR_TABSTRIP_HEIGHT,
  VIEW_CORNER_RADIUS,
  WHITELISTED_HOST_PATTERNS
} from './browserTypes'
import {
  extractReaderFromWebContents,
  hostFromUrl,
  shortTitleFromURL,
  tryAutoPip
} from './contentTools'
import { buildAndShowFolderContextMenu, buildAndShowSidebarContextMenu } from './contextMenus'
import { registerGlobalIPC } from './globalIpc'
import { permissionHumanLabel } from './sessionManager'
import { PersistedData } from './store'
import { createTabWebContentsView } from './tabViewFactory'

export type { SharedAppData, SharedServices } from './browserTypes'
export { createSharedServices } from './sharedServices'

export class BrowserManager implements BrowserWindowController {
  readonly windowId: string
  readonly isPrivate: boolean
  readonly win: BaseWindow
  readonly uiView: WebContentsView
  readonly services: SharedServices
  private privateSpace: Space | null = null

  activeSpaceId: string
  tabs: TabState[]
  activeTabId: string | null
  splitTabId: string | null = null
  private closedTabs: TabState[] = []
  readonly views = new Map<string, WebContentsView>()
  private peekView: WebContentsView | null = null
  // CR-001: public — shortcutHandler reads this on the keystroke hot path
  // (before-input-event) instead of paying a full buildSnapshot() per key.
  peekUrl: string | null = null
  pendingSaveCredential: PendingCredentialPrompt | null = null
  pendingPermissionQueue: PendingPermissionEntry[] = []
  webauthnPrompt: WebAuthnPromptState | null = null
  overlayOpen = false
  private scratchpadSplitWidth = 0
  private mruTabIds: string[] = []
  private sleepTimer: NodeJS.Timeout | null = null
  private memTimer: NodeJS.Timeout | null = null
  private lastMemory: MemoryStats = { activeTabs: 0, sleepingTabs: 0, totalMemoryMB: 0 }
  private highCpuChecks = new Map<string, number>()
  private lastBloatWarnedAt = new Map<string, number>()
  private ignoredBloatTabs = new Set<string>()
  private lastCapturedPng: Buffer | null = null

  private get spaces (): Space[] {
    return this.privateSpace ? [this.privateSpace] : this.services.shared.spaces
  }
  private get favorites (): ShortcutItem[] {
    return this.services.shared.favorites
  }
  private get folders (): BookmarkFolder[] {
    return this.services.shared.folders
  }
  private get settings (): BrowserSettings {
    return this.services.shared.settings
  }
  private get zoomLevels (): Record<string, number> {
    return this.services.shared.zoomLevels
  }
  private get permissions (): Record<string, Record<string, PermissionDecision>> {
    return this.services.shared.permissions
  }
  private get downloadHistory (): DownloadStatus[] {
    return this.services.shared.downloadHistory
  }

  constructor (
    windowId: string,
    win: BaseWindow,
    uiView: WebContentsView,
    services: SharedServices,
    opts?: { isPrivate?: boolean }
  ) {
    this.windowId = windowId
    this.isPrivate = Boolean(opts?.isPrivate)
    this.win = win
    this.uiView = uiView
    this.services = services

    if (this.isPrivate) {
      this.privateSpace = {
        id: `private-${windowId}`,
        name: 'Private',
        accent: '#A78BFA',
        partition: `incognito-${windowId}`
      }
      this.activeSpaceId = this.privateSpace.id
      this.tabs = []
      this.activeTabId = null
      this.services.sessionMgr.getSessionForPartition(this.privateSpace.partition)
    } else {
      if (!this.services.consumedInitialTabs) {
        this.services.consumedInitialTabs = true
        this.activeSpaceId = this.services.shared.activeSpaceId
        this.tabs = this.services.initialTabs
        this.activeTabId = this.services.initialActiveTabId
      } else {
        const prefId = this.settings.newWindowSpaceId
        const validPref = prefId && this.services.shared.spaces.some((s) => s.id === prefId)
        this.activeSpaceId = validPref ? prefId : this.services.shared.activeSpaceId
        this.tabs = []
        this.activeTabId = null
      }
    }

    this.startTimers()
    if (!this.isPrivate) {
      this.prefetchAllFavicons()
    }
  }

  static registerGlobalIPC (services: SharedServices): void {
    registerGlobalIPC(services)
  }

  ownsWebContents (wcId: number): boolean {
    if (!this.uiView.webContents.isDestroyed() && this.uiView.webContents.id === wcId) return true
    if (this.peekView && !this.peekView.webContents.isDestroyed() && this.peekView.webContents.id === wcId) return true
    for (const view of this.views.values()) {
      if (!view.webContents.isDestroyed() && view.webContents.id === wcId) return true
    }
    return false
  }

  sendDownloadProgress (dl: DownloadStatus): void {
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.send('browser:download-progress', dl)
    }
  }

  enqueuePermission (
    origin: string,
    permKey: string,
    webContentsId: number,
    callback: (allow: boolean) => void
  ): void {
    const host = hostFromUrl(origin) || origin
    this.pendingPermissionQueue.push({
      prompt: {
        id: `perm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        origin,
        host,
        permission: permKey,
        label: permissionHumanLabel(permKey)
      },
      webContentsId,
      callback
    })
    this.emitState()
  }

  emitStatePublic (): void {
    this.emitState()
  }

  sendShortcut (channel: string, payload?: unknown): void {
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.focus()
      this.uiView.webContents.send(channel, payload)
    }
  }

  sendToast (msg: string): void {
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.send('shortcut:toast', msg)
    }
  }

  toggleUiDevTools (): void {
    if (!this.uiView.webContents.isDestroyed()) {
      this.uiView.webContents.toggleDevTools()
    }
  }

  initFirstView (initialUrl?: string): void {
    this.layoutViews()
    if (initialUrl) {
      this.openTab(initialUrl, true)
      return
    }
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
    for (const p of this.pendingPermissionQueue) {
      try {
        p.callback(false)
      } catch {
        // ignore
      }
    }
    this.pendingPermissionQueue = []
    if (!this.isPrivate) {
      this.services.store.saveNow(this.snapshotForPersist())
      this.services.history.saveNow()
    } else if (this.privateSpace) {
      void this.services.sessionMgr.clearSessionData(this.privateSpace.partition, { cache: true, cookies: true })
    }
    for (const view of this.views.values()) {
      try {
        view.webContents.close({ waitForBeforeUnload: false })
      } catch {
        // ignore
      }
    }
    this.views.clear()
  }

  layoutViews (): void {
    const [winW, winH] = this.win.getContentSize()
    this.uiView.setBounds({ x: 0, y: 0, width: winW, height: winH })

    const isTopbarMode = this.settings.tabLayout === 'topbar'
    const sidebarVisible = isTopbarMode ? false : this.settings.sidebarVisible
    const sidebarW = sidebarVisible ? this.settings.sidebarWidth : CONTENT_INSET
    const topOffset = isTopbarMode ? TOOLBAR_HEIGHT + TOPBAR_TABSTRIP_HEIGHT : TOOLBAR_HEIGHT
    const availW = Math.max(0, winW - sidebarW - CONTENT_INSET - this.scratchpadSplitWidth)
    const availH = Math.max(0, winH - topOffset - CONTENT_INSET)

    const activeView = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    const splitView =
      this.splitTabId && this.splitTabId !== this.activeTabId ? this.views.get(this.splitTabId) : undefined

    if (activeView && splitView) {
      const leftW = Math.floor(availW / 2) - 3
      const rightW = Math.max(0, availW - leftW - 6)
      activeView.setBounds({ x: sidebarW, y: topOffset, width: leftW, height: availH })
      splitView.setBounds({ x: sidebarW + leftW + 6, y: topOffset, width: rightW, height: availH })
    } else if (activeView) {
      activeView.setBounds({ x: sidebarW, y: topOffset, width: availW, height: availH })
    }

    if (this.peekView) {
      const pw = Math.min(920, Math.round(winW * 0.78))
      const ph = Math.min(680, Math.round(winH * 0.8))
      const px = Math.round((winW - pw) / 2)
      const py = Math.round((winH - ph) / 2) + 18
      this.peekView.setBounds({ x: px, y: py, width: pw, height: ph })
    }
  }

  setOverlayOpen (open: boolean): void {
    if (this.overlayOpen === open) return
    this.overlayOpen = open
    this.syncZOrder()
  }

  setScratchpadSplit (open: boolean): void {
    this.scratchpadSplitWidth = open ? 346 : 0
    this.layoutViews()
  }

  private syncZOrder (): void {
    if (this.overlayOpen) {
      this.win.contentView.addChildView(this.uiView)
      if (this.peekView) this.win.contentView.addChildView(this.peekView)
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
    if (this.peekView) this.win.contentView.addChildView(this.peekView)
  }

  openPinnedShortcut (sourceId: string, rawUrl: string, title?: string): TabState {
    const url = this.normalizeInputURL(rawUrl)
    const existing = this.tabs.find((t) => t.spaceId === this.activeSpaceId && t.sourceId === sourceId)
    if (existing) {
      if (existing.sleeping) existing.url = rawUrl
      this.activateTab(existing.id)
      return existing
    }
    const tab: TabState = {
      id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    this.activateTab(tab.id)
    return tab
  }

  openTab (rawInput: string, focus = true): TabState {
    const url = this.normalizeInputURL(rawInput)
    const tab: TabState = {
      id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    if (focus) this.activateTab(tab.id)
    else this.persistAndEmit()
    return tab
  }

  activateTab (tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId)
    if (!tab) return

    if (this.activeTabId && this.activeTabId !== tabId && this.activeTabId !== this.splitTabId) {
      const prevView = this.views.get(this.activeTabId)
      if (prevView) {
        void tryAutoPip(prevView, true, this.settings.autoPipEnabled !== false)
        prevView.setVisible(false)
      }
    }

    this.activeSpaceId = tab.spaceId
    this.activeTabId = tab.id
    this.mruTabIds = [tab.id, ...this.mruTabIds.filter((id) => id !== tab.id)]
    if (this.splitTabId === tab.id) this.splitTabId = null
    tab.lastActive = Date.now()

    const view = this.ensureTabView(tab)
    view.setVisible(true)
    void tryAutoPip(view, false, this.settings.autoPipEnabled !== false)
    this.enforceActiveTabCap()
    this.layoutViews()
    this.syncZOrder()
    if (!this.overlayOpen && !this.peekView) view.webContents.focus()
    this.persistAndEmit()
  }

  toggleSplitTab (tabId: string): void {
    if (!this.activeTabId || tabId === this.activeTabId) return
    if (this.splitTabId === tabId) {
      this.views.get(tabId)?.setVisible(false)
      this.splitTabId = null
    } else {
      if (this.splitTabId) this.views.get(this.splitTabId)?.setVisible(false)
      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) return
      this.splitTabId = tab.id
      tab.lastActive = Date.now()
      const view = this.ensureTabView(tab)
      view.setVisible(true)
      this.enforceActiveTabCap()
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
    if (tab.pinnedUrl) tab.url = tab.pinnedUrl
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

    if (tab.pinned && tab.pinnedUrl && tab.url !== tab.pinnedUrl && !tab.sourceId) {
      tab.url = tab.pinnedUrl
      const view = this.views.get(tab.id)
      if (view && !view.webContents.isDestroyed()) void view.webContents.loadURL(tab.pinnedUrl)
      this.persistAndEmit()
      return
    }

    if (tab.sourceId) {
      this.unloadShortcutTab(tabId)
      return
    }

    if (this.splitTabId === tabId) this.splitTabId = null
    const [closing] = this.tabs.splice(idx, 1)
    this.mruTabIds = this.mruTabIds.filter((id) => id !== tabId)
    if (closing.url) {
      this.closedTabs.push({ ...closing, sleeping: true, loading: false, audible: false })
      let spaceClosedCount = 0
      for (let i = 0; i < this.closedTabs.length; i++) {
        if (this.closedTabs[i].spaceId === closing.spaceId) spaceClosedCount++
      }
      if (spaceClosedCount > MAX_CLOSED_TABS) {
        const oldestIdx = this.closedTabs.findIndex((c) => c.spaceId === closing.spaceId)
        if (oldestIdx !== -1) this.closedTabs.splice(oldestIdx, 1)
      }
    }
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

  openFavoriteByIndex (indexZeroBased: number): void {
    const fav = this.favorites[indexZeroBased]
    if (fav) {
      this.openPinnedShortcut(fav.id, fav.url, fav.title)
    }
  }

  activateLastTodayTab (): void {
    const todayTabs = this.tabs.filter((t) => t.spaceId === this.activeSpaceId && !t.sourceId)
    const last = todayTabs[todayTabs.length - 1]
    if (last) {
      this.activateTab(last.id)
    } else {
      const spaceTabs = this.tabs.filter((t) => t.spaceId === this.activeSpaceId)
      const tail = spaceTabs[spaceTabs.length - 1]
      if (tail) this.activateTab(tail.id)
    }
  }

  cycleRecentTab (reverse = false): void {
    const spaceTabs = this.tabs.filter((t) => t.spaceId === this.activeSpaceId)
    if (spaceTabs.length <= 1) return
    const curIdx = spaceTabs.findIndex((t) => t.id === this.activeTabId)
    const base = curIdx === -1 ? 0 : curIdx
    const nextIdx = (base + (reverse ? -1 : 1) + spaceTabs.length) % spaceTabs.length
    this.activateTab(spaceTabs[nextIdx].id)
  }

  navigateActive (rawInput: string, targetTabId?: string): void {
    const url = this.normalizeInputURL(rawInput)
    const resolvedId = targetTabId || this.activeTabId
    const tab = resolvedId ? this.tabs.find((t) => t.id === resolvedId) : undefined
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
    if (this.activeTabId) this.views.get(this.activeTabId)?.setVisible(false)
    if (this.splitTabId) {
      this.views.get(this.splitTabId)?.setVisible(false)
      this.splitTabId = null
    }
    this.activeSpaceId = spaceId
    this.activeTabId = null
    const spaceTab = this.tabs.find((t) => t.spaceId === spaceId)
    if (spaceTab) this.activateTab(spaceTab.id)
    else this.persistAndEmit()
  }

  toggleSidebar (): void {
    this.settings.sidebarVisible = !this.settings.sidebarVisible
    this.layoutViews()
    this.persistAndEmit()
  }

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
      if (!this.isPrivate) this.services.store.scheduleSave(this.snapshotForPersist())
    }
    const pct = Math.round(Math.pow(1.2, next) * 100)
    tab.zoomPercent = pct
    this.emitState()
    this.sendToast(`Zoom ${pct}%`)
  }

  private applySavedZoom (wc: WebContents, rawUrl: string): void {
    const host = hostFromUrl(rawUrl)
    if (!host) return
    const saved = this.zoomLevels[host]
    if (typeof saved === 'number' && !wc.isDestroyed()) {
      wc.setZoomLevel(saved)
      const tab = this.tabs.find((t) => t.id === this.activeTabId)
      if (tab) tab.zoomPercent = Math.round(Math.pow(1.2, saved) * 100)
    }
  }

  openPeek (rawUrl: string): void {
    const url = this.normalizeInputURL(rawUrl)
    this.closePeek()
    const space = this.spaces.find((s) => s.id === this.activeSpaceId) || this.spaces[0]
    const sess = this.services.sessionMgr.getSessionForPartition(space.partition)
    const view = new WebContentsView({
      webPreferences: { session: sess, contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    this.peekView = view
    view.setBorderRadius(VIEW_CORNER_RADIUS)
    this.peekUrl = url
    this.win.contentView.addChildView(view)
    this.layoutViews()
    this.syncZOrder()
    void view.webContents.loadURL(url)
    this.emitState()
  }

  closePeek (): void {
    if (!this.peekView) return
    try {
      this.win.contentView.removeChildView(this.peekView)
      if (!this.peekView.webContents.isDestroyed()) this.peekView.webContents.close()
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
    if (url) this.openTab(url, true)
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

    if (slept > 0) this.persistAndEmit()
    return slept
  }

  copyActiveURL (): string | null {
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    if (!tab || !tab.url) return null
    clipboard.writeText(tab.url)
    return tab.url
  }

  async extractReaderFromActiveTab (): Promise<ReaderArticle | null> {
    const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    return view ? extractReaderFromWebContents(view.webContents) : null
  }

  bookmarkActiveTab (): void {
    bookmarkOps.bookmarkActiveTab(this)
  }

  prefetchAllFavicons (): void {
    const all: ShortcutItem[] = [...this.favorites]
    for (const f of this.folders) all.push(...f.items)
    void this.services.faviconCache.prefetchShortcuts(all, () => this.persistAndEmit())
  }

  getProtectedReason (tab: TabState): string | undefined {
    if (tab.audible) return 'audio'
    if (tab.capturingMedia) return 'mic/cam'
    const host = hostFromUrl(tab.url)
    if (host && WHITELISTED_HOST_PATTERNS.some((p) => host === p || host.endsWith('.' + p))) return 'meeting'
    return undefined
  }

  private ensureTabView (tab: TabState): WebContentsView {
    const existing = this.views.get(tab.id)
    if (existing && !existing.webContents.isDestroyed()) return existing

    const space = this.spaces.find((s) => s.id === tab.spaceId) || this.spaces[0]
    return createTabWebContentsView(this, tab, space.partition, (wc, url) => this.applySavedZoom(wc, url))
  }

  showSidebarContextMenu (opts: SidebarContextMenuOpts): void {
    buildAndShowSidebarContextMenu(this, opts)
  }

  showFolderContextMenu (folderId: string): void {
    buildAndShowFolderContextMenu(this, folderId)
  }

  private destroyTabView (tabId: string): void {
    const view = this.views.get(tabId)
    this.highCpuChecks.delete(tabId)
    this.lastBloatWarnedAt.delete(tabId)
    this.ignoredBloatTabs.delete(tabId)
    if (!view) return
    this.views.delete(tabId)
    try {
      this.win.contentView.removeChildView(view)
    } catch {
      // ignore
    }
    try {
      if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false })
    } catch {
      // ignore
    }
  }

  private startTimers (): void {
    this.sleepTimer = setInterval(() => this.sleepIdleTabs(false), 30_000)
    this.refreshMemoryStats()
    this.memTimer = setInterval(() => {
      if (this.win.isDestroyed() || this.win.isMinimized() || !this.win.isVisible()) return
      const prev = this.lastMemory
      this.refreshMemoryStats()
      const next = this.lastMemory
      if (
        prev.activeTabs !== next.activeTabs ||
        prev.sleepingTabs !== next.sleepingTabs ||
        prev.totalMemoryMB !== next.totalMemoryMB
      ) {
        this.emitMemoryStats()
      }
    }, 6000)
  }

  emitMemoryStats (force = false): void {
    if (!this.uiView.webContents.isDestroyed()) {
      if (force) this.refreshMemoryStats()
      this.uiView.webContents.send('browser:memory', this.lastMemory)
    }
  }

  enforceActiveTabCap (): void {
    const cap = this.settings.maxActiveTabs ?? 3
    if (cap <= 0) return

    const activePool = this.tabs
      .filter((t) => {
        if (t.sleeping || t.id === this.activeTabId || t.id === this.splitTabId) return false
        const reason = this.getProtectedReason(t)
        t.protectedReason = reason
        return !reason
      })
      .sort((a, b) => a.lastActive - b.lastActive)

    const fixedLive = (this.activeTabId ? 1 : 0) + (this.splitTabId && this.splitTabId !== this.activeTabId ? 1 : 0)
    const allowedBg = Math.max(0, cap - fixedLive)
    let slept = 0
    while (activePool.length > allowedBg) {
      const oldest = activePool.shift()
      if (!oldest) break
      this.destroyTabView(oldest.id)
      oldest.sleeping = true
      oldest.loading = false
      oldest.audible = false
      oldest.capturingMedia = false
      slept++
    }
    if (slept > 0 && !this.isPrivate) this.services.store.scheduleSave(this.snapshotForPersist())
  }

  ignoreBloatTab (tabId: string): void {
    this.ignoredBloatTabs.add(tabId)
  }

  refreshMemoryStats (): void {
    const metrics = app.getAppMetrics()
    const totalKB = metrics.reduce((sum, m) => sum + (m.memory?.workingSetSize || 0), 0)
    this.lastMemory = {
      activeTabs: this.tabs.filter((t) => !t.sleeping).length,
      sleepingTabs: this.tabs.filter((t) => t.sleeping).length,
      totalMemoryMB: Math.round(totalKB / 1024)
    }

    if (this.uiView.webContents.isDestroyed()) return
    const metricsByPid = new Map<number, Electron.ProcessMetric>()
    for (const m of metrics) metricsByPid.set(m.pid, m)

    const thresholdMB = this.settings.bloatThresholdMB ?? 650
    const now = Date.now()
    for (const tab of this.tabs) {
      if (tab.sleeping || tab.id === this.activeTabId || this.ignoredBloatTabs.has(tab.id)) continue
      const view = this.views.get(tab.id)
      if (!view || view.webContents.isDestroyed()) continue
      const proc = metricsByPid.get(view.webContents.getOSProcessId())
      if (!proc) continue

      const memMB = Math.round((proc.memory?.workingSetSize || 0) / 1024)
      const cpuPct = Math.round(proc.cpu?.percentCPUUsage || 0)
      const cpuStreak = cpuPct > 85 ? (this.highCpuChecks.get(tab.id) || 0) + 1 : 0
      this.highCpuChecks.set(tab.id, cpuStreak)

      const overRam = thresholdMB > 0 && memMB > thresholdMB
      const overCpu = cpuStreak >= 3
      if ((overRam || overCpu) && now - (this.lastBloatWarnedAt.get(tab.id) || 0) > 60_000) {
        this.lastBloatWarnedAt.set(tab.id, now)
        this.uiView.webContents.send('browser:bloat-warning', {
          tabId: tab.id,
          title: tab.title || tab.url,
          memoryMB: memMB,
          cpuPercent: cpuPct,
          reason: overCpu && !overRam ? 'cpu' : 'memory'
        })
      }
    }
  }

  private findMiniPlayerTab (): TabState | null {
    return (
      this.tabs.find(
        (t) => !t.sleeping && (t.audible || t.protectedReason === 'meeting' || t.protectedReason === 'mic/cam')
      ) || null
    )
  }

  printActiveTab (): void {
    const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    if (!view || view.webContents.isDestroyed()) return
    view.webContents.print({}, () => {})
  }

  async exportActivePDF (): Promise<void> {
    const tab = this.tabs.find((t) => t.id === this.activeTabId)
    const view = this.activeTabId ? this.views.get(this.activeTabId) : undefined
    if (!view || view.webContents.isDestroyed()) return
    const safeName = (tab?.title || 'page').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 60)
    const save = await dialog.showSaveDialog({
      title: 'Export Page as PDF',
      defaultPath: `${safeName}.pdf`,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    })
    if (save.canceled || !save.filePath) return
    try {
      const pdfBuf = await view.webContents.printToPDF({ printBackground: true })
      await fs.promises.writeFile(save.filePath, pdfBuf)
      this.sendToast('PDF exported')
    } catch (err) {
      console.warn('[pdf] export failed:', err)
      this.sendToast('PDF export failed')
    }
  }

  async captureArea (clientRect: {
    x: number
    y: number
    width: number
    height: number
  }): Promise<{ ok: boolean; dataUrl?: string; width?: number; height?: number }> {
    const candidates = [
      this.activeTabId ? this.views.get(this.activeTabId) : undefined,
      this.splitTabId ? this.views.get(this.splitTabId) : undefined
    ].filter((v): v is WebContentsView => Boolean(v && !v.webContents.isDestroyed()))

    let targetView: WebContentsView | undefined
    let captureRect = { x: 0, y: 0, width: 0, height: 0 }
    for (const v of candidates) {
      const b = v.getBounds()
      const left = Math.max(b.x, clientRect.x)
      const top = Math.max(b.y, clientRect.y)
      const right = Math.min(b.x + b.width, clientRect.x + clientRect.width)
      const bottom = Math.min(b.y + b.height, clientRect.y + clientRect.height)
      if (right - left >= 8 && bottom - top >= 8) {
        targetView = v
        captureRect = {
          x: Math.round(left - b.x),
          y: Math.round(top - b.y),
          width: Math.round(right - left),
          height: Math.round(bottom - top)
        }
        break
      }
    }
    if (!targetView) return { ok: false }

    await new Promise((r) => setTimeout(r, 40))
    try {
      const img = await targetView.webContents.capturePage(captureRect)
      const pngBuf = img.toPNG()
      this.lastCapturedPng = pngBuf
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([new Uint8Array(pngBuf)], { type: 'image/png' }) })
      ])
      const size = img.getSize()
      return {
        ok: true,
        dataUrl: img.resize({ width: Math.min(180, Math.max(48, size.width)) }).toDataURL(),
        width: size.width,
        height: size.height
      }
    } catch {
      return { ok: false }
    }
  }

  async saveLastScreenshotPng (): Promise<string | null> {
    if (!this.lastCapturedPng) return null
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const filename = `Enteng-Screenshot-${stamp}.png`
    const outPath = path.join(app.getPath('downloads'), filename)
    await fs.promises.writeFile(outPath, this.lastCapturedPng)
    return outPath
  }

  snapshotForPersist (): PersistedData {
    return {
      spaces: this.services.shared.spaces,
      activeSpaceId: this.isPrivate ? this.services.shared.activeSpaceId : this.activeSpaceId,
      favorites: this.favorites,
      folders: this.folders,
      tabs: this.isPrivate ? this.services.initialTabs : this.tabs,
      activeTabId: this.isPrivate ? this.services.initialActiveTabId : this.activeTabId,
      settings: this.settings,
      routingRules: this.services.shared.routingRules,
      siteBoosts: this.services.shared.siteBoosts,
      presets: this.services.shared.presets,
      zoomLevels: this.zoomLevels,
      permissions: this.permissions,
      neverSaveOrigins: this.services.shared.neverSaveOrigins,
      downloads: this.downloadHistory.slice(0, 50),
      notesClipboard: this.services.shared.notesClipboard
    }
  }

  buildSnapshot (): AppStateSnapshot {
    return {
      windowId: this.windowId,
      isPrivate: this.isPrivate,
      isDefaultBrowser: app.isDefaultProtocolClient('https'),
      // CR-2026.12-PLATFORM-01 WS-01: concrete palette for the renderer.
      resolvedTheme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
      spaces: this.spaces,
      activeSpaceId: this.activeSpaceId,
      favorites: this.favorites,
      folders: this.folders,
      tabs: this.tabs,
      mruTabIds: this.mruTabIds.filter((id) => this.tabs.some((t) => t.id === id && t.spaceId === this.activeSpaceId)).slice(0, 6),
      activeTabId: this.activeTabId,
      splitTabId: this.splitTabId,
      peekUrl: this.peekUrl,
      miniPlayerTab: this.findMiniPlayerTab(),
      settings: this.settings,
      routingRules: this.services.shared.routingRules,
      siteBoosts: this.services.shared.siteBoosts,
      presets: this.services.shared.presets,
      memory: this.lastMemory,
      downloads: this.downloadHistory,
      permissions: this.permissions,
      pendingPermission: this.pendingPermissionQueue[0]?.prompt || null,
      webauthnPrompt:
        this.webauthnPrompt && this.tabs.some((t) => t.id === this.webauthnPrompt?.tabId && !t.sleeping)
          ? this.webauthnPrompt
          : null,
      syncStatus: this.services.syncMgr.getStatus(),
      historyCount: this.services.history.count(),
      vaultCount: this.services.vault.count(),
      pendingSaveCredential: this.pendingSaveCredential,
      notesClipboard: this.services.shared.notesClipboard
    }
  }

  persistAndEmit (): void {
    if (!this.isPrivate) this.services.saveSharedState(this)
    // CR-001: memory stats are owned by the 6s memTimer; getAppMetrics() here
    // ran a full per-tab OS-process scan on every favicon/title/audio event.
    this.emitState()
    this.services.broadcastShared(this.windowId)
  }

  private emitStateTimer: ReturnType<typeof setTimeout> | null = null

  private emitState (): void {
    if (this.emitStateTimer) return
    this.emitStateTimer = setTimeout(() => {
      this.emitStateTimer = null
      if (!this.uiView.webContents.isDestroyed()) {
        this.uiView.webContents.send('browser:state', this.buildSnapshot())
      }
    }, 90) // CR-001: 16ms throttling snapshotted up to 60x/s during page-load churn
  }

  removeFavoriteById (favId: string): void {
    bookmarkOps.removeFavoriteById(this, favId)
  }

  removeBookmarkItem (folderId: string, itemId: string): void {
    bookmarkOps.removeBookmarkItem(this, folderId, itemId)
  }

  moveTabToFavorites (tabId: string, targetFavId?: string): void {
    bookmarkOps.moveTabToFavorites(this, tabId, targetFavId)
  }

  moveBookmarkToFavorites (folderId: string, itemId: string, targetFavId?: string): void {
    bookmarkOps.moveBookmarkToFavorites(this, folderId, itemId, targetFavId)
  }

  moveBookmarkToFolder (fromFolderId: string, itemId: string, toFolderId: string): void {
    bookmarkOps.moveBookmarkToFolder(this, fromFolderId, itemId, toFolderId)
  }

  normalizeInputURL (raw: string): string {
    const s = raw.trim()
    if (!s) return 'https://www.google.com'
    if (/^(https?|file):\/\//i.test(s) || /^view-source:/i.test(s)) return s
    if (!s.includes(' ') && (s.includes('.') || s.startsWith('localhost'))) return `https://${s}`
    return `${this.settings.searchEngineUrl || 'https://www.google.com/search?q='}${encodeURIComponent(s)}`
  }

  saveWorkspacePreset (rawName: string): WorkspacePreset | null {
    return bookmarkOps.saveWorkspacePreset(this, rawName)
  }

  loadWorkspacePreset (presetId: string): boolean {
    return bookmarkOps.loadWorkspacePreset(this, presetId)
  }
}
