import { app, desktopCapturer, dialog, session, Session } from 'electron'
import { URL } from 'url'
import { DownloadStatus, PermissionDecision } from '../shared/types'
import { AdblockManager } from './adblocker'

const PASSIVE_PERMISSIONS = new Set([
  'mediaKeySystem',
  'speaker-selection',
  'fullscreen',
  'pointerLock',
  'idle-detection',
  'automatic-picture-in-picture',
  'picture-in-picture'
])

const PROMPTED_PERMISSIONS = new Set([
  'media',
  'microphone',
  'camera',
  'audioCapture',
  'geolocation',
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'display-capture'
])

export function normalizePermissionKey (permission: string, details?: { mediaTypes?: Array<'video' | 'audio'> }): string {
  if (permission === 'media') {
    const types = details?.mediaTypes || []
    if (types.includes('video') && types.includes('audio')) return 'camera+mic'
    if (types.includes('video')) return 'camera'
    if (types.includes('audio')) return 'microphone'
    return 'media'
  }
  if (permission === 'audioCapture' || permission === 'microphone') return 'microphone'
  if (permission === 'camera') return 'camera'
  if (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') return 'clipboard'
  return permission
}

export function permissionHumanLabel (permKey: string): string {
  const labels: Record<string, string> = {
    'camera+mic': 'Camera & Microphone',
    camera: 'Camera',
    microphone: 'Microphone',
    media: 'Camera & Microphone',
    geolocation: 'Location',
    notifications: 'Notifications',
    clipboard: 'Clipboard',
    'display-capture': 'Screen Sharing'
  }
  return labels[permKey] || permKey
}

export interface SessionCallbacks {
  onDownloadLifecycle: (dl: DownloadStatus) => void
  onDownloadProgress: (dl: DownloadStatus) => void
  getSavedPermission: (origin: string, permKey: string) => PermissionDecision | undefined
  onPermissionRequest: (
    origin: string,
    permKey: string,
    webContentsId: number,
    callback: (allow: boolean) => void
  ) => void
}

export class SessionManager {
  private configured = new Set<string>()
  private adblocker: AdblockManager
  private callbacks: SessionCallbacks
  private activeDownloadItems = new Map<string, Electron.DownloadItem>()

  constructor (adblocker: AdblockManager, callbacks: SessionCallbacks) {
    this.adblocker = adblocker
    this.callbacks = callbacks
  }

  pauseDownload (id: string): boolean {
    const item = this.activeDownloadItems.get(id)
    if (!item || item.isPaused()) return false
    item.pause()
    return true
  }

  resumeDownload (id: string): boolean {
    const item = this.activeDownloadItems.get(id)
    if (!item || !item.isPaused() || !item.canResume()) return false
    item.resume()
    return true
  }

  cancelDownload (id: string): boolean {
    const item = this.activeDownloadItems.get(id)
    if (!item) return false
    item.cancel()
    return true
  }

  async flushAllPersistentSessions (): Promise<void> {
    const tasks: Promise<void>[] = []
    for (const partition of this.configured) {
      if (!partition.startsWith('persist:')) continue
      const sess = session.fromPartition(partition)
      tasks.push(sess.cookies.flushStore().catch(() => undefined))
      tasks.push(
        Promise.resolve().then(() => {
          sess.flushStorageData()
        })
      )
    }
    await Promise.all(tasks)
  }

  async clearSessionData (partition: string, opts: { cache: boolean; cookies: boolean }): Promise<void> {
    const sess = this.getSessionForPartition(partition)
    if (opts.cache) {
      await sess.clearCache()
    }
    if (opts.cookies) {
      await sess.clearStorageData({
        storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage']
      })
    }
  }

  getSessionForPartition (partition: string): Session {
    const sess = session.fromPartition(partition)
    if (this.configured.has(partition)) {
      return sess
    }
    this.configured.add(partition)

    // Persist session-only cookies (e.g. logins without "Remember me") across
    // browser restarts for non-private Spaces, matching Chrome's "Continue where you left off".
    if (partition.startsWith('persist:')) {
      const promoting = new Set<string>()
      let flushTimer: NodeJS.Timeout | null = null
      const scheduleCookieFlush = () => {
        if (flushTimer) clearTimeout(flushTimer)
        flushTimer = setTimeout(() => {
          flushTimer = null
          void sess.cookies.flushStore().catch(() => undefined)
        }, 400)
      }
      sess.cookies.on('changed', (_e, cookie, _cause, removed) => {
        scheduleCookieFlush()
        if (removed || !cookie.session || !cookie.domain) return
        const key = `${cookie.domain}|${cookie.path}|${cookie.name}|${cookie.value}`
        if (promoting.has(key)) return
        promoting.add(key)
        const host = cookie.domain.replace(/^\./, '')
        const url = `${cookie.secure ? 'https' : 'http'}://${host}${cookie.path || '/'}`
        const isHostPrefix = cookie.name.startsWith('__Host-')
        void sess.cookies
          .set({
            url,
            name: cookie.name,
            value: cookie.value,
            ...(cookie.domain.startsWith('.') && !isHostPrefix ? { domain: cookie.domain } : {}),
            path: cookie.path || '/',
            secure: cookie.secure,
            httpOnly: cookie.httpOnly,
            sameSite: cookie.sameSite,
            expirationDate: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14
          })
          .catch(() => undefined)
          .finally(() => {
            setTimeout(() => promoting.delete(key), 500)
          })
      })
    }

    // CR-2026.12-PLATFORM-01 WS-03: enable spellcheck for tab sessions. Only the
    // OS locale dictionary is loaded so memory stays bounded; app chrome inputs
    // keep spellcheck="false" and are unaffected.
    try {
      sess.setSpellCheckerEnabled(true)
      const locale = app.getLocale() || 'en-US'
      sess.setSpellCheckerLanguages([locale])
    } catch (err) {
      console.warn('[session] spellcheck setup failed:', err)
    }

    // CR-01: Sanitize User-Agent & Sec-CH-UA Client Hints
    const chromeVer = process.versions.chrome || '136.0.0.0'
    const majorVer = chromeVer.split('.')[0] || '136'
    const cleanUA =
      app.userAgentFallback ||
      `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`
    const firefoxAuthUA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0'

    sess.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = { ...details.requestHeaders }
      let isGoogleAuth = false
      try {
        const host = new URL(details.url).hostname.toLowerCase()
        isGoogleAuth = host === 'accounts.google.com' || host === 'accounts.youtube.com'
      } catch {
        // ignore invalid URLs
      }

      for (const k of Object.keys(headers)) {
        const lower = k.toLowerCase()
        if (lower === 'user-agent' || lower.startsWith('sec-ch-ua')) {
          delete headers[k]
        }
      }

      if (isGoogleAuth) {
        headers['User-Agent'] = firefoxAuthUA
      } else {
        headers['User-Agent'] = cleanUA
        headers['Sec-CH-UA'] = `"Chromium";v="${majorVer}", "Google Chrome";v="${majorVer}", "Not_A Brand";v="24"`
        headers['Sec-CH-UA-Mobile'] = '?0'
        headers['Sec-CH-UA-Platform'] = '"macOS"'
        headers['Sec-CH-UA-Full-Version-List'] = `"Chromium";v="${chromeVer}", "Google Chrome";v="${chromeVer}", "Not_A Brand";v="24.0.0.0"`
      }
      callback({ requestHeaders: headers })
    })

    // Ad & tracker blocking per Space session
    this.adblocker.attachSession(sess)

    // Prompted site permissions (no silent auto-allow for sensitive capabilities)
    sess.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
      if (PASSIVE_PERMISSIONS.has(permission)) return true
      if (!PROMPTED_PERMISSIONS.has(permission)) return false
      const origin = originFromRaw(requestingOrigin)
      if (!origin) return false
      const key = normalizePermissionKey(permission, details as { mediaTypes?: Array<'video' | 'audio'> })
      return this.callbacks.getSavedPermission(origin, key) === 'allow'
    })

    sess.setPermissionRequestHandler((webContents, permission, callback, details) => {
      if (PASSIVE_PERMISSIONS.has(permission)) {
        callback(true)
        return
      }
      if (!PROMPTED_PERMISSIONS.has(permission)) {
        callback(false)
        return
      }
      const rawUrl = (details as { requestingUrl?: string })?.requestingUrl || webContents.getURL()
      const origin = originFromRaw(rawUrl)
      if (!origin) {
        callback(false)
        return
      }
      const key = normalizePermissionKey(permission, details as { mediaTypes?: Array<'video' | 'audio'> })
      const saved = this.callbacks.getSavedPermission(origin, key)
      if (saved === 'allow') {
        callback(true)
        return
      }
      if (saved === 'block') {
        callback(false)
        return
      }
      this.callbacks.onPermissionRequest(origin, key, webContents.id, callback)
    })

    // Screen sharing with macOS system picker when available
    sess.setDisplayMediaRequestHandler(async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] })
        if (sources.length > 0) {
          callback({ video: sources[0], audio: 'loopback' })
          return
        }
      } catch (err) {
        console.warn('[session] display media error:', err)
      }
      callback({})
    }, { useSystemPicker: true })

    sess.on('select-webauthn-account', (_event, details, callback) => {
      const accounts = details.accounts || []
      if (accounts.length <= 1) {
        callback(accounts[0]?.credentialId ?? null)
        return
      }
      const labels = accounts.map((a) => a.displayName || a.name || a.credentialId)
      void dialog
        .showMessageBox({
          type: 'question',
          title: 'Choose Passkey',
          message: `Select an account for ${details.relyingPartyId}`,
          buttons: [...labels, 'Cancel'],
          cancelId: labels.length
        })
        .then(({ response }) => {
          callback(response < accounts.length ? accounts[response].credentialId : null)
        })
        .catch(() => callback(null))
    })

    // Download manager hook (250ms throttled progress updates, no full-state churn)
    sess.on('will-download', (_event, item) => {
      const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const startedAt = Date.now()
      this.activeDownloadItems.set(id, item)

      const buildPayload = (state: DownloadStatus['state']): DownloadStatus => ({
        id,
        filename: item.getFilename(),
        url: item.getURL(),
        savePath: item.getSavePath(),
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        startedAt,
        paused: item.isPaused(),
        state
      })

      this.callbacks.onDownloadLifecycle(buildPayload('progressing'))

      let lastProgressEmit = 0
      let lastPaused = item.isPaused()
      item.on('updated', (_e, state) => {
        const paused = item.isPaused()
        const payload = buildPayload(state === 'interrupted' ? 'interrupted' : 'progressing')
        if (paused !== lastPaused) {
          lastPaused = paused
          this.callbacks.onDownloadLifecycle(payload)
          return
        }
        const now = Date.now()
        if (now - lastProgressEmit >= 250) {
          lastProgressEmit = now
          this.callbacks.onDownloadProgress(payload)
        }
      })

      item.once('done', (_e, state) => {
        this.activeDownloadItems.delete(id)
        const finalState: DownloadStatus['state'] =
          state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted'
        this.callbacks.onDownloadLifecycle(buildPayload(finalState))
      })
    })

    return sess
  }
}

function originFromRaw (rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.origin.toLowerCase()
  } catch {
    return null
  }
}
