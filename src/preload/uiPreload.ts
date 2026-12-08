import { contextBridge, ipcRenderer } from 'electron'
import { AppStateSnapshot, HistoryEntry, ImportResult, ImportSourceInfo } from '../shared/types'

const api = {
  getState: (): Promise<AppStateSnapshot> => ipcRenderer.invoke('browser:getState'),
  searchHistory: (query: string): Promise<HistoryEntry[]> => ipcRenderer.invoke('history:search', query),
  detectImportSources: (): Promise<ImportSourceInfo[]> => ipcRenderer.invoke('import:detect'),
  runImport: (sourceId: string): Promise<ImportResult> => ipcRenderer.invoke('import:run', sourceId),
  importVaultCSV: (): Promise<{ imported: number }> => ipcRenderer.invoke('vault:importCSV'),

  openTab: (url: string) => ipcRenderer.send('browser:openTab', url),
  selectTab: (tabId: string) => ipcRenderer.send('browser:selectTab', tabId),
  toggleSplit: (tabId: string) => ipcRenderer.send('browser:toggleSplit', tabId),
  closeTab: (tabId: string) => ipcRenderer.send('browser:closeTab', tabId),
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
