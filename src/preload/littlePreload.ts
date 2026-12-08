import { contextBridge, ipcRenderer } from 'electron'

export interface LittleEntengState {
  url: string
  spaceName: string
  spaceAccent: string
}

contextBridge.exposeInMainWorld('littleEnteng', {
  moveToMain: () => ipcRenderer.send('little:moveToMain'),
  close: () => ipcRenderer.send('little:close'),
  onState: (cb: (state: LittleEntengState) => void) => {
    ipcRenderer.on('little:state', (_e, state: LittleEntengState) => cb(state))
  }
})
