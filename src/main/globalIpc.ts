import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import * as fs from 'fs'
import { AutofillLookupResult, BrowserSettings, ClearBrowsingDataOptions, ShortcutItem, SiteBoostRule, Space, TabState } from '../shared/types'
import { applySiteBoostToWebContents } from './boostsHelper'
import { BrowserWindowController, SharedServices } from './browserTypes'
import { hostFromUrl, shortTitleFromURL } from './contentTools'
import { detectImportSources, importBookmarksHTML, runBrowserImport } from './importer'
import { openLittleEntengWindow } from './littleEnteng'
import { readScratchpadFile, writeScratchpadFile } from './syncManager'
import { normalizeOrigin } from './vault'

type ResolveBm = (senderId: number) => BrowserWindowController | undefined

function registerSearchAndWindowIPC (services: SharedServices, resolveBm: ResolveBm): void {
  let suggestAbort: AbortController | null = null

  ipcMain.handle('browser:getState', (e) => {
    const bm = resolveBm(e.sender.id)
    return bm ? bm.buildSnapshot() : null
  })
  ipcMain.handle('search:suggest', async (_e, rawQuery: string) => {
    const q = rawQuery.trim()
    if (!q || q.startsWith('>') || q.includes('://')) return []
    if (suggestAbort) suggestAbort.abort()
    suggestAbort = new AbortController()
    const ctrl = suggestAbort
    const timer = setTimeout(() => ctrl.abort(), 1500)
    try {
      const isDdg = (services.shared.settings.searchEngineUrl || '').includes('duckduckgo')
      const endpoint = isDdg
        ? `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`
        : `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`
      const res = await fetch(endpoint, { signal: ctrl.signal })
      if (!res.ok) return []
      const json = (await res.json()) as unknown
      if (Array.isArray(json) && Array.isArray(json[1])) {
        return (json[1] as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 6)
      }
      return []
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
  })
  ipcMain.handle('browser:setDefaultBrowser', (e) => {
    const bm = resolveBm(e.sender.id)
    const okHttp = app.setAsDefaultProtocolClient('http')
    const okHttps = app.setAsDefaultProtocolClient('https')
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return okHttp && okHttps
  })
  ipcMain.on('browser:newWindow', (_e, isPrivate?: boolean) => {
    void services.createWindow({ isPrivate: Boolean(isPrivate) })
  })
  ipcMain.on('browser:toggleSidebar', (e) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    if (services.shared.settings.tabLayout === 'topbar') {
      services.shared.settings.tabLayout = 'sidebar'
      services.shared.settings.sidebarVisible = true
    } else {
      bm.toggleSidebar()
      return
    }
    bm.layoutViews()
    bm.persistAndEmit()
  })
  ipcMain.on('browser:updateSettings', (e, patch: Partial<BrowserSettings>) => {
    const bm = resolveBm(e.sender.id)
    if (!patch || typeof patch !== 'object') return
    const prevLayout = services.shared.settings.tabLayout
    services.shared.settings = { ...services.shared.settings, ...patch }
    if (patch.adblockEnabled !== undefined) {
      services.adblocker.setEnabled(patch.adblockEnabled)
    }
    if (patch.tabLayout !== undefined && patch.tabLayout !== prevLayout) {
      services.shared.settings.sidebarVisible = patch.tabLayout === 'sidebar'
      for (const w of services.windows.values()) w.layoutViews()
    }
    if (patch.sidebarWidth !== undefined) {
      for (const w of services.windows.values()) w.layoutViews()
    }
    if (patch.maxActiveTabs !== undefined) {
      for (const w of services.windows.values()) w.enforceActiveTabCap()
    }
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:setAutoSleepMinutes', (e, mins: number) => {
    const bm = resolveBm(e.sender.id)
    services.shared.settings.autoSleepMinutes = mins
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:toggleAdblock', (e) => {
    const bm = resolveBm(e.sender.id)
    services.shared.settings.adblockEnabled = !services.shared.settings.adblockEnabled
    services.adblocker.setEnabled(services.shared.settings.adblockEnabled)
    bm?.persistAndEmit()
  })
  ipcMain.on('ui:overlayOpen', (e, open: boolean) => resolveBm(e.sender.id)?.setOverlayOpen(open))
  // CR-002: live sidebar drag — relayout page views every move without persisting
  ipcMain.on('sidebar:liveResize', (e, w: number) => {
    const width = Math.max(232, Math.min(560, Math.round(w)))
    if (services.shared.settings.sidebarWidth === width) return
    services.shared.settings.sidebarWidth = width
    for (const win of services.windows.values()) win.layoutViews()
  })
  ipcMain.on('ui:scratchpadSplit', (e, open: boolean) => resolveBm(e.sender.id)?.setScratchpadSplit(open))
  ipcMain.handle('scratchpad:read', () => readScratchpadFile())
  ipcMain.handle('scratchpad:write', (_e, text: string) => writeScratchpadFile(text))
  ipcMain.on('preset:save', (e, name: string) => resolveBm(e.sender.id)?.saveWorkspacePreset(name))
  ipcMain.on('preset:load', (e, presetId: string) => resolveBm(e.sender.id)?.loadWorkspacePreset(presetId))
  ipcMain.on('preset:delete', (e, presetId: string) => {
    const bm = resolveBm(e.sender.id)
    const before = services.shared.presets.length
    services.shared.presets = services.shared.presets.filter((p) => p.id !== presetId)
    if (services.shared.presets.length !== before) {
      services.syncMgr.recordDeletion(presetId)
      bm?.persistAndEmit()
    }
  })
  ipcMain.on('tab:activate-self', (e) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    for (const [tabId, view] of bm.views.entries()) {
      if (!view.webContents.isDestroyed() && view.webContents.id === e.sender.id) {
        bm.activateTab(tabId)
        break
      }
    }
  })

  ipcMain.on('tab:leftEdgeHover', (e) => {
    const bm = resolveBm(e.sender.id)
    if (bm && services.shared.settings.tabLayout !== 'topbar' && !services.shared.settings.sidebarVisible && !bm.overlayOpen) {
      if (!bm.uiView.webContents.isDestroyed()) {
        bm.uiView.webContents.send('shortcut:leftEdgeHover')
      }
    }
  })
}

