import { BaseWindow, ipcMain, WebContentsView } from 'electron'
import * as path from 'path'
import { Space } from '../shared/types'
import { SharedServices } from './browserTypes'
import { matchSpaceForUrl } from './contentTools'

interface LittleInstance {
  win: BaseWindow
  headerView: WebContentsView
  pageView: WebContentsView
  url: string
  space: Space
}

const HEADER_H = 40
const littleWindows = new Map<number, LittleInstance>()
let ipcRegistered = false

function resolveTargetSpace (rawUrl: string, services: SharedServices, preferredSpaceId?: string): Space {
  const matched = matchSpaceForUrl(rawUrl, services.shared.routingRules, services.shared.spaces)
  if (matched) return matched
  if (preferredSpaceId) {
    const pref = services.shared.spaces.find((s) => s.id === preferredSpaceId)
    if (pref) return pref
  }
  return services.shared.spaces.find((s) => s.id === services.shared.activeSpaceId) || services.shared.spaces[0]
}

function sendLittleState (inst: LittleInstance): void {
  if (!inst.headerView.webContents.isDestroyed()) {
    inst.headerView.webContents.send('little:state', {
      url: inst.url,
      spaceName: inst.space.name,
      spaceAccent: inst.space.accent
    })
  }
}

function moveLittleToMain (inst: LittleInstance, services: SharedServices): void {
  const targetUrl = inst.url
  const spaceId = inst.space.id
  if (!inst.win.isDestroyed()) inst.win.close()

  const normalWin = Array.from(services.windows.values()).find((w) => !w.isPrivate)
  if (normalWin) {
    normalWin.switchSpace(spaceId)
    normalWin.openTab(targetUrl, true)
    normalWin.win.focus()
  } else {
    void services.createWindow({ isPrivate: false, initialUrl: targetUrl })
  }
}

export function registerLittleEntengIPC (services: SharedServices): void {
  if (ipcRegistered) return
  ipcRegistered = true

  const findBySender = (senderId: number): LittleInstance | undefined => {
    for (const inst of littleWindows.values()) {
      if (
        (!inst.headerView.webContents.isDestroyed() && inst.headerView.webContents.id === senderId) ||
        (!inst.pageView.webContents.isDestroyed() && inst.pageView.webContents.id === senderId)
      ) {
        return inst
      }
    }
    return undefined
  }

  ipcMain.on('little:close', (e) => {
    const inst = findBySender(e.sender.id)
    if (inst && !inst.win.isDestroyed()) inst.win.close()
  })
  ipcMain.on('little:moveToMain', (e) => {
    const inst = findBySender(e.sender.id)
    if (inst) moveLittleToMain(inst, services)
  })
}

export async function openLittleEntengWindow (
  rawUrl: string,
  services: SharedServices,
  preferredSpaceId?: string
): Promise<void> {
  registerLittleEntengIPC(services)
  const space = resolveTargetSpace(rawUrl, services, preferredSpaceId)
  const sess = services.sessionMgr.getSessionForPartition(space.partition)

  const win = new BaseWindow({
    width: 840,
    height: 640,
    minWidth: 520,
    minHeight: 420,
    frame: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 12 },
    backgroundColor: '#1b1c21'
  })

  const headerView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/littlePreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  const pageView = new WebContentsView({
    webPreferences: {
      session: sess,
      preload: path.join(__dirname, '../preload/tabPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true,
      sandbox: true
    }
  })

  win.contentView.addChildView(headerView)
  win.contentView.addChildView(pageView)

  const inst: LittleInstance = { win, headerView, pageView, url: rawUrl, space }
  littleWindows.set(win.id, inst)

  const layout = () => {
    if (win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    headerView.setBounds({ x: 0, y: 0, width: w, height: HEADER_H })
    pageView.setBounds({ x: 0, y: HEADER_H, width: w, height: Math.max(0, h - HEADER_H) })
  }
  layout()
  win.on('resize', layout)
  win.on('closed', () => {
    littleWindows.delete(win.id)
    try {
      if (!pageView.webContents.isDestroyed()) pageView.webContents.close({ waitForBeforeUnload: false })
      if (!headerView.webContents.isDestroyed()) headerView.webContents.close({ waitForBeforeUnload: false })
    } catch {
      // ignore
    }
  })

  pageView.webContents.on('did-navigate', (_e, nextUrl) => {
    inst.url = nextUrl
    inst.space = resolveTargetSpace(nextUrl, services, space.id)
    sendLittleState(inst)
  })
  pageView.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const mod = process.platform === 'darwin' ? input.meta : input.control
    if (input.key === 'Escape') {
      event.preventDefault()
      if (!win.isDestroyed()) win.close()
    } else if (mod && input.key.toLowerCase() === 'o') {
      event.preventDefault()
      moveLittleToMain(inst, services)
    }
  })

  await headerView.webContents.loadFile(path.resolve(__dirname, '../../src/renderer/little.html'))
  sendLittleState(inst)
  void pageView.webContents.loadURL(rawUrl)
}
