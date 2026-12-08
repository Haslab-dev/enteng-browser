import { app, BaseWindow, Menu, MenuItemConstructorOptions, nativeImage, WebContentsView } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { AdblockManager } from './adblocker'
import { StateStore } from './store'
import { BrowserManager } from './viewManager'

app.setName('Enteng')
// CR-01: Pure Chrome User-Agent globally (prevents Electron/Enteng leaks in UA & Client Hints)
const chromeVer = process.versions.chrome || '136.0.0.0'
app.userAgentFallback = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`
// Share renderer processes across same-site tabs to reduce RAM footprint on 8 GB Macs
app.commandLine.appendSwitch('process-per-site')

let mainWindow: BaseWindow | null = null
let browserManager: BrowserManager | null = null

async function createMainWindow (): Promise<void> {
  const store = new StateStore()
  const initialData = store.load()
  const adblocker = new AdblockManager()
  void adblocker.init(initialData.settings.adblockEnabled)

  const iconPath = path.resolve(__dirname, '../../assets/icon.png')
  const hasIcon = fs.existsSync(iconPath)
  if (process.platform === 'darwin' && hasIcon && app.dock) {
    app.dock.setIcon(nativeImage.createFromPath(iconPath))
  }

  mainWindow = new BaseWindow({
    width: 1320,
    height: 840,
    minWidth: 760,
    minHeight: 500,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 12 },
    backgroundColor: '#1E1F23',
    title: 'Enteng',
    ...(hasIcon ? { icon: iconPath } : {})
  })

  const uiView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/uiPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.contentView.addChildView(uiView)
  browserManager = new BrowserManager(mainWindow, uiView, store, adblocker)

  buildAppMenu(uiView, browserManager)

  mainWindow.on('resize', () => {
    browserManager?.layoutViews()
  })

  mainWindow.on('closed', () => {
    browserManager?.shutdown()
    browserManager = null
    mainWindow = null
  })

  const htmlPath = path.resolve(__dirname, '../../src/renderer/index.html')
  await uiView.webContents.loadFile(htmlPath)
  browserManager.initFirstView()
}

function buildAppMenu (uiView: WebContentsView, bm: BrowserManager): void {
  const sendUI = (channel: string, payload?: unknown) => {
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.focus()
      uiView.webContents.send(channel, payload)
    }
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
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => bm.reopenLastClosedTab()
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
          click: () => bm.toggleSidebar()
        },
        {
          label: 'Copy Current URL',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            const copied = bm.copyActiveURL()
            if (copied) sendUI('shortcut:toast', 'URL copied to clipboard')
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
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => bm.adjustZoom(0.5)
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => bm.adjustZoom(-0.5)
        },
        {
          label: 'Actual Size',
          accelerator: 'CmdOrCtrl+0',
          click: () => bm.adjustZoom(0, true)
        },
        {
          label: 'Sleep Idle Tabs Now',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            const count = bm.sleepIdleTabs(true)
            sendUI('shortcut:toast', count > 0 ? `Slept ${count} idle tab(s)` : 'No idle tabs to sleep')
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
          click: () => uiView.webContents.toggleDevTools()
        }
      ]
    },
    { role: 'windowMenu' }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(() => {
  void createMainWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (!mainWindow) {
    void createMainWindow()
  }
})
