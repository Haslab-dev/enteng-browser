import {
  AppStateSnapshot,
  BloatWarning,
  BrowserSettings,
  ClearBrowsingDataOptions,
  DownloadStatus,
  HistoryEntry,
  ImportSourceInfo,
  MemoryStats,
  ReaderArticle,
  ShortcutItem,
  SiteBoostRule,
  TabState,
  VaultDetail,
  VaultListItem
} from '../shared/types'
import { showSolidToast } from './solid/store'

declare global {
  interface Window {
    enteng: {
      getState: () => Promise<AppStateSnapshot>
      searchSuggestions: (query: string) => Promise<string[]>
      setDefaultBrowser: () => Promise<boolean>
      newWindow: (isPrivate?: boolean) => void
      clearCacheAndSleep: () => Promise<boolean>
      clearBrowsingData: (opts: ClearBrowsingDataOptions) => Promise<boolean>
      searchHistory: (query: string, limit?: number) => Promise<HistoryEntry[]>
      deleteHistory: (url: string) => Promise<boolean>
      clearHistory: () => Promise<boolean>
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
      setupMasterPassword: (pw: string) => Promise<{ ok: boolean; error?: string }>
      unlockMasterPassword: (pw: string) => Promise<boolean>
      pickSyncFolder: () => Promise<{ ok: boolean; path: string; error?: string }>
      clearSyncFolder: () => Promise<boolean>
      syncNow: () => Promise<{ ok: boolean; error?: string }>
      openTab: (url: string) => void
      openShortcut: (sourceId: string, url: string, title: string) => void
      openShortcutInSplit: (sourceId: string, url: string, title: string) => void
      unloadShortcut: (tabId: string) => void
      selectTab: (tabId: string) => void
      toggleSplit: (tabId: string) => void
      closeTab: (tabId: string) => void
      reopenClosedTab: () => void
      reorderTab: (fromId: string, toId: string) => void
      reorderFavorite: (fromId: string, toId: string) => void
      moveTabToFolder: (tabId: string, folderId: string) => void
      moveTabToFavorites: (tabId: string, targetFavId?: string) => void
      moveBookmarkToFavorites: (folderId: string, itemId: string, targetFavId?: string) => void
      moveBookmarkToFolder: (fromFolderId: string, itemId: string, toFolderId: string) => void
      reorderBookmark: (folderId: string, fromItemId: string, toItemId: string, insertAfter?: boolean) => void
      removeFavorite: (favId: string) => void
      removeBookmark: (folderId: string, itemId: string) => void
      showDownloadInFinder: (id: string) => void
      openDownload: (id: string) => void
      pauseDownload: (id: string) => void
      resumeDownload: (id: string) => void
      cancelDownload: (id: string) => void
      removeDownload: (id: string) => void
      clearCompletedDownloads: () => void
      clearDownloads: () => void
      respondPermission: (payload: { id: string; allow: boolean; remember: boolean }) => void
      revokePermission: (origin: string, permKey?: string) => void
      clearAllPermissions: () => void
      printActiveTab: () => void
      exportActivePDF: () => void
      confirmSavePassword: (override?: { origin?: string; username?: string; password?: string }) => void
      dismissSavePassword: () => void
      neverSavePassword: (origin?: string) => void
      jumpFavorite: (indexZeroBased: number) => void
      jumpLastTab: () => void
      cycleTab: (reverse?: boolean) => void
      setSpaceAccent: (spaceId: string, accent: string) => void
      addRoutingRule: (pattern: string, spaceId: string) => void
      removeRoutingRule: (ruleId: string) => void
      ignoreBloatTab: (tabId: string) => void
      openSidebarContextMenu: (opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) => void
      openFolderContextMenu: (folderId: string) => void
      renameFolder: (folderId: string, newName: string) => void
      togglePinTab: (tabId: string) => void
      pinActiveToFavorites: () => void
      createSpace: (name: string) => void
      deleteSpace: (spaceId: string) => void
      createFolder: (name: string) => void
      navigate: (input: string, tabId?: string) => void
      switchSpace: (spaceId: string) => void
      toggleSidebar: () => void
      updateSettings: (patch: Partial<BrowserSettings>) => void
      sleepTab: (tabId: string) => void
      sleepAllIdle: () => void
      bookmarkActive: () => void
      copyURL: () => void
      toggleFolder: (folderId: string) => void
      setAutoSleepMinutes: (mins: number) => void
      toggleAdblock: () => void
      back: (tabId?: string) => void
      forward: (tabId?: string) => void
      reload: (tabId?: string) => void
      toggleMute: (tabId?: string) => void
      toggleDevTools: () => void
      extractReader: () => Promise<ReaderArticle | null>
      updateBoost: (host: string, rule: SiteBoostRule) => void
      captureArea: (rect: { x: number; y: number; width: number; height: number }) => Promise<{
        ok: boolean
        dataUrl?: string
        width?: number
        height?: number
      }>
      saveScreenshotPng: () => Promise<string | null>
      findInPage: (query: string, forward: boolean) => void
      stopFindInPage: () => void
      resetZoom: () => void
      hardReload: () => void
      viewSource: () => void
      clearOriginData: () => Promise<boolean>
      pasteTextToActiveTab: (text: string) => void
      saveNoteClip: (payload: {
        id?: string | null
        kind?: 'note' | 'account'
        title: string
        content: string
        username?: string
        password?: string
        tag?: string
      }) => void
      deleteNoteClip: (id: string) => void
      cancelWebAuthn: (reqId: string) => void
      openWebAuthnExternal: (reqId: string) => void
      closePeek: () => void
      expandPeek: () => void
      setOverlayOpen: (open: boolean) => void
      liveResizeSidebar: (width: number) => void
      setScratchpadSplit: (open: boolean) => void
      readScratchpad: () => Promise<string>
      writeScratchpad: (text: string) => Promise<void>
      savePreset: (name: string) => void
      loadPreset: (presetId: string) => void
      deletePreset: (presetId: string) => void
      onState: (cb: (state: AppStateSnapshot) => void) => void
      onMemory: (cb: (mem: MemoryStats) => void) => void
      onDownloadProgress: (cb: (dl: DownloadStatus) => void) => void
      onBloatWarning: (cb: (warn: BloatWarning) => void) => void
      onFindResult: (cb: (res: { activeMatchOrdinal: number; matches: number }) => void) => void
      onTargetUrl: (cb: (url: string) => void) => void
      onShortcut: (channel: string, cb: (payload?: unknown) => void) => void
    }
  }
}

