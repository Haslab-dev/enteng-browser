import { contextBridge, ipcRenderer } from 'electron'
import {
  AppStateSnapshot,
  BloatWarning,
  ClearBrowsingDataOptions,
  DownloadStatus,
  HistoryEntry,
  ImportResult,
  ImportSourceInfo,
  MemoryStats,
  ReaderArticle,
  SiteBoostRule,
  VaultDetail,
  VaultListItem
} from '../shared/types'

const api = {
  getState: (): Promise<AppStateSnapshot> => ipcRenderer.invoke('browser:getState'),
  searchSuggestions: (query: string): Promise<string[]> => ipcRenderer.invoke('search:suggest', query),
  setDefaultBrowser: (): Promise<boolean> => ipcRenderer.invoke('browser:setDefaultBrowser'),
  newWindow: (isPrivate = false) => ipcRenderer.send('browser:newWindow', isPrivate),
  clearCacheAndSleep: (): Promise<boolean> => ipcRenderer.invoke('browser:clearCache'),
  clearBrowsingData: (opts: ClearBrowsingDataOptions): Promise<boolean> =>
    ipcRenderer.invoke('browser:clearBrowsingData', opts),
  searchHistory: (query: string, limit?: number): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke('history:search', query, limit),
  deleteHistory: (url: string): Promise<boolean> => ipcRenderer.invoke('history:delete', url),
  clearHistory: (): Promise<boolean> => ipcRenderer.invoke('history:clear'),
  detectImportSources: (): Promise<ImportSourceInfo[]> => ipcRenderer.invoke('import:detect'),
  runImport: (sourceId: string): Promise<ImportResult> => ipcRenderer.invoke('import:run', sourceId),
  importBookmarksHTML: (): Promise<{ foldersImported: number; bookmarksImported: number }> =>
    ipcRenderer.invoke('import:bookmarksHTML'),
  importVaultCSV: (): Promise<{ imported: number }> => ipcRenderer.invoke('vault:importCSV'),
  listVault: (query: string): Promise<VaultListItem[]> => ipcRenderer.invoke('vault:list', query),
  getVaultDetail: (id: string): Promise<VaultDetail | null> => ipcRenderer.invoke('vault:getDetail', id),
  saveVaultItem: (payload: {
    id: string | null
    origin: string
    username: string
    password: string
    note?: string
  }): Promise<VaultListItem | null> => ipcRenderer.invoke('vault:save', payload),
  deleteVaultItem: (id: string): Promise<boolean> => ipcRenderer.invoke('vault:delete', id),
  setupMasterPassword: (pw: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('vault:setupMasterPassword', pw),
  unlockMasterPassword: (pw: string): Promise<boolean> => ipcRenderer.invoke('vault:unlockMasterPassword', pw),
  pickSyncFolder: (): Promise<{ ok: boolean; path: string; error?: string }> => ipcRenderer.invoke('sync:pickFolder'),
  clearSyncFolder: (): Promise<boolean> => ipcRenderer.invoke('sync:clearFolder'),
  syncNow: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('sync:now'),

  openTab: (url: string) => ipcRenderer.send('browser:openTab', url),
  openShortcut: (sourceId: string, url: string, title: string) =>
    ipcRenderer.send('browser:openShortcut', sourceId, url, title),
  openShortcutInSplit: (sourceId: string, url: string, title: string) =>
    ipcRenderer.send('browser:openShortcutInSplit', sourceId, url, title),
  unloadShortcut: (tabId: string) => ipcRenderer.send('browser:unloadShortcut', tabId),
  selectTab: (tabId: string) => ipcRenderer.send('browser:selectTab', tabId),
  toggleSplit: (tabId: string) => ipcRenderer.send('browser:toggleSplit', tabId),
  closeTab: (tabId: string) => ipcRenderer.send('browser:closeTab', tabId),
  reopenClosedTab: () => ipcRenderer.send('browser:reopenClosedTab'),
  reorderTab: (fromId: string, toId: string) => ipcRenderer.send('browser:reorderTab', fromId, toId),
  reorderFavorite: (fromId: string, toId: string) => ipcRenderer.send('browser:reorderFavorite', fromId, toId),
  moveTabToFolder: (tabId: string, folderId: string) => ipcRenderer.send('browser:moveTabToFolder', tabId, folderId),
  moveTabToFavorites: (tabId: string, targetFavId?: string) =>
    ipcRenderer.send('browser:moveTabToFavorites', tabId, targetFavId),
  moveBookmarkToFavorites: (folderId: string, itemId: string, targetFavId?: string) =>
    ipcRenderer.send('browser:moveBookmarkToFavorites', folderId, itemId, targetFavId),
  moveBookmarkToFolder: (fromFolderId: string, itemId: string, toFolderId: string) =>
    ipcRenderer.send('browser:moveBookmarkToFolder', fromFolderId, itemId, toFolderId),
  reorderBookmark: (folderId: string, fromItemId: string, toItemId: string, insertAfter?: boolean) =>
    ipcRenderer.send('browser:reorderBookmark', folderId, fromItemId, toItemId, insertAfter),
  removeFavorite: (favId: string) => ipcRenderer.send('browser:removeFavorite', favId),
  removeBookmark: (folderId: string, itemId: string) => ipcRenderer.send('browser:removeBookmark', folderId, itemId),
  showDownloadInFinder: (id: string) => ipcRenderer.send('downloads:showInFinder', id),
  openDownload: (id: string) => ipcRenderer.send('downloads:open', id),
  pauseDownload: (id: string) => ipcRenderer.send('downloads:pause', id),
  resumeDownload: (id: string) => ipcRenderer.send('downloads:resume', id),
  cancelDownload: (id: string) => ipcRenderer.send('downloads:cancel', id),
  removeDownload: (id: string) => ipcRenderer.send('downloads:remove', id),
  clearCompletedDownloads: () => ipcRenderer.send('downloads:clearCompleted'),
  clearDownloads: () => ipcRenderer.send('downloads:clear'),
  respondPermission: (payload: { id: string; allow: boolean; remember: boolean }) =>
    ipcRenderer.send('permissions:respond', payload),
  revokePermission: (origin: string, permKey?: string) =>
    ipcRenderer.send('permissions:revoke', origin, permKey),
  clearAllPermissions: () => ipcRenderer.send('permissions:clearAll'),
  printActiveTab: () => ipcRenderer.send('tab:print'),
  exportActivePDF: () => ipcRenderer.send('tab:exportPDF'),
  confirmSavePassword: (override?: { origin?: string; username?: string; password?: string }) =>
    ipcRenderer.send('vault:confirmSave', override),
  dismissSavePassword: () => ipcRenderer.send('vault:dismissSave'),
  neverSavePassword: (origin?: string) => ipcRenderer.send('vault:neverSave', origin),
  jumpFavorite: (indexZeroBased: number) => ipcRenderer.send('browser:jumpFavorite', indexZeroBased),
  jumpLastTab: () => ipcRenderer.send('browser:jumpLastTab'),
  cycleTab: (reverse = false) => ipcRenderer.send('browser:cycleTab', reverse),
  setSpaceAccent: (spaceId: string, accent: string) => ipcRenderer.send('browser:setSpaceAccent', spaceId, accent),
  addRoutingRule: (pattern: string, spaceId: string) => ipcRenderer.send('browser:addRoutingRule', pattern, spaceId),
  removeRoutingRule: (ruleId: string) => ipcRenderer.send('browser:removeRoutingRule', ruleId),
  ignoreBloatTab: (tabId: string) => ipcRenderer.send('browser:ignoreBloat', tabId),
  openSidebarContextMenu: (opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) =>
    ipcRenderer.send('sidebar:contextMenu', opts),
  openFolderContextMenu: (folderId: string) => ipcRenderer.send('sidebar:folderContextMenu', folderId),
  renameFolder: (folderId: string, newName: string) => ipcRenderer.send('browser:renameFolder', folderId, newName),
  togglePinTab: (tabId: string) => ipcRenderer.send('browser:togglePinTab', tabId),
  pinActiveToFavorites: () => ipcRenderer.send('browser:pinActiveToFavorites'),
  createSpace: (name: string) => ipcRenderer.send('browser:createSpace', name),
  deleteSpace: (spaceId: string) => ipcRenderer.send('browser:deleteSpace', spaceId),
  createFolder: (name: string) => ipcRenderer.send('browser:createFolder', name),
  navigate: (input: string, tabId?: string) => ipcRenderer.send('browser:navigate', input, tabId),
  switchSpace: (spaceId: string) => ipcRenderer.send('browser:switchSpace', spaceId),
  toggleSidebar: () => ipcRenderer.send('browser:toggleSidebar'),
  liveResizeSidebar: (w: number) => ipcRenderer.send('sidebar:liveResize', w),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.send('browser:updateSettings', patch),
  sleepTab: (tabId: string) => ipcRenderer.send('browser:sleepTab', tabId),
  sleepAllIdle: () => ipcRenderer.send('browser:sleepAllIdle'),
  bookmarkActive: () => ipcRenderer.send('browser:bookmarkActive'),
  copyURL: () => ipcRenderer.send('browser:copyURL'),
  toggleFolder: (folderId: string) => ipcRenderer.send('browser:toggleFolder', folderId),
  setAutoSleepMinutes: (mins: number) => ipcRenderer.send('browser:setAutoSleepMinutes', mins),
  toggleAdblock: () => ipcRenderer.send('browser:toggleAdblock'),

  back: (tabId?: string) => ipcRenderer.send('tab:back', tabId),
  forward: (tabId?: string) => ipcRenderer.send('tab:forward', tabId),
  reload: (tabId?: string) => ipcRenderer.send('tab:reload', tabId),
  toggleMute: (tabId?: string) => ipcRenderer.send('tab:toggleMute', tabId),
  toggleDevTools: () => ipcRenderer.send('tab:toggleDevTools'),
  extractReader: (): Promise<ReaderArticle | null> => ipcRenderer.invoke('tab:extractReader'),
  updateBoost: (host: string, rule: SiteBoostRule) => ipcRenderer.send('boost:update', { host, rule }),
  captureArea: (rect: { x: number; y: number; width: number; height: number }): Promise<{
    ok: boolean
    dataUrl?: string
    width?: number
    height?: number
  }> => ipcRenderer.invoke('tab:captureArea', rect),
  saveScreenshotPng: (): Promise<string | null> => ipcRenderer.invoke('tab:saveScreenshotPng'),
  findInPage: (query: string, forward: boolean) => ipcRenderer.send('tab:find', query, forward),
  stopFindInPage: () => ipcRenderer.send('tab:stopFind'),
  resetZoom: () => ipcRenderer.send('tab:resetZoom'),
  hardReload: () => ipcRenderer.send('tab:hardReload'),
  viewSource: () => ipcRenderer.send('tab:viewSource'),
  clearOriginData: (): Promise<boolean> => ipcRenderer.invoke('tab:clearOriginData'),
  pasteTextToActiveTab: (text: string) => ipcRenderer.send('tab:pasteText', text),
  saveNoteClip: (payload: {
    id?: string | null
    kind?: 'note' | 'account'
    title: string
    content: string
    username?: string
    password?: string
    tag?: string
  }) => ipcRenderer.send('notes:save', payload),
  deleteNoteClip: (id: string) => ipcRenderer.send('notes:delete', id),
  cancelWebAuthn: (reqId: string) => ipcRenderer.send('webauthn:cancel', reqId),
  openWebAuthnExternal: (reqId: string) => ipcRenderer.send('webauthn:openExternal', reqId),
  closePeek: () => ipcRenderer.send('peek:close'),
  expandPeek: () => ipcRenderer.send('peek:expand'),
  setOverlayOpen: (open: boolean) => ipcRenderer.send('ui:overlayOpen', open),
  setScratchpadSplit: (open: boolean) => ipcRenderer.send('ui:scratchpadSplit', open),
  readScratchpad: (): Promise<string> => ipcRenderer.invoke('scratchpad:read'),
  writeScratchpad: (text: string): Promise<void> => ipcRenderer.invoke('scratchpad:write', text),
  savePreset: (name: string) => ipcRenderer.send('preset:save', name),
  loadPreset: (presetId: string) => ipcRenderer.send('preset:load', presetId),
  deletePreset: (presetId: string) => ipcRenderer.send('preset:delete', presetId),

  onState: (cb: (state: AppStateSnapshot) => void) => {
    ipcRenderer.on('browser:state', (_e, state: AppStateSnapshot) => cb(state))
  },
  onMemory: (cb: (mem: MemoryStats) => void) => {
    ipcRenderer.on('browser:memory', (_e, mem: MemoryStats) => cb(mem))
  },
  onDownloadProgress: (cb: (dl: DownloadStatus) => void) => {
    ipcRenderer.on('browser:download-progress', (_e, dl: DownloadStatus) => cb(dl))
  },
  onBloatWarning: (cb: (warn: BloatWarning) => void) => {
    ipcRenderer.on('browser:bloat-warning', (_e, warn: BloatWarning) => cb(warn))
  },
  onFindResult: (cb: (res: { activeMatchOrdinal: number; matches: number }) => void) => {
    ipcRenderer.on('browser:find-result', (_e, res: { activeMatchOrdinal: number; matches: number }) => cb(res))
  },
  onTargetUrl: (cb: (url: string) => void) => {
    ipcRenderer.on('browser:target-url', (_e, url: string) => cb(url))
  },
  onShortcut: (channel: string, cb: (payload?: unknown) => void) => {
    ipcRenderer.on(channel, (_e, payload?: unknown) => cb(payload))
  }
}

contextBridge.exposeInMainWorld('enteng', api)
