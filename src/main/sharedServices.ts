import { AdblockManager } from './adblocker'
import { BrowserWindowController, SharedAppData, SharedServices } from './browserTypes'
import { FaviconCache } from './faviconCache'
import { HistoryStore } from './historyStore'
import { SessionManager } from './sessionManager'
import { StateStore } from './store'
import { SyncManager } from './syncManager'
import { PasswordVault } from './vault'

export function createSharedServices (
  store: StateStore,
  adblocker: AdblockManager,
  createWindow: (opts?: { isPrivate?: boolean; initialUrl?: string }) => Promise<void>
): SharedServices {
  const data = store.load()
  const history = new HistoryStore()
  const vault = new PasswordVault()
  const faviconCache = new FaviconCache()
  const windows = new Map<string, BrowserWindowController>()

  const shared: SharedAppData = {
    spaces: data.spaces,
    activeSpaceId: data.activeSpaceId,
    favorites: data.favorites,
    folders: data.folders,
    settings: data.settings,
    routingRules: data.routingRules || [],
    siteBoosts: data.siteBoosts || {},
    presets: data.presets || [],
    zoomLevels: data.zoomLevels || {},
    permissions: data.permissions || {},
    neverSaveOrigins: data.neverSaveOrigins || [],
    downloadHistory: (data.downloads || []).slice(0, 50),
    notesClipboard: data.notesClipboard || []
  }

  let servicesRef!: SharedServices

  const syncMgr = new SyncManager(
    history,
    vault,
    () => ({
      spaces: shared.spaces,
      favorites: shared.favorites,
      folders: shared.folders,
      presets: shared.presets,
      syncFolderPath: shared.settings.syncFolderPath
    }),
    () => {
      servicesRef.saveSharedState()
      servicesRef.broadcastShared()
    }
  )

  const sessionMgr = new SessionManager(adblocker, {
    onDownloadLifecycle: (dl) => {
      const idx = shared.downloadHistory.findIndex((x) => x.id === dl.id)
      if (idx !== -1) shared.downloadHistory[idx] = dl
      else shared.downloadHistory.unshift(dl)
      shared.downloadHistory = shared.downloadHistory.slice(0, 50)
      servicesRef.saveSharedState()
      servicesRef.broadcastShared()
    },
    onDownloadProgress: (dl) => {
      const idx = shared.downloadHistory.findIndex((x) => x.id === dl.id)
      if (idx !== -1) shared.downloadHistory[idx] = dl
      else shared.downloadHistory.unshift(dl)
      for (const bm of windows.values()) {
        bm.sendDownloadProgress(dl)
      }
    },
    getSavedPermission: (origin, permKey) => shared.permissions[origin]?.[permKey],
    onPermissionRequest: (origin, permKey, webContentsId, callback) => {
      let owner: BrowserWindowController | undefined
      for (const bm of windows.values()) {
        if (bm.ownsWebContents(webContentsId)) {
          owner = bm
          break
        }
      }
      if (!owner) {
        owner = (servicesRef.focusedWindowId && windows.get(servicesRef.focusedWindowId)) || windows.values().next().value
      }
      if (!owner) {
        callback(false)
        return
      }
      owner.enqueuePermission(origin, permKey, webContentsId, callback)
    }
  })

  servicesRef = {
    store,
    adblocker,
    history,
    vault,
    faviconCache,
    sessionMgr,
    syncMgr,
    shared,
    initialTabs: data.tabs,
    initialActiveTabId: data.activeTabId,
    consumedInitialTabs: false,
    windows,
    focusedWindowId: null,
    createWindow,
    broadcastShared: (excludeWindowId?: string) => {
      for (const [id, bm] of windows.entries()) {
        if (id !== excludeWindowId) {
          bm.emitStatePublic()
        }
      }
    },
    saveSharedState: (preferredWindow?: BrowserWindowController) => {
      const normalWin =
        (preferredWindow && !preferredWindow.isPrivate ? preferredWindow : undefined) ||
        Array.from(windows.values()).find((w) => !w.isPrivate)
      const persisted = normalWin
        ? normalWin.snapshotForPersist()
        : {
            spaces: shared.spaces,
            activeSpaceId: shared.activeSpaceId,
            favorites: shared.favorites,
            folders: shared.folders,
            tabs: servicesRef.initialTabs,
            activeTabId: servicesRef.initialActiveTabId,
            settings: shared.settings,
            routingRules: shared.routingRules,
            siteBoosts: shared.siteBoosts,
            presets: shared.presets,
            zoomLevels: shared.zoomLevels,
            permissions: shared.permissions,
            neverSaveOrigins: shared.neverSaveOrigins,
            downloads: shared.downloadHistory.slice(0, 50),
            notesClipboard: shared.notesClipboard
          }
      store.scheduleSave(persisted)
    }
  }

  for (const sp of shared.spaces) {
    sessionMgr.getSessionForPartition(sp.partition)
  }
  syncMgr.startBackgroundSync()

  return servicesRef
}
