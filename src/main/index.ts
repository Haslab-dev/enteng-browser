import { app, BaseWindow, Menu, MenuItemConstructorOptions, nativeImage, nativeTheme, WebContentsView } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { AdblockManager } from './adblocker'
import { BrowserWindowController } from './browserTypes'
import { matchSpaceForUrl } from './contentTools'
import { openLittleEntengWindow } from './littleEnteng'
import { StateStore } from './store'
import { BrowserManager, createSharedServices, SharedServices } from './viewManager'

app.setName('Enteng')
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// CR-01: Pure Chrome User-Agent globally (prevents Electron/Enteng leaks in UA & Client Hints)
const chromeVer = process.versions.chrome || '136.0.0.0'
app.userAgentFallback = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`
// Lightweight RAM/cache tuning for 8 GB Macs
app.commandLine.appendSwitch('process-per-site')
app.commandLine.appendSwitch('disk-cache-size', '104857600')
app.commandLine.appendSwitch('media-cache-size', '52428800')
app.commandLine.appendSwitch('disable-features', 'BackForwardCache')
app.commandLine.appendSwitch('renderer-process-limit', '4') // bound renderer spawns on 8 GB Macs without capping active tab heap (e.g. Figma)

let services: SharedServices | null = null
let windowSeq = 0
let pendingOpenUrl: string | null = null

async function createBrowserWindow (opts?: { isPrivate?: boolean; initialUrl?: string }): Promise<void> {
  if (!services) return
  const isPrivate = Boolean(opts?.isPrivate)
  const windowId = `win-${++windowSeq}`

  const iconPath = path.resolve(__dirname, '../../assets/icon.png')
  const hasIcon = fs.existsSync(iconPath)
  if (process.platform === 'darwin' && hasIcon && app.dock) {
    app.dock.setIcon(nativeImage.createFromPath(iconPath))
  }

  const offset = ((windowSeq - 1) % 5) * 22
  const win = new BaseWindow({
    width: 1320,
    height: 840,
    minWidth: 760,
    minHeight: 500,
    ...(offset > 0 ? { x: 80 + offset, y: 60 + offset } : {}),
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 12 },
    // CR-2026.12-PLATFORM-01 WS-01: match the OS appearance so the window
    // never flashes the wrong base color before the renderer paints.
    backgroundColor: nativeTheme.shouldUseDarkColors
      ? (isPrivate ? '#191622' : '#1E1F23')
      : (isPrivate ? '#f7f3fb' : '#F6F7F9'),
    title: isPrivate ? 'Enteng — Private' : 'Enteng',
    ...(hasIcon ? { icon: iconPath } : {})
  })

  const uiView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/uiPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  uiView.setBackgroundColor('#00000000')
  win.contentView.addChildView(uiView)

  const bm = new BrowserManager(windowId, win, uiView, services, { isPrivate })
  services.windows.set(windowId, bm)
  services.focusedWindowId = windowId

  win.on('focus', () => {
    if (services) services.focusedWindowId = windowId
  })

  win.on('resize', () => {
    bm.layoutViews()
  })

  win.on('closed', () => {
    bm.shutdown()
    if (services) {
      services.windows.delete(windowId)
      if (services.focusedWindowId === windowId) {
        services.focusedWindowId = services.windows.keys().next().value || null
      }
    }
  })

  const htmlPath = path.resolve(__dirname, '../../src/renderer/index.html')
  await uiView.webContents.loadFile(htmlPath)
  bm.initFirstView(opts?.initialUrl)
}

function getFocusedManager (): BrowserWindowController | undefined {
  if (!services) return undefined
  if (services.focusedWindowId) {
    const focused = services.windows.get(services.focusedWindowId)
    if (focused) return focused
  }
  return services.windows.values().next().value
}

function buildAppMenu (): void {
  const sendUI = (channel: string, payload?: unknown) => {
    getFocusedManager()?.sendShortcut(channel, payload)
  }

  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    {
      label: 'File',
      submenu: [
        {
          label: 'New Tab / Command Bar',
          accelerator: 'CmdOrCtrl+T',
          click: () => sendUI('shortcut:commandBar')
        },
        {
          label: 'New Window',
          accelerator: 'CmdOrCtrl+N',
          click: () => void createBrowserWindow({ isPrivate: false })
        },
        {
          label: 'New Private Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => void createBrowserWindow({ isPrivate: true })
        },
        {
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => getFocusedManager()?.reopenLastClosedTab()
        },
        {
          label: 'Focus Address Bar',
          accelerator: 'CmdOrCtrl+L',
          click: () => sendUI('shortcut:addressBar')
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => sendUI('shortcut:closeActiveTab')
        },
        {
          label: 'History',
          accelerator: 'CmdOrCtrl+Y',
          click: () => sendUI('shortcut:history')
        },
        {
          label: 'Downloads',
          accelerator: 'CmdOrCtrl+Shift+J',
          click: () => sendUI('shortcut:downloads')
        },
        { type: 'separator' },
        {
          label: 'Print...',
          accelerator: 'CmdOrCtrl+P',
          click: () => getFocusedManager()?.printActiveTab()
        },
        {
          label: 'Export as PDF...',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => void getFocusedManager()?.exportActivePDF()
        },
        {
          label: 'Settings & Migration',
          accelerator: 'CmdOrCtrl+,',
          click: () => sendUI('shortcut:settings')
        },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Sidebar',
          accelerator: 'CmdOrCtrl+S',
          click: () => getFocusedManager()?.toggleSidebar()
        },
        {
          label: 'Toggle Reader Mode',
          accelerator: 'Alt+CmdOrCtrl+R',
          click: () => sendUI('shortcut:reader')
        },
        {
          label: 'Capture Area Screenshot',
          accelerator: 'CmdOrCtrl+Shift+X',
          click: () => sendUI('shortcut:screenshot')
        },
        {
          label: 'Copy Current URL',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            const bm = getFocusedManager()
            const copied = bm?.copyActiveURL()
            if (copied) bm?.sendToast('URL copied to clipboard')
          }
        },
        {
          label: 'Find in Page',
          accelerator: 'CmdOrCtrl+F',
          click: () => sendUI('shortcut:find')
        },
        {
          label: 'Reload Tab',
          accelerator: 'CmdOrCtrl+R',
          click: () => sendUI('shortcut:reload')
        },
        {
          label: 'Hard Reload (Bypass Cache)',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => {
            const bm = getFocusedManager()
            const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
            if (view && !view.webContents.isDestroyed()) view.webContents.reloadIgnoringCache()
          }
        },
        {
          label: 'View Page Source',
          accelerator: 'CmdOrCtrl+U',
          click: () => {
            const bm = getFocusedManager()
            const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
            if (view && !view.webContents.isDestroyed()) {
              const u = view.webContents.getURL()
              if (u && !u.startsWith('view-source:')) bm?.openTab(`view-source:${u}`, true)
            }
          }
        },
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => getFocusedManager()?.adjustZoom(0.5)
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => getFocusedManager()?.adjustZoom(-0.5)
        },
        {
          label: 'Actual Size',
          accelerator: 'CmdOrCtrl+0',
          click: () => getFocusedManager()?.adjustZoom(0, true)
        },
        {
          label: 'Sleep Idle Tabs Now',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            const bm = getFocusedManager()
            const count = bm ? bm.sleepIdleTabs(true) : 0
            bm?.sendToast(count > 0 ? `Slept ${count} idle tab(s)` : 'No idle tabs to sleep')
          }
        },
        { type: 'separator' },
        {
          label: 'Toggle Tab DevTools',
          accelerator: 'Alt+CmdOrCtrl+I',
          click: () => sendUI('shortcut:devtools')
        },
        {
          label: 'Toggle UI DevTools',
          accelerator: 'Alt+CmdOrCtrl+U',
          click: () => getFocusedManager()?.toggleUiDevTools()
        }
      ]
    },
    { role: 'windowMenu' }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  if (!url) return
  if (!services) {
    pendingOpenUrl = url
    return
  }
  if (services.shared.settings.openExternalInLittleEnteng !== false) {
    void openLittleEntengWindow(url, services)
    return
  }
  const matched = matchSpaceForUrl(url, services.shared.routingRules, services.shared.spaces)
  const normalWin = Array.from(services.windows.values()).find((w) => !w.isPrivate)
  if (normalWin) {
    if (matched) normalWin.switchSpace(matched.id)
    normalWin.openTab(url, true)
    normalWin.win.focus()
  } else {
    void createBrowserWindow({ isPrivate: false, initialUrl: url })
  }
})

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && typeof app.configureWebAuthn === 'function') {
    try {
      app.configureWebAuthn({
        touchID: {
          keychainAccessGroup: 'com.hasdev.enteng.webauthn',
          promptReason: 'authenticate with $1'
        }
      })
    } catch {
      // Requires keychain-access-groups entitlement on signed macOS builds
    }
  }
  const store = new StateStore()
  const initialData = store.load()

  // CR-2026.12-PLATFORM-01 WS-01: resolve the theme before any window exists so
  // the first paint already uses the correct palette (no dark/light flash).
  nativeTheme.themeSource = initialData.settings.themeMode ?? 'system'

  const adblocker = new AdblockManager()
  void adblocker.init(initialData.settings.adblockEnabled)

  services = createSharedServices(store, adblocker, createBrowserWindow)
  BrowserManager.registerGlobalIPC(services)
  buildAppMenu()

  // CR-2026.12-PLATFORM-01 WS-01: live OS appearance changes re-broadcast state
  // so the renderer can swap its palette without a restart.
  nativeTheme.on('updated', () => {
    if (!services) return
    for (const w of services.windows.values()) {
      w.emitStatePublic()
    }
  })

  const initialUrl = pendingOpenUrl || undefined
  pendingOpenUrl = null
  if (initialUrl && services.shared.settings.openExternalInLittleEnteng !== false) {
    await createBrowserWindow({ isPrivate: false })
    void openLittleEntengWindow(initialUrl, services)
  } else {
    void createBrowserWindow({ isPrivate: false, initialUrl })
  }
})

let isQuitting = false

function forceCleanExit (): void {
  if (isQuitting) return
  isQuitting = true
  services?.syncMgr.stop()
  if (services) {
    for (const bm of Array.from(services.windows.values())) {
      try {
        bm.shutdown()
      } catch {
        // ignore
      }
      try {
        if (!bm.win.isDestroyed()) bm.win.destroy()
      } catch {
        // ignore
      }
    }
    const flush = services.sessionMgr.flushAllPersistentSessions()
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 400))
    void Promise.race([flush, timeout]).finally(() => {
      app.exit(0)
    })
  } else {
    app.exit(0)
  }
}

app.on('before-quit', (event) => {
  if (isQuitting) return
  event.preventDefault()
  forceCleanExit()
})

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    forceCleanExit()
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (services && services.windows.size === 0) {
    void createBrowserWindow({ isPrivate: false })
  }
})