export type SettingsTabKey = 'general' | 'tabs' | 'privacy' | 'spaces' | 'vault' | 'sync' | 'migration' | 'shortcuts'

export interface CommandCandidate {
  group: string
  label: string
  sub: string
  run: () => void
}

export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

export const ui = {
  state: null as AppStateSnapshot | null,
  commandBarOpen: false,
  findBarOpen: false,
  settingsOpen: false,
  historyOpen: false,
  readerOpen: false,
  readerTabId: null as string | null,
  spacePopoverOpen: false,
  favPreviewOpen: false,
  folderPeekOpen: false,
  sslPopoverOpen: false,
  moreMenuOpen: false,
  notesClipboardOpen: false,
  downloadsDrawerOpen: false,
  bloatToastOpen: false,
  boostsPopoverOpen: false,
  screenshotOpen: false,
  screenshotToastOpen: false,
  mruOpen: false,
  scratchpadMode: 'closed' as 'closed' | 'overlay' | 'split',
  presetModalOpen: false,
  sidebarPeeking: false,
  sidebarHideTimer: null as ReturnType<typeof setTimeout> | null,
  draggingTabId: null as string | null,
  draggingFavId: null as string | null,
  draggingBookmark: null as { folderId: string; itemId: string } | null,
  renamingFolderId: null as string | null,
  previewFav: null as ShortcutItem | null,
  favShowTimer: null as ReturnType<typeof setTimeout> | null,
  favHideTimer: null as ReturnType<typeof setTimeout> | null
}

export function showToast (msg: string): void {
  showSolidToast(msg)
}

export function syncOverlays (): void {
  const hasPassBanner = Boolean(ui.state?.pendingSaveCredential)
  const hasPermPrompt = Boolean(ui.state?.pendingPermission)
  const hasWebAuthnPrompt = Boolean(ui.state?.webauthnPrompt)
  // CR-2026.12-PLATFORM-01 WS-02: the crash card lives in the UI layer, which the
  // main process paints above page views. Raise it whenever the active tab is dead
  // or frozen, otherwise a blank WebContentsView would cover the recovery card.
  const activeTab = ui.state?.tabs.find((t) => t.id === ui.state?.activeTabId)
  const hasCrashOverlay = Boolean(activeTab && (activeTab.crashed || activeTab.unresponsive))
  const needsUiTop =
    hasCrashOverlay ||
    ui.commandBarOpen ||
    ui.findBarOpen ||
    ui.settingsOpen ||
    ui.historyOpen ||
    ui.readerOpen ||
    ui.spacePopoverOpen ||
    ui.favPreviewOpen ||
    ui.folderPeekOpen ||
    ui.sslPopoverOpen ||
    ui.moreMenuOpen ||
    ui.notesClipboardOpen ||
    ui.downloadsDrawerOpen ||
    ui.boostsPopoverOpen ||
    ui.screenshotOpen ||
    ui.screenshotToastOpen ||
    ui.mruOpen ||
    ui.scratchpadMode === 'overlay' ||
    ui.presetModalOpen ||
    ui.sidebarPeeking ||
    hasPassBanner ||
    hasPermPrompt ||
    hasWebAuthnPrompt
  window.enteng.setOverlayOpen(needsUiTop)

  const hasLive = Boolean(ui.state?.activeTabId) && !ui.historyOpen && !ui.readerOpen && ui.scratchpadMode !== 'overlay'
  $<HTMLElement>('app').classList.toggle('has-live-tab', hasLive)
}

export function escapeHTML (str: string): string {
  return str.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch))
}

export function displayHostFromUrl (rawUrl?: string): string {
  if (!rawUrl) return ''
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '') || rawUrl
  } catch {
    return rawUrl
  }
}

export function faviconForURL (rawUrl: string): string | null {
  try {
    const host = new URL(rawUrl).hostname
    return host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32` : null
  } catch {
    return null
  }
}

export function formatBytes (bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

export function generateStrongPassword (length = 18): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_'
  const buf = new Uint32Array(length)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < length; i++) out += chars[buf[i] % chars.length]
  return out
}
