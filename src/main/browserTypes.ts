import { BaseWindow, WebContentsView } from 'electron'
import {
  BookmarkFolder,
  BrowserSettings,
  DownloadStatus,
  NoteClipItem,
  PendingCredentialPrompt,
  PendingPermissionPrompt,
  PermissionDecision,
  ReaderArticle,
  ShortcutItem,
  SiteBoostRule,
  Space,
  TabState,
  UrlRoutingRule,
  WebAuthnPromptState,
  WorkspacePreset
} from '../shared/types'
import { AdblockManager } from './adblocker'
import { FaviconCache } from './faviconCache'
import { HistoryStore } from './historyStore'
import { SessionManager } from './sessionManager'
import { PersistedData, StateStore } from './store'
import { SyncManager } from './syncManager'
import { PasswordVault } from './vault'

export const TOOLBAR_HEIGHT = 38
export const TOPBAR_TABSTRIP_HEIGHT = 34
export const CONTENT_INSET = 6
export const VIEW_CORNER_RADIUS = 10
export const MAX_CLOSED_TABS = 25

export const WHITELISTED_HOST_PATTERNS = [
  'meet.google.com',
  'teams.microsoft.com',
  'teams.live.com'
]

export interface SharedAppData {
  spaces: Space[]
  activeSpaceId: string
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  settings: BrowserSettings
  routingRules: UrlRoutingRule[]
  siteBoosts: Record<string, SiteBoostRule>
  presets: WorkspacePreset[]
  zoomLevels: Record<string, number>
  permissions: Record<string, Record<string, PermissionDecision>>
  neverSaveOrigins: string[]
  downloadHistory: DownloadStatus[]
  notesClipboard: NoteClipItem[]
}

export interface PendingPermissionEntry {
  prompt: PendingPermissionPrompt
  webContentsId: number
  callback: (allow: boolean) => void
}

export interface SidebarContextMenuOpts {
  tabId?: string
  sourceId?: string
  url?: string
  title?: string
}

/** Minimal window controller interface shared with context menus, shortcuts, and global IPC. */
export interface BrowserWindowController {
  readonly windowId: string
  readonly isPrivate: boolean
  readonly win: BaseWindow
  readonly uiView: WebContentsView
  readonly services: SharedServices
  activeSpaceId: string
  activeTabId: string | null
  splitTabId: string | null
  tabs: TabState[]
  readonly views: Map<string, WebContentsView>
  overlayOpen: boolean
  pendingSaveCredential: PendingCredentialPrompt | null
  pendingPermissionQueue: PendingPermissionEntry[]
  webauthnPrompt: WebAuthnPromptState | null

  ownsWebContents(wcId: number): boolean
  sendDownloadProgress(dl: DownloadStatus): void
  enqueuePermission(origin: string, permKey: string, webContentsId: number, callback: (allow: boolean) => void): void
  emitStatePublic(): void
  persistAndEmit(): void
  sendShortcut(channel: string, payload?: unknown): void
  sendToast(msg: string): void
  toggleUiDevTools(): void
  ignoreBloatTab(tabId: string): void
  layoutViews(): void
  openTab(rawInput: string, focus?: boolean): TabState
  openPinnedShortcut(sourceId: string, rawUrl: string, title?: string): TabState
  openPeek(rawUrl: string): void
  closePeek(): void
  expandPeekToTab(): void
  activateTab(tabId: string): void
  toggleSplitTab(tabId: string): void
  unloadShortcutTab(tabId: string): void
  closeTab(tabId: string): void
  reopenLastClosedTab(): boolean
  openFavoriteByIndex(indexZeroBased: number): void
  activateLastTodayTab(): void
  cycleRecentTab(reverse?: boolean): void
  navigateActive(rawInput: string, targetTabId?: string): void
  switchSpace(spaceId: string): void
  toggleSidebar(): void
  adjustZoom(delta: number, reset?: boolean): void
  sleepTab(tabId: string): void
  sleepIdleTabs(forceAllInactive?: boolean): number
  enforceActiveTabCap(): void
  refreshMemoryStats(): void
  emitMemoryStats(force?: boolean): void
  bookmarkActiveTab(): void
  prefetchAllFavicons(): void
  copyActiveURL(): string | null
  printActiveTab(): void
  exportActivePDF(): Promise<void>
  captureArea(clientRect: { x: number; y: number; width: number; height: number }): Promise<{
    ok: boolean
    dataUrl?: string
    width?: number
    height?: number
  }>
  saveLastScreenshotPng(): Promise<string | null>
  extractReaderFromActiveTab(): Promise<ReaderArticle | null>
  setOverlayOpen(open: boolean): void
  shutdown(): void
  adjustZoom(delta: number, reset?: boolean): void
  setScratchpadSplit(open: boolean): void
  saveWorkspacePreset(name: string): WorkspacePreset | null
  loadWorkspacePreset(presetId: string): boolean
  getProtectedReason(tab: TabState): string | undefined
  removeFavoriteById(favId: string): void
  removeBookmarkItem(folderId: string, itemId: string): void
  moveTabToFavorites(tabId: string, targetFavId?: string): void
  moveBookmarkToFavorites(folderId: string, itemId: string, targetFavId?: string): void
  moveBookmarkToFolder(fromFolderId: string, itemId: string, toFolderId: string): void
  normalizeInputURL(raw: string): string
  snapshotForPersist(): PersistedData
  /** CR-001: direct read for the shortcutHandler keystroke hot path (no buildSnapshot()). */
  peekUrl: string | null
  buildSnapshot(): import('../shared/types').AppStateSnapshot
  showSidebarContextMenu(opts: SidebarContextMenuOpts): void
  showFolderContextMenu(folderId: string): void
}

export interface SharedServices {
  store: StateStore
  adblocker: AdblockManager
  history: HistoryStore
  vault: PasswordVault
  faviconCache: FaviconCache
  sessionMgr: SessionManager
  syncMgr: SyncManager
  shared: SharedAppData
  initialTabs: TabState[]
  initialActiveTabId: string | null
  consumedInitialTabs: boolean
  windows: Map<string, BrowserWindowController>
  focusedWindowId: string | null
  createWindow: (opts?: { isPrivate?: boolean; initialUrl?: string }) => Promise<void>
  broadcastShared: (excludeWindowId?: string) => void
  saveSharedState: (preferredWindow?: BrowserWindowController) => void
}
