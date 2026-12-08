import { desktopCapturer, session, Session } from 'electron'
import { DownloadStatus } from '../shared/types'
import { AdblockManager } from './adblocker'

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'microphone',
  'camera',
  'audioCapture',
  'speaker-selection',
  'geolocation',
  'mediaKeySystem',
  'display-capture',
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'pointerLock',
  'idle-detection'
])

export class SessionManager {
  private configured = new Set<string>()
  private adblocker: AdblockManager
  private onDownloadUpdate: (dl: DownloadStatus) => void

  constructor (adblocker: AdblockManager, onDownloadUpdate: (dl: DownloadStatus) => void) {
    this.adblocker = adblocker
    this.onDownloadUpdate = onDownloadUpdate
  }

  getSessionForPartition (partition: string): Session {
    const sess = session.fromPartition(partition)
    if (this.configured.has(partition)) {
      return sess
    }
    this.configured.add(partition)

    // CR-01: Sanitize User-Agent so Google Login, Teams, and SSO never see Electron/Enteng tokens
    const rawUA = sess.getUserAgent()
    const cleanUA = rawUA
      .replace(/\s*Electron\/[^\s]+/gi, '')
      .replace(/\s*Enteng(?:\s*Browser)?\/[^\s]+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    sess.setUserAgent(cleanUA)

    // Ad & tracker blocking per Space session
    this.adblocker.attachSession(sess)

    // Work-ready permissions (Google Meet, Microsoft Teams, Workspace)
    sess.setPermissionCheckHandler((_webContents, permission) => {
      return ALLOWED_PERMISSIONS.has(permission)
    })

    sess.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission))
    })

    // Screen sharing with macOS system picker when available, falling back to primary screen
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

    // Download manager hook (CR-10: includes savePath for Show in Finder / Open)
    sess.on('will-download', (_event, item) => {
      const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const emit = (state: DownloadStatus['state']) => {
        this.onDownloadUpdate({
          id,
          filename: item.getFilename(),
          savePath: item.getSavePath(),
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          state
        })
      }

      emit('progressing')
      item.on('updated', (_e, state) => {
        emit(state === 'interrupted' ? 'interrupted' : 'progressing')
      })
      item.once('done', (_e, state) => {
        if (state === 'completed') emit('completed')
        else if (state === 'cancelled') emit('cancelled')
        else emit('interrupted')
      })
    })

    return sess
  }
}