function registerPrivacyAndDownloadIPC (services: SharedServices, resolveBm: ResolveBm): void {
  ipcMain.handle('browser:clearBrowsingData', async (e, opts: ClearBrowsingDataOptions) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return false
    const targetSpaces =
      opts.scope === 'current'
        ? (bm.isPrivate ? [] : services.shared.spaces.filter((sp) => sp.id === bm.activeSpaceId))
        : services.shared.spaces
    if (opts.history) {
      const now = Date.now()
      const sinceMs = opts.range === '1h' ? now - 3600_000 : opts.range === '24h' ? now - 86400_000 : 0
      services.history.clearSince(sinceMs)
    }
    if (opts.cache || opts.cookies) {
      for (const sp of targetSpaces) {
        await services.sessionMgr.clearSessionData(sp.partition, {
          cache: Boolean(opts.cache),
          cookies: Boolean(opts.cookies)
        })
      }
    }
    bm.emitStatePublic()
    services.broadcastShared(bm.windowId)
    return true
  })
  ipcMain.handle('browser:clearCache', async (e) => {
    const bm = resolveBm(e.sender.id)
    for (const sp of services.shared.spaces) {
      await services.sessionMgr.getSessionForPartition(sp.partition).clearCache()
    }
    if (bm) {
      bm.sleepIdleTabs(true)
      bm.refreshMemoryStats()
      bm.emitMemoryStats(true)
    }
    return true
  })
  ipcMain.handle('history:search', (_e, query: string, limit?: number) => services.history.search(query, limit ?? 12))
  ipcMain.handle('history:delete', (e, url: string) => {
    const ok = services.history.deleteEntry(url)
    if (ok) {
      const bm = resolveBm(e.sender.id)
      bm?.emitStatePublic()
      services.broadcastShared(bm?.windowId)
    }
    return ok
  })
  ipcMain.handle('history:clear', (e) => {
    services.history.clearAll()
    const bm = resolveBm(e.sender.id)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return true
  })

  ipcMain.on('permissions:respond', (e, payload: { id: string; allow: boolean; remember: boolean }) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const idx = bm.pendingPermissionQueue.findIndex((p) => p.prompt.id === payload.id)
    if (idx === -1) return
    const [entry] = bm.pendingPermissionQueue.splice(idx, 1)
    if (payload.remember && !bm.isPrivate) {
      if (!services.shared.permissions[entry.prompt.origin]) {
        services.shared.permissions[entry.prompt.origin] = {}
      }
      services.shared.permissions[entry.prompt.origin][entry.prompt.permission] = payload.allow ? 'allow' : 'block'
    }
    try {
      entry.callback(Boolean(payload.allow))
    } catch {
      // ignore stale callback
    }
    bm.persistAndEmit()
  })
  ipcMain.on('permissions:revoke', (e, origin: string, permKey?: string) => {
    const bm = resolveBm(e.sender.id)
    if (!services.shared.permissions[origin]) return
    if (permKey) {
      delete services.shared.permissions[origin][permKey]
      if (Object.keys(services.shared.permissions[origin]).length === 0) {
        delete services.shared.permissions[origin]
      }
    } else {
      delete services.shared.permissions[origin]
    }
    bm?.persistAndEmit()
  })
  ipcMain.on('permissions:clearAll', (e) => {
    const bm = resolveBm(e.sender.id)
    services.shared.permissions = {}
    bm?.persistAndEmit()
  })

  ipcMain.on('downloads:showInFinder', (_e, id: string) => {
    const dl = services.shared.downloadHistory.find((d) => d.id === id)
    if (dl?.savePath) shell.showItemInFolder(dl.savePath)
  })
  ipcMain.on('downloads:open', (_e, id: string) => {
    const dl = services.shared.downloadHistory.find((d) => d.id === id)
    if (dl?.savePath) void shell.openPath(dl.savePath)
  })
  ipcMain.on('downloads:pause', (e, id: string) => {
    if (services.sessionMgr.pauseDownload(id)) {
      const dl = services.shared.downloadHistory.find((d) => d.id === id)
      if (dl) dl.paused = true
      resolveBm(e.sender.id)?.emitStatePublic()
      services.broadcastShared()
    }
  })
  ipcMain.on('downloads:resume', (e, id: string) => {
    if (services.sessionMgr.resumeDownload(id)) {
      const dl = services.shared.downloadHistory.find((d) => d.id === id)
      if (dl) dl.paused = false
      resolveBm(e.sender.id)?.emitStatePublic()
      services.broadcastShared()
    }
  })
  ipcMain.on('downloads:cancel', (_e, id: string) => {
    services.sessionMgr.cancelDownload(id)
  })
  const removeCompleted = (senderId: number, filterFn: (d: { id: string; state: string }) => boolean) => {
    services.shared.downloadHistory = services.shared.downloadHistory.filter(filterFn)
    const bm = resolveBm(senderId)
    services.saveSharedState(bm)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
  }
  ipcMain.on('downloads:remove', (e, id: string) => removeCompleted(e.sender.id, (d) => d.id !== id))
  ipcMain.on('downloads:clearCompleted', (e) => removeCompleted(e.sender.id, (d) => d.state === 'progressing'))
  ipcMain.on('downloads:clear', (e) => removeCompleted(e.sender.id, (d) => d.state === 'progressing'))
}

