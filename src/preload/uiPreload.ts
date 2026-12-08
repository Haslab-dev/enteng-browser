import { contextBridge, ipcRenderer } from 'electron'
import { AppStateSnapshot, HistoryEntry, ImportResult, ImportSourceInfo, VaultDetail, VaultListItem } from '../shared/types'

const api = {
  getState: (): Promise<AppStateSnapshot> => ipcRenderer.invoke('browser:getState'),
  searchHistory: (query: string): Promise<HistoryEntry[]> => ipcRenderer.invoke('history:search', query),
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

  openTab: (url: string) => ipcRenderer.send('browser:openTab', url),
  openShortcut: (sourceId: string, url: string, title: string) =>
    ipcRenderer.send('browser:openShortcut', sourceId, url, title),
  unloadShortcut: (tabId: string) => ipcRenderer.send('browser:unloadShortcut', tabId),
  selectTab: (tabId: string) => ipcRenderer.send('browser:selectTab', tabId),
  toggleSplit: (tabId: string) => ipcRenderer.send('browser:toggleSplit', tabId),
  closeTab: (tabId: string) => ipcRenderer.send('browser:closeTab', tabId),
  reopenClosedTab: () => ipcRenderer.send('browser:reopenClosedTab'),
  reorderTab: (fromId: string, toId: string) => ipcRenderer.send('browser:reorderTab', fromId, toId),
  reorderFavorite: (fromId: string, toId: string) => ipcRenderer.send('browser:reorderFavorite', fromId, toId),
  moveTabToFolder: (tabId: string, folderId: string) => ipcRenderer.send('browser:moveTabToFolder', tabId, folderId),
  moveTabToFavorites: (tabId: string) => ipcRenderer.send('browser:moveTabToFavorites', tabId),
  showDownloadInFinder: (id: string) => ipcRenderer.send('downloads:showInFinder', id),
  openDownload: (id: string) => ipcRenderer.send('downloads:open', id),
  clearDownloads: () => ipcRenderer.send('downloads:clear'),
  confirmSavePassword: (override?: { origin?: string; username?: string; password?: string }) =>
    ipcRenderer.send('vault:confirmSave', override),
  dismissSavePassword: () => ipcRenderer.send('vault:dismissSave'),
  openSidebarContextMenu: (opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) =>
    ipcRenderer.send('sidebar:contextMenu', opts),
  openFolderContextMenu: (folderId: string) => ipcRenderer.send('sidebar:folderContextMenu', folderId),
  renameFolder: (folderId: string, newName: string) => ipcRenderer.send('browser:renameFolder', folderId, newName),
  togglePinTab: (tabId: string) => ipcRenderer.send('browser:togglePinTab', tabId),
  pinActiveToFavorites: () => ipcRenderer.send('browser:pinActiveToFavorites'),
  createSpace: (name: string) => ipcRenderer.send('browser:createSpace', name),
  createFolder: (name: string) => ipcRenderer.send('browser:createFolder', name),
  navigate: (input: string) => ipcRenderer.send('browser:navigate', input),
  switchSpace: (spaceId: string) => ipcRenderer.send('browser:switchSpace', spaceId),
  toggleSidebar: () => ipcRenderer.send('browser:toggleSidebar'),
  sleepTab: (tabId: string) => ipcRenderer.send('browser:sleepTab', tabId),
  sleepAllIdle: () => ipcRenderer.send('browser:sleepAllIdle'),
  bookmarkActive: () => ipcRenderer.send('browser:bookmarkActive'),
  copyURL: () => ipcRenderer.send('browser:copyURL'),
  toggleFolder: (folderId: string) => ipcRenderer.send('browser:toggleFolder', folderId),
  setAutoSleepMinutes: (mins: number) => ipcRenderer.send('browser:setAutoSleepMinutes', mins),
  toggleAdblock: () => ipcRenderer.send('browser:toggleAdblock'),

  back: () => ipcRenderer.send('tab:back'),
  forward: () => ipcRenderer.send('tab:forward'),
  reload: () => ipcRenderer.send('tab:reload'),
  toggleMute: (tabId?: string) => ipcRenderer.send('tab:toggleMute', tabId),
  toggleDevTools: () => ipcRenderer.send('tab:toggleDevTools'),
  findInPage: (query: string, forward: boolean) => ipcRenderer.send('tab:find', query, forward),
  stopFindInPage: () => ipcRenderer.send('tab:stopFind'),
  closePeek: () => ipcRenderer.send('peek:close'),
  expandPeek: () => ipcRenderer.send('peek:expand'),
  setOverlayOpen: (open: boolean) => ipcRenderer.send('ui:overlayOpen', open),

  onState: (cb: (state: AppStateSnapshot) => void) => {
    ipcRenderer.on('browser:state', (_e, state: AppStateSnapshot) => cb(state))
  },
  onShortcut: (channel: string, cb: (payload?: unknown) => void) => {
    ipcRenderer.on(channel, (_e, payload?: unknown) => cb(payload))
  }
}

contextBridge.exposeInMainWorld('enteng', api)
