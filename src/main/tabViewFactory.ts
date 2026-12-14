import { dialog, WebContents, WebContentsView } from 'electron'
import * as path from 'path'
import { TabState } from '../shared/types'
import { BrowserWindowController, VIEW_CORNER_RADIUS } from './browserTypes'
import { applySiteBoostToWebContents, clearTrackedBoostKey } from './boostsHelper'
import { handleExternalProtocol, isLikelyAuthPopup } from './contentTools'
import { attachPageContextMenu } from './contextMenus'
import { attachTabShortcutInterceptor } from './shortcutHandler'

export function createTabWebContentsView (
  bm: BrowserWindowController,
  tab: TabState,
  partition: string,
  applySavedZoom: (wc: WebContents, rawUrl: string) => void
): WebContentsView {
  const sess = bm.services.sessionMgr.getSessionForPartition(partition)
  const view = new WebContentsView({
    webPreferences: {
      session: sess,
      preload: path.join(__dirname, '../preload/tabPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Run the preload in subframes too so autofill works inside login iframes.
      nodeIntegrationInSubFrames: true,
      sandbox: true
    }
  })

  bm.views.set(tab.id, view)
  view.setBorderRadius(VIEW_CORNER_RADIUS)
  bm.win.contentView.addChildView(view)

  const wc = view.webContents
  wc.setBackgroundThrottling(true)
  wc.setAudioMuted(tab.muted)
  attachTabShortcutInterceptor(bm, wc)
  attachPageContextMenu(bm, wc)

  wc.on('will-navigate', (event, url) => {
    if (!/^(https?|file|about|blob|data|view-source):/i.test(url)) {
      event.preventDefault()
      void handleExternalProtocol(url)
    }
  })

  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (!/^(https?|file|about|blob|data|view-source):/i.test(url)) {
      void handleExternalProtocol(url)
      return { action: 'deny' }
    }
    if (disposition === 'new-window' || isLikelyAuthPopup(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          webPreferences: {
            session: sess,
            preload: path.join(__dirname, '../preload/tabPreload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            nodeIntegrationInSubFrames: true,
            sandbox: true
          }
        }
      }
    }
    bm.openTab(url, true)
    return { action: 'deny' }
  })

  wc.on('did-start-loading', () => {
    tab.loading = true
    // CR-2026.12-PLATFORM-01 WS-02: a fresh load clears any prior crash/hang state.
    tab.crashed = false
    tab.unresponsive = false
    bm.emitStatePublic()
  })
  wc.on('did-stop-loading', () => {
    tab.loading = false
    tab.canGoBack = wc.navigationHistory.canGoBack()
    tab.canGoForward = wc.navigationHistory.canGoForward()
    applySavedZoom(wc, tab.url)
    if (!bm.isPrivate) bm.services.history.recordVisit(tab.url, tab.title)
    bm.persistAndEmit()
  })
  wc.on('did-navigate', (_e, url) => {
    tab.url = url
    tab.canGoBack = wc.navigationHistory.canGoBack()
    tab.canGoForward = wc.navigationHistory.canGoForward()
    tab.protectedReason = bm.getProtectedReason(tab)
    applySavedZoom(wc, url)
    void applySiteBoostToWebContents(wc, url, bm.services.shared.siteBoosts)
    if (!bm.isPrivate) bm.services.history.recordVisit(url, tab.title)
    bm.persistAndEmit()
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return
    tab.url = url
    tab.canGoBack = wc.navigationHistory.canGoBack()
    tab.canGoForward = wc.navigationHistory.canGoForward()
    bm.persistAndEmit()
  })
  wc.on('page-title-updated', (_e, title) => {
    if (title) {
      tab.title = title
      if (!bm.isPrivate) bm.services.history.recordVisit(tab.url, title)
      bm.persistAndEmit()
    }
  })
  wc.on('page-favicon-updated', (_e, favicons) => {
    if (favicons.length > 0) {
      tab.favicon = favicons[0]
      void bm.services.faviconCache.cacheFromUrl(tab.url, favicons[0]).then((dataUrl) => {
        if (dataUrl) {
          tab.favicon = dataUrl
          if (tab.sourceId) {
            const fav = bm.services.shared.favorites.find((f) => f.id === tab.sourceId)
            if (fav) fav.favicon = dataUrl
          }
          bm.persistAndEmit()
        }
      })
      if (tab.sourceId) {
        const fav = bm.services.shared.favorites.find((f) => f.id === tab.sourceId)
        if (fav) fav.favicon = favicons[0]
        for (const fld of bm.services.shared.folders) {
          const item = fld.items.find((i) => i.id === tab.sourceId)
          if (item) item.favicon = favicons[0]
        }
      }
      bm.emitStatePublic()
    }
  })
  wc.on('audio-state-changed', (e) => {
    tab.audible = e.audible
    tab.protectedReason = bm.getProtectedReason(tab)
    bm.emitStatePublic()
  })
  wc.on('did-finish-load', () => {
    applySavedZoom(wc, tab.url)
    void applySiteBoostToWebContents(wc, tab.url, bm.services.shared.siteBoosts)
    if (tab.scrollY > 0) void wc.executeJavaScript(`window.scrollTo(0, ${Math.round(tab.scrollY)});`).catch(() => {})
  })
  wc.on('destroyed', () => clearTrackedBoostKey(wc.id))

  // CR-2026.12-PLATFORM-01 WS-02: surface renderer deaths instead of leaving a
  // silent blank view. A deliberate sleep also tears the process down, so skip
  // those and clean exits to avoid false positives.
  wc.on('render-process-gone', (_e, details) => {
    if (tab.sleeping || details.reason === 'clean-exit') return
    tab.crashed = true
    tab.unresponsive = false
    tab.loading = false
    bm.persistAndEmit()
  })

  wc.on('unresponsive', () => {
    if (tab.sleeping || tab.crashed) return
    tab.unresponsive = true
    bm.emitStatePublic()
  })

  wc.on('responsive', () => {
    if (!tab.unresponsive) return
    tab.unresponsive = false
    bm.emitStatePublic()
  })

  wc.on('found-in-page', (_e, result) => {
    if (bm.activeTabId === tab.id && !bm.uiView.webContents.isDestroyed()) {
      bm.uiView.webContents.send('browser:find-result', {
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches
      })
    }
  })

  wc.on('update-target-url', (_e, targetUrl) => {
    if (bm.activeTabId === tab.id && !bm.uiView.webContents.isDestroyed()) {
      bm.uiView.webContents.send('browser:target-url', targetUrl || '')
    }
  })

  wc.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      buttons: ['Leave', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      title: 'Leave site?',
      message: 'Changes you made may not be saved.'
    })
    if (choice === 0) event.preventDefault()
  })

  const trustedCertHosts = new Set<string>()
  wc.on('certificate-error', (event, url, error, certificate, callback, isMainFrame) => {
    if (!isMainFrame) return
    event.preventDefault()
    let host = ''
    try {
      host = new URL(url).host
    } catch {
      host = ''
    }
    if (host && trustedCertHosts.has(host)) {
      callback(true)
      return
    }
    void dialog
      .showMessageBox({
        type: 'warning',
        buttons: ['Back to Safety', 'Proceed Anyway (Unsafe)'],
        defaultId: 0,
        cancelId: 0,
        title: 'Your connection is not private',
        message: `Certificate error for ${url}`,
        detail: `${error}${certificate?.issuerName ? ` (${certificate.issuerName})` : ''}`
      })
      .then(({ response }) => {
        const allow = response === 1
        if (allow && host) trustedCertHosts.add(host)
        callback(allow)
      })
      .catch(() => callback(false))
  })

  tab.sleeping = false
  tab.loading = true
  void wc.loadURL(tab.url)
  return view
}