function registerVaultAndImportIPC (services: SharedServices, resolveBm: ResolveBm): void {
  ipcMain.handle('import:detect', () => detectImportSources())
  ipcMain.handle('import:run', async (e, sourceId: string) => {
    const bm = resolveBm(e.sender.id)
    const res = await runBrowserImport(
      sourceId,
      bm?.activeSpaceId || services.shared.activeSpaceId,
      services.shared.spaces,
      services.shared.favorites,
      services.shared.folders,
      (entries) => services.history.importBulk(entries),
      (searchUrl) => {
        services.shared.settings.searchEngineUrl = searchUrl
      }
    )
    for (const sp of services.shared.spaces) {
      services.sessionMgr.getSessionForPartition(sp.partition)
    }
    bm?.prefetchAllFavicons()
    bm?.persistAndEmit()
    return res
  })
  ipcMain.handle('import:bookmarksHTML', async (e) => {
    const bm = resolveBm(e.sender.id)
    const pick = await dialog.showOpenDialog({
      title: 'Import Bookmarks HTML (Dia / Chrome / Arc / Firefox)',
      filters: [{ name: 'HTML Files', extensions: ['html', 'htm'] }],
      properties: ['openFile']
    })
    if (pick.canceled || pick.filePaths.length === 0) return { foldersImported: 0, bookmarksImported: 0 }
    const html = fs.readFileSync(pick.filePaths[0], 'utf-8')
    const res = importBookmarksHTML(html, bm?.activeSpaceId || services.shared.activeSpaceId, services.shared.folders)
    bm?.prefetchAllFavicons()
    bm?.persistAndEmit()
    return res
  })
  ipcMain.handle('vault:importCSV', async (e) => {
    const bm = resolveBm(e.sender.id)
    const pick = await dialog.showOpenDialog({
      title: 'Import Passwords CSV (Chrome / Arc / Dia)',
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
      properties: ['openFile']
    })
    if (pick.canceled || pick.filePaths.length === 0) return { imported: 0 }
    const content = fs.readFileSync(pick.filePaths[0], 'utf-8')
    const imported = await services.vault.importCSV(content)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return { imported }
  })
  ipcMain.handle('vault:getForPage', async (e): Promise<AutofillLookupResult> => {
    // Subframe preloads (nodeIntegrationInSubFrames) send from the focused
    // frame; fall back to the top frame when senderFrame is unavailable.
    let pageUrl = e.sender.getURL()
    try {
      const frameUrl = e.senderFrame?.url
      if (frameUrl) pageUrl = frameUrl
    } catch {
      // frame already navigated/destroyed — keep the top-frame URL
    }
    const mode = services.vault.getMode()
    if (mode === 'e2ee-locked') return { state: 'locked', credentials: [] }
    const credentials = await services.vault.getCredentialsForURL(pageUrl)
    return { state: credentials.length > 0 ? 'ready' : 'empty', credentials }
  })
  ipcMain.handle('vault:list', (_e, query: string) => services.vault.listAll(query))
  ipcMain.handle('vault:getDetail', (_e, id: string) => services.vault.getDetail(id))
  ipcMain.on('vault:openUI', (e) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const mode = services.vault.getMode()
    // Land on the vault tab; settings.ts turns this into the unlock prompt.
    bm.sendShortcut('shortcut:settings', { tab: 'vault', mode })
  })
  ipcMain.handle('vault:setupMasterPassword', async (e, pw: string) => {
    const res = await services.vault.setupMasterPassword(pw)
    const bm = resolveBm(e.sender.id)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return res
  })
  ipcMain.handle('vault:unlockMasterPassword', async (e, pw: string) => {
    const ok = await services.vault.unlockMasterPassword(pw)
    const bm = resolveBm(e.sender.id)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return ok
  })
  ipcMain.handle('sync:pickFolder', async (e) => {
    const bm = resolveBm(e.sender.id)
    const pick = await dialog.showOpenDialog({
      title: 'Choose Sync Folder (iCloud Drive, Syncthing, Google Drive, etc.)',
      properties: ['openDirectory', 'createDirectory']
    })
    if (pick.canceled || pick.filePaths.length === 0) return { ok: false, path: '' }
    services.shared.settings.syncFolderPath = pick.filePaths[0]
    services.saveSharedState(bm)
    const res = await services.syncMgr.syncNow()
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return { ok: res.ok, path: pick.filePaths[0], error: res.error }
  })
  ipcMain.handle('sync:clearFolder', (e) => {
    const bm = resolveBm(e.sender.id)
    services.shared.settings.syncFolderPath = undefined
    services.saveSharedState(bm)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return true
  })
  ipcMain.handle('sync:now', async (e) => {
    const bm = resolveBm(e.sender.id)
    const res = await services.syncMgr.syncNow()
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return res
  })
  ipcMain.handle(
    'vault:save',
    async (e, payload: { id: string | null; origin: string; username: string; password: string; note?: string }) => {
      const res = await services.vault.upsertCredential(
        payload.id,
        payload.origin,
        payload.username,
        payload.password,
        payload.note
      )
      const bm = resolveBm(e.sender.id)
      bm?.emitStatePublic()
      services.broadcastShared(bm?.windowId)
      return res
    }
  )
  ipcMain.handle('vault:delete', (e, id: string) => {
    const ok = services.vault.deleteCredential(id)
    const bm = resolveBm(e.sender.id)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
    return ok
  })
  ipcMain.on('vault:offerSave', async (e, payload: { username: string; password: string }) => {
    const bm = resolveBm(e.sender.id)
    if (!bm || bm.isPrivate) return
    const pageUrl = e.sender.getURL()
    const origin = normalizeOrigin(pageUrl)
    const host = hostFromUrl(pageUrl)
    if (!origin || !host || !payload?.password) return
    if (services.shared.neverSaveOrigins.includes(origin)) return
    if (await services.vault.hasExactCredential(pageUrl, payload.username, payload.password)) return
    bm.pendingSaveCredential = {
      origin: pageUrl,
      host,
      username: payload.username,
      password: payload.password,
      isUpdate: await services.vault.hasDifferentPasswordForUser(pageUrl, payload.username, payload.password)
    }
    bm.emitStatePublic()
  })
  ipcMain.on('vault:neverSave', (e, rawOrigin?: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const targetOrigin = normalizeOrigin(rawOrigin || bm.pendingSaveCredential?.origin || '')
    if (targetOrigin && !services.shared.neverSaveOrigins.includes(targetOrigin)) {
      services.shared.neverSaveOrigins.push(targetOrigin)
    }
    bm.pendingSaveCredential = null
    bm.persistAndEmit()
  })
  ipcMain.on('vault:confirmSave', async (e, override?: { origin?: string; username?: string; password?: string }) => {
    const bm = resolveBm(e.sender.id)
    if (!bm || !bm.pendingSaveCredential) return
    const origin = override?.origin?.trim() || bm.pendingSaveCredential.origin
    const username = override?.username !== undefined ? override.username.trim() : bm.pendingSaveCredential.username
    const password = override?.password || bm.pendingSaveCredential.password
    await services.vault.saveCredential(origin, username, password)
    bm.pendingSaveCredential = null
    bm.emitStatePublic()
    services.broadcastShared(bm.windowId)
  })
  ipcMain.on('vault:dismissSave', (e) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    bm.pendingSaveCredential = null
    bm.emitStatePublic()
  })
}

