import { app, Session } from 'electron'
import * as fs from 'fs/promises'
import * as path from 'path'
import { ElectronBlocker } from '@ghostery/adblocker-electron'

export class AdblockManager {
  private blocker: ElectronBlocker | null = null
  private attachedSessions = new Set<Session>()
  private enabled = true

  async init (enabled: boolean): Promise<void> {
    this.enabled = enabled
    if (!enabled) return

    try {
      const cachePath = path.join(app.getPath('userData'), 'adblocker.bin')
      this.blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
        path: cachePath,
        read: fs.readFile,
        write: fs.writeFile
      })
      // Disable continuous per-frame MutationObserver cosmetic scanning to keep SPA CPU usage low
      if (this.blocker?.config) {
        ;(this.blocker.config as { enableMutationObserver?: boolean }).enableMutationObserver = false
      }
      for (const sess of this.attachedSessions) {
        this.enableOnSession(sess)
      }
    } catch (err) {
      console.warn('[adblocker] init failed (continuing without adblock):', err)
    }
  }

  attachSession (sess: Session): void {
    if (this.attachedSessions.has(sess)) return
    this.attachedSessions.add(sess)
    if (this.enabled && this.blocker) {
      this.enableOnSession(sess)
    }
  }

  setEnabled (enabled: boolean): void {
    this.enabled = enabled
    if (!this.blocker) {
      if (enabled) {
        void this.init(true)
      }
      return
    }
    for (const sess of this.attachedSessions) {
      if (enabled) {
        this.enableOnSession(sess)
      } else {
        try {
          this.blocker.disableBlockingInSession(sess)
        } catch {
          // ignore if already disabled
        }
      }
    }
  }

  private enableOnSession (sess: Session): void {
    if (!this.blocker) return
    try {
      this.blocker.enableBlockingInSession(sess)
    } catch {
      // ignore if already enabled on this session
    }
  }
}
