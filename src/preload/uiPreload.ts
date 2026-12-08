import { contextBridge, ipcRenderer } from 'electron'
import { AppStateSnapshot } from '../shared/types'

const api = {
  getState: (): Promise<AppStateSnapshot> => ipcRenderer.invoke('browser:getState'),
  openTab: (url: string) => ipcRenderer.send('browser:openTab', url),
  selectTab: (tabId: string) => ipcRenderer.send('browser:selectTab', tabId),
  closeTab: (tabId: string) => ipcRenderer.send('browser:closeTab', tabId),
  navigate: (input: string) => ipcRenderer.send('browser:navigate', input),
  switchSpace: (spaceId: string) => ipcRenderer.send('browser:switchSpace', spaceId),
  toggleSidebar: () => ipcRenderer.send('browser:toggleSidebar'),
  sleepTab: (tabId: string) => ipcRenderer.send('browser:sleepTab', tabId),
  sleepAllIdle: () => ipcRenderer.send('browser:sleepAllIdle'),
  bookmarkActive: () => ipcRenderer.send('browser:bookmarkActive'),
  toggleFolder: (folderId: string) => ipcRenderer.send('browser:toggleFolder', folderId),
  setAutoSleepMinutes: (mins: number) => ipcRenderer.send('browser:setAutoSleepMinutes', mins),
  toggleAdblock: () => ipcRenderer.send('browser:toggleAdblock'),

  back: () => ipcRenderer.send('tab:back'),
  forward: () => ipcRenderer.send('tab:forward'),
  reload: () => ipcRenderer.send('tab:reload'),
  toggleMute: () => ipcRenderer.send('tab:toggleMute'),
  toggleDevTools: () => ipcRenderer.send('tab:toggleDevTools'),
  findInPage: (query: string, forward: boolean) => ipcRenderer.send('tab:find', query, forward),
  stopFindInPage: () => ipcRenderer.send('tab:stopFind'),
  setOverlayState: (commandBar: boolean, findBar: boolean) =>
    ipcRenderer.send('ui:overlayState', commandBar, findBar),

  onState: (cb: (state: AppStateSnapshot) => void) => {
    ipcRenderer.on('browser:state', (_e, state: AppStateSnapshot) => cb(state))
  },
  onShortcut: (channel: string, cb: (payload?: unknown) => void) => {
    ipcRenderer.on(channel, (_e, payload?: unknown) => cb(payload))
  }
}

contextBridge.exposeInMainWorld('enteng', api)