function registerBookmarkSpaceAndTabIPC (services: SharedServices, resolveBm: ResolveBm): void {
  ipcMain.on('browser:reorderTab', (e, fromId: string, toId: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const fromIdx = bm.tabs.findIndex((t) => t.id === fromId)
    const toIdx = bm.tabs.findIndex((t) => t.id === toId)
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return
    const [moved] = bm.tabs.splice(fromIdx, 1)
    bm.tabs.splice(toIdx, 0, moved)
    bm.persistAndEmit()
  })
  ipcMain.on('browser:reorderFavorite', (e, fromId: string, toId: string) => {
    const bm = resolveBm(e.sender.id)
    const fromIdx = services.shared.favorites.findIndex((f) => f.id === fromId)
    const toIdx = services.shared.favorites.findIndex((f) => f.id === toId)
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return
    const [moved] = services.shared.favorites.splice(fromIdx, 1)
    services.shared.favorites.splice(toIdx, 0, moved)
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:moveTabToFolder', (e, tabId: string, folderId: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const tab = bm.tabs.find((t) => t.id === tabId)
    const fld = services.shared.folders.find((f) => f.id === folderId)
    if (!tab || !fld) return
    let item = fld.items.find((i) => i.url === tab.url)
    if (!item) {
      item = {
        id: `bm-${Date.now()}`,
        title: tab.title || shortTitleFromURL(tab.url),
        url: tab.url,
        badge: (tab.title || shortTitleFromURL(tab.url)).slice(0, 2).toUpperCase(),
        favicon: tab.favicon || services.faviconCache.getCachedDataUrl(tab.url)
      }
      fld.items.push(item)
      void services.faviconCache.prefetchShortcuts([item], () => bm.persistAndEmit())
    }
    if (!tab.sourceId) {
      tab.sourceId = item.id
      tab.pinned = true
      tab.pinnedUrl = tab.url
    }
    fld.expanded = true
    bm.persistAndEmit()
  })
  ipcMain.on('browser:moveTabToFavorites', (e, tabId: string, targetFavId?: string) => {
    resolveBm(e.sender.id)?.moveTabToFavorites(tabId, targetFavId)
  })
  ipcMain.on('browser:moveBookmarkToFavorites', (e, folderId: string, itemId: string, targetFavId?: string) => {
    resolveBm(e.sender.id)?.moveBookmarkToFavorites(folderId, itemId, targetFavId)
  })
  ipcMain.on('browser:moveBookmarkToFolder', (e, fromFolderId: string, itemId: string, toFolderId: string) => {
    resolveBm(e.sender.id)?.moveBookmarkToFolder(fromFolderId, itemId, toFolderId)
  })
  ipcMain.on('browser:reorderBookmark', (e, folderId: string, fromItemId: string, toItemId: string, insertAfter = false) => {
    const bm = resolveBm(e.sender.id)
    const fld = services.shared.folders.find((f) => f.id === folderId)
    if (!fld || fromItemId === toItemId) return
    const fromIdx = fld.items.findIndex((i) => i.id === fromItemId)
    if (fromIdx === -1) return
    const [moved] = fld.items.splice(fromIdx, 1)
    let targetIdx = fld.items.findIndex((i) => i.id === toItemId)
    if (targetIdx === -1) {
      fld.items.splice(fromIdx, 0, moved)
      return
    }
    if (insertAfter) targetIdx++
    fld.items.splice(targetIdx, 0, moved)
    fld.updatedAt = Date.now()
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:removeFavorite', (e, favId: string) => resolveBm(e.sender.id)?.removeFavoriteById(favId))
  ipcMain.on('browser:removeBookmark', (e, folderId: string, itemId: string) => resolveBm(e.sender.id)?.removeBookmarkItem(folderId, itemId))

  ipcMain.on('browser:openTab', (e, url: string) => resolveBm(e.sender.id)?.openTab(url, true))
  ipcMain.on('browser:openShortcut', (e, sourceId: string, url: string, title: string) =>
    resolveBm(e.sender.id)?.openPinnedShortcut(sourceId, url, title)
  )
  ipcMain.on('browser:unloadShortcut', (e, tabId: string) => resolveBm(e.sender.id)?.unloadShortcutTab(tabId))
  ipcMain.on('browser:jumpFavorite', (e, idx: number) => resolveBm(e.sender.id)?.openFavoriteByIndex(idx))
  ipcMain.on('browser:jumpLastTab', (e) => resolveBm(e.sender.id)?.activateLastTodayTab())
  ipcMain.on('browser:cycleTab', (e, reverse?: boolean) => resolveBm(e.sender.id)?.cycleRecentTab(Boolean(reverse)))
  ipcMain.on('sidebar:contextMenu', (e, opts: { tabId?: string; sourceId?: string; url?: string; title?: string }) =>
    resolveBm(e.sender.id)?.showSidebarContextMenu(opts)
  )
  ipcMain.on('sidebar:folderContextMenu', (e, folderId: string) => resolveBm(e.sender.id)?.showFolderContextMenu(folderId))
  ipcMain.on('browser:renameFolder', (e, folderId: string, newName: string) => {
    const bm = resolveBm(e.sender.id)
    const fld = services.shared.folders.find((f) => f.id === folderId)
    const clean = newName.trim()
    if (fld && clean) {
      fld.name = clean
      fld.updatedAt = Date.now()
      bm?.persistAndEmit()
    }
  })
  ipcMain.on('browser:selectTab', (e, tabId: string) => resolveBm(e.sender.id)?.activateTab(tabId))
  ipcMain.on('browser:toggleSplit', (e, tabId: string) => resolveBm(e.sender.id)?.toggleSplitTab(tabId))
  ipcMain.on('browser:closeTab', (e, tabId: string) => resolveBm(e.sender.id)?.closeTab(tabId))
  ipcMain.on('browser:reopenClosedTab', (e) => resolveBm(e.sender.id)?.reopenLastClosedTab())
  ipcMain.on('browser:togglePinTab', (e, tabId: string) => {
    const bm = resolveBm(e.sender.id)
    const tab = bm?.tabs.find((t) => t.id === tabId)
    if (!bm || !tab) return
    tab.pinned = !tab.pinned
    tab.pinnedUrl = tab.pinned ? tab.url : undefined
    bm.persistAndEmit()
  })
  ipcMain.on('browser:pinActiveToFavorites', (e) => {
    const bm = resolveBm(e.sender.id)
    const tab = bm?.tabs.find((t) => t.id === bm.activeTabId)
    if (!bm || !tab || !tab.url) return
    if (!services.shared.favorites.some((f) => f.url === tab.url)) {
      const title = tab.title || shortTitleFromURL(tab.url)
      const item: ShortcutItem = {
        id: `fav-${Date.now()}`,
        title: title.slice(0, 20),
        url: tab.url,
        badge: title.trim().slice(0, 2).toUpperCase() || '★',
        favicon: tab.favicon || services.faviconCache.getCachedDataUrl(tab.url),
        updatedAt: Date.now()
      }
      services.shared.favorites.push(item)
      bm.persistAndEmit()
      void services.faviconCache.prefetchShortcuts([item], () => bm.persistAndEmit())
    }
  })
  ipcMain.on('browser:createSpace', (e, name: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm || bm.isPrivate) return
    const clean = name.trim()
    if (!clean) return
    const accents = ['#34D399', '#60A5FA', '#F472B6', '#FBBF24', '#A78BFA']
    const id = `space-${Date.now().toString(36)}`
    const sp: Space = {
      id,
      name: clean,
      accent: accents[services.shared.spaces.length % accents.length],
      partition: `persist:${id}`,
      updatedAt: Date.now()
    }
    services.shared.spaces.push(sp)
    services.sessionMgr.getSessionForPartition(sp.partition)
    bm.switchSpace(id)
  })
  ipcMain.on('browser:deleteSpace', (e, spaceId: string) => {
    if (services.shared.spaces.length <= 1) return
    const idx = services.shared.spaces.findIndex((sp) => sp.id === spaceId)
    if (idx === -1) return
    services.shared.spaces.splice(idx, 1)
    const fallback = services.shared.spaces[0]
    for (const w of services.windows.values()) {
      if (!w.isPrivate && w.activeSpaceId === spaceId && fallback) {
        w.switchSpace(fallback.id)
      }
    }
    const bm = resolveBm(e.sender.id)
    services.saveSharedState(bm)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
  })
  ipcMain.on('browser:setSpaceAccent', (e, spaceId: string, accent: string) => {
    const bm = resolveBm(e.sender.id)
    const sp = services.shared.spaces.find((s) => s.id === spaceId)
    if (!sp || !/^#[0-9a-f]{6}$/i.test(accent)) return
    sp.accent = accent
    sp.updatedAt = Date.now()
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:addRoutingRule', (e, pattern: string, spaceId: string) => {
    const bm = resolveBm(e.sender.id)
    const clean = pattern.trim()
    if (!clean || !services.shared.spaces.some((s) => s.id === spaceId)) return
    services.shared.routingRules.push({
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      pattern: clean,
      spaceId,
      updatedAt: Date.now()
    })
    bm?.persistAndEmit()
  })
  ipcMain.on('browser:removeRoutingRule', (e, ruleId: string) => {
    const bm = resolveBm(e.sender.id)
    const before = services.shared.routingRules.length
    services.shared.routingRules = services.shared.routingRules.filter((r) => r.id !== ruleId)
    if (services.shared.routingRules.length !== before) bm?.persistAndEmit()
  })
  ipcMain.on('browser:ignoreBloat', (e, tabId: string) => resolveBm(e.sender.id)?.ignoreBloatTab(tabId))
  ipcMain.on('browser:createFolder', (e, name: string) => {
    const bm = resolveBm(e.sender.id)
    const clean = name.trim()
    if (!bm || !clean) return
    services.shared.folders.push({
      id: `fld-${Date.now()}`,
      name: clean,
      spaceId: bm.activeSpaceId,
      expanded: true,
      icon: 'folder',
      color: '#60A5FA',
      items: [],
      updatedAt: Date.now()
    })
    bm.persistAndEmit()
  })
  ipcMain.on('browser:navigate', (e, input: string, tabId?: string) => resolveBm(e.sender.id)?.navigateActive(input, tabId))
  ipcMain.on('browser:switchSpace', (e, spaceId: string) => resolveBm(e.sender.id)?.switchSpace(spaceId))
  ipcMain.on('browser:openShortcutInSplit', (e, sourceId: string, url: string, title: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const normalized = bm.normalizeInputURL(url)
    let target = bm.tabs.find((t) => t.spaceId === bm.activeSpaceId && t.sourceId === sourceId)
    if (!target) {
      target = {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        spaceId: bm.activeSpaceId,
        sourceId,
        title: title || shortTitleFromURL(normalized),
        url: normalized,
        pinned: true,
        pinnedUrl: normalized,
        sleeping: true,
        loading: false,
        audible: false,
        muted: false,
        canGoBack: false,
        canGoForward: false,
        scrollY: 0,
        lastActive: Date.now()
      }
      bm.tabs.push(target)
    }
    if (!bm.activeTabId) bm.activateTab(target.id)
    else if (target.id !== bm.activeTabId) bm.toggleSplitTab(target.id)
  })
  ipcMain.on('browser:sleepTab', (e, tabId: string) => resolveBm(e.sender.id)?.sleepTab(tabId))
  ipcMain.on('browser:sleepAllIdle', (e) => resolveBm(e.sender.id)?.sleepIdleTabs(true))
  ipcMain.on('browser:bookmarkActive', (e) => resolveBm(e.sender.id)?.bookmarkActiveTab())
  ipcMain.on('browser:copyURL', (e) => {
    const bm = resolveBm(e.sender.id)
    if (bm?.copyActiveURL()) bm.sendToast('URL copied to clipboard')
  })
  ipcMain.on('browser:toggleFolder', (e, folderId: string) => {
    const bm = resolveBm(e.sender.id)
    const fld = services.shared.folders.find((f) => f.id === folderId)
    if (fld) {
      fld.expanded = !fld.expanded
      bm?.persistAndEmit()
    }
  })
}

function registerWebContentsIPC (services: SharedServices, resolveBm: ResolveBm): void {
  ipcMain.on('tab:print', (e) => resolveBm(e.sender.id)?.printActiveTab())
  ipcMain.on('tab:exportPDF', (e) => void resolveBm(e.sender.id)?.exportActivePDF())
  ipcMain.handle('tab:extractReader', (e) => resolveBm(e.sender.id)?.extractReaderFromActiveTab() ?? null)
  ipcMain.handle(
    'tab:captureArea',
    (e, rect: { x: number; y: number; width: number; height: number }) =>
      resolveBm(e.sender.id)?.captureArea(rect) ?? { ok: false }
  )
  ipcMain.handle('tab:saveScreenshotPng', (e) => resolveBm(e.sender.id)?.saveLastScreenshotPng() ?? null)
  ipcMain.on('boost:update', (e, payload: { host: string; rule: SiteBoostRule }) => {
    const bm = resolveBm(e.sender.id)
    const host = (payload?.host || '').trim().toLowerCase()
    if (!host) return
    const cleanCss = payload.rule?.css?.trim() || ''
    const darkFilter = Boolean(payload.rule?.darkFilter)
    if (!darkFilter && !cleanCss) {
      delete services.shared.siteBoosts[host]
    } else {
      services.shared.siteBoosts[host] = { darkFilter, css: payload.rule?.css || '' }
    }
    for (const w of services.windows.values()) {
      for (const view of w.views.values()) {
        if (!view.webContents.isDestroyed()) {
          const url = view.webContents.getURL()
          if (hostFromUrl(url) === host) {
            void applySiteBoostToWebContents(view.webContents, url, services.shared.siteBoosts)
          }
        }
      }
    }
    bm?.persistAndEmit()
  })

  ipcMain.on('tab:back', (e, tabId?: string) => {
    const bm = resolveBm(e.sender.id)
    const view = bm ? bm.views.get(tabId || bm.activeTabId || '') : undefined
    if (view && view.webContents.navigationHistory.canGoBack()) view.webContents.navigationHistory.goBack()
  })
  ipcMain.on('tab:forward', (e, tabId?: string) => {
    const bm = resolveBm(e.sender.id)
    const view = bm ? bm.views.get(tabId || bm.activeTabId || '') : undefined
    if (view && view.webContents.navigationHistory.canGoForward()) view.webContents.navigationHistory.goForward()
  })
  ipcMain.on('tab:reload', (e, tabId?: string) => {
    const bm = resolveBm(e.sender.id)
    const view = bm ? bm.views.get(tabId || bm.activeTabId || '') : undefined
    if (!view) return
    if (view.webContents.isLoading()) view.webContents.stop()
    else view.webContents.reload()
  })
  ipcMain.on('tab:toggleMute', (e, tabId?: string) => {
    const bm = resolveBm(e.sender.id)
    const targetId = tabId || bm?.activeTabId
    const tab = bm?.tabs.find((t) => t.id === targetId)
    if (!bm || !tab) return
    tab.muted = !tab.muted
    const view = bm.views.get(tab.id)
    if (view && !view.webContents.isDestroyed()) view.webContents.setAudioMuted(tab.muted)
    bm.persistAndEmit()
  })
  ipcMain.on('tab:toggleDevTools', (e) => {
    const bm = resolveBm(e.sender.id)
    const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (!view) return
    if (view.webContents.isDevToolsOpened()) view.webContents.closeDevTools()
    else view.webContents.openDevTools({ mode: 'detach' })
  })
  ipcMain.on('tab:find', (e, query: string, forward: boolean) => {
    const bm = resolveBm(e.sender.id)
    const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (!view) return
    if (!query) view.webContents.stopFindInPage('clearSelection')
    else view.webContents.findInPage(query, { forward })
  })
  ipcMain.on('tab:stopFind', (e) => {
    const bm = resolveBm(e.sender.id)
    const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (view) view.webContents.stopFindInPage('clearSelection')
  })
  ipcMain.on('tab:resetZoom', (e) => resolveBm(e.sender.id)?.adjustZoom(0, true))
  ipcMain.on('tab:pasteText', (e, text: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm || !text) return
    clipboard.writeText(text)
    const view = bm.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.focus()
      void view.webContents.insertText(text)
    }
  })
  ipcMain.on(
    'notes:save',
    (
      e,
      payload: {
        id?: string | null
        kind?: 'note' | 'account'
        title: string
        content: string
        username?: string
        password?: string
        tag?: string
      }
    ) => {
      const bm = resolveBm(e.sender.id)
      const kind: 'note' | 'account' = payload?.kind === 'account' ? 'account' : 'note'
      const title = (payload?.title || '').trim()
      const content = payload?.content || ''
      const username = payload?.username?.trim() || undefined
      const password = payload?.password || undefined
      const tag = payload?.tag?.trim() || undefined
      if (!content.trim() && !username && !password) return
      const fallbackTitle = title || username || content.slice(0, 32) || 'Untitled'
      const now = Date.now()
      const list = services.shared.notesClipboard
      if (payload?.id) {
        const existing = list.find((n) => n.id === payload.id)
        if (existing) {
          existing.kind = kind
          existing.title = fallbackTitle
          existing.content = content
          existing.username = username
          existing.password = password
          existing.tag = tag
          existing.updatedAt = now
        }
      } else {
        list.unshift({
          id: `note-${now}-${Math.random().toString(36).slice(2, 6)}`,
          kind,
          title: fallbackTitle,
          content,
          username,
          password,
          tag,
          updatedAt: now
        })
      }
      if (bm) services.saveSharedState(bm)
      bm?.emitStatePublic()
      services.broadcastShared(bm?.windowId)
    }
  )
  ipcMain.on('notes:delete', (e, id: string) => {
    const bm = resolveBm(e.sender.id)
    const idx = services.shared.notesClipboard.findIndex((n) => n.id === id)
    if (idx === -1) return
    services.shared.notesClipboard.splice(idx, 1)
    if (bm) services.saveSharedState(bm)
    bm?.emitStatePublic()
    services.broadcastShared(bm?.windowId)
  })
  ipcMain.on('tab:hardReload', (e) => {
    const bm = resolveBm(e.sender.id)
    const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (view && !view.webContents.isDestroyed()) view.webContents.reloadIgnoringCache()
  })
  ipcMain.on('tab:viewSource', (e) => {
    const bm = resolveBm(e.sender.id)
    const view = bm?.activeTabId ? bm.views.get(bm.activeTabId) : undefined
    if (bm && view && !view.webContents.isDestroyed()) {
      const u = view.webContents.getURL()
      if (u && !u.startsWith('view-source:')) bm.openTab(`view-source:${u}`, true)
    }
  })
  ipcMain.handle('tab:clearOriginData', async (e) => {
    const bm = resolveBm(e.sender.id)
    const tab = bm?.tabs.find((t) => t.id === bm.activeTabId)
    if (!bm || !tab?.url) return false
    try {
      const origin = new URL(tab.url).origin
      const space = services.shared.spaces.find((s) => s.id === bm.activeSpaceId) || services.shared.spaces[0]
      if (!space) return false
      const sess = services.sessionMgr.getSessionForPartition(space.partition)
      await sess.clearStorageData({
        origin,
        storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage']
      })
      const view = bm.views.get(tab.id)
      if (view && !view.webContents.isDestroyed()) view.webContents.reloadIgnoringCache()
      return true
    } catch {
      return false
    }
  })
  ipcMain.on('tab:peek', (e, url: string) => resolveBm(e.sender.id)?.openPeek(url))
  ipcMain.on('tab:littleEnteng', (e, url: string) => {
    const bm = resolveBm(e.sender.id)
    void openLittleEntengWindow(url, services, bm?.activeSpaceId)
  })
  ipcMain.on('peek:close', (e) => resolveBm(e.sender.id)?.closePeek())
  ipcMain.on('peek:expand', (e) => resolveBm(e.sender.id)?.expandPeekToTab())
  // CR-001: tab:scrollY fires continuously while scrolling — coalesce the
  // (resolveBm + views scan + tabs.find) lookup to ~5Hz per sender, keeping the latest value.
  const scrollPending = new Map<number, { y: number; timer: ReturnType<typeof setTimeout> }>()
  ipcMain.on('tab:scrollY', (e, y: number) => {
    const pending = scrollPending.get(e.sender.id)
    if (pending) {
      pending.y = y
      return
    }
    const entry: { y: number; timer: ReturnType<typeof setTimeout> } = { y, timer: null as unknown as ReturnType<typeof setTimeout> }
    entry.timer = setTimeout(() => {
      scrollPending.delete(e.sender.id)
      const bm = resolveBm(e.sender.id)
      if (!bm) return
      for (const [id, view] of bm.views.entries()) {
        if (view.webContents.id === e.sender.id) {
          const tab = bm.tabs.find((t) => t.id === id)
          if (tab) tab.scrollY = entry.y
          break
        }
      }
    }, 200)
    scrollPending.set(e.sender.id, entry)
  })
  ipcMain.on('tab:mediaCapture', (e, capturing: boolean) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    for (const [id, view] of bm.views.entries()) {
      if (view.webContents.id === e.sender.id) {
        const tab = bm.tabs.find((t) => t.id === id)
        if (tab) {
          tab.capturingMedia = capturing
          tab.protectedReason = bm.getProtectedReason(tab)
          bm.emitStatePublic()
        }
        break
      }
    }
  })

  ipcMain.on(
    'webauthn:state',
    (
      e,
      payload: {
        phase: 'start' | 'end'
        reqId: string
        kind?: 'get' | 'create'
        rpId?: string
        origin?: string
      }
    ) => {
      const bm = resolveBm(e.sender.id)
      if (!bm || !payload?.reqId) return
      let tabId = ''
      for (const [id, view] of bm.views.entries()) {
        if (view.webContents.id === e.sender.id) {
          tabId = id
          break
        }
      }
      if (!tabId) return
      if (payload.phase === 'start') {
        bm.webauthnPrompt = {
          reqId: payload.reqId,
          tabId,
          kind: payload.kind === 'create' ? 'create' : 'get',
          rpId: payload.rpId || 'this site',
          origin: payload.origin || ''
        }
        bm.emitStatePublic()
      } else if (payload.phase === 'end' && bm.webauthnPrompt?.reqId === payload.reqId) {
        bm.webauthnPrompt = null
        bm.emitStatePublic()
      }
    }
  )

  ipcMain.on('webauthn:cancel', (e, reqId: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const prompt = bm.webauthnPrompt
    if (prompt && (!reqId || prompt.reqId === reqId)) {
      const view = bm.views.get(prompt.tabId)
      if (view && !view.webContents.isDestroyed()) {
        view.webContents.send('webauthn:abort', prompt.reqId)
      }
      bm.webauthnPrompt = null
      bm.emitStatePublic()
    }
  })

  ipcMain.on('webauthn:openExternal', (e, reqId: string) => {
    const bm = resolveBm(e.sender.id)
    if (!bm) return
    const prompt = bm.webauthnPrompt
    const targetTabId = prompt?.tabId || bm.activeTabId
    const tab = targetTabId ? bm.tabs.find((t) => t.id === targetTabId) : undefined
    if (prompt && (!reqId || prompt.reqId === reqId)) {
      const view = bm.views.get(prompt.tabId)
      if (view && !view.webContents.isDestroyed()) {
        view.webContents.send('webauthn:abort', prompt.reqId)
      }
      bm.webauthnPrompt = null
      bm.emitStatePublic()
    }
    if (tab?.url && /^https?:\/\//i.test(tab.url)) {
      void shell.openExternal(tab.url)
    }
  })
}

export function registerGlobalIPC (services: SharedServices): void {
  const resolveBm: ResolveBm = (senderId: number) => {
    for (const bm of services.windows.values()) {
      if (bm.ownsWebContents(senderId)) return bm
    }
    if (services.focusedWindowId) {
      const focused = services.windows.get(services.focusedWindowId)
      if (focused) return focused
    }
    return services.windows.values().next().value
  }

  registerSearchAndWindowIPC(services, resolveBm)
  registerPrivacyAndDownloadIPC(services, resolveBm)
  registerVaultAndImportIPC(services, resolveBm)
  registerBookmarkSpaceAndTabIPC(services, resolveBm)
  registerWebContentsIPC(services, resolveBm)
}
