import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import { ShortcutItem } from '../shared/types'

export class FaviconCache {
  private cacheDir: string
  private inFlight = new Set<string>()

  constructor () {
    this.cacheDir = path.join(app.getPath('userData'), 'favicons')
    fs.mkdirSync(this.cacheDir, { recursive: true })
  }

  getCachedDataUrl (rawUrl: string): string | undefined {
    const host = hostFromUrl(rawUrl)
    if (!host) return undefined
    const file = path.join(this.cacheDir, `${sanitizeHost(host)}.png`)
    if (fs.existsSync(file)) {
      try {
        const buf = fs.readFileSync(file)
        if (buf.length > 0) {
          return `data:image/png;base64,${buf.toString('base64')}`
        }
      } catch {
        // ignore
      }
    }
    return undefined
  }

  async prefetchShortcuts (items: ShortcutItem[], onUpdated: () => void): Promise<void> {
    let changed = false
    for (const item of items) {
      if (item.favicon && item.favicon.startsWith('data:')) continue
      const cached = this.getCachedDataUrl(item.url)
      if (cached) {
        item.favicon = cached
        changed = true
        continue
      }
      const host = hostFromUrl(item.url)
      if (!host || this.inFlight.has(host)) continue
      this.inFlight.add(host)

      try {
        const res = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`)
        if (res.ok) {
          const arr = new Uint8Array(await res.arrayBuffer())
          if (arr.byteLength > 100) {
            const file = path.join(this.cacheDir, `${sanitizeHost(host)}.png`)
            fs.writeFileSync(file, arr)
            item.favicon = `data:image/png;base64,${Buffer.from(arr).toString('base64')}`
            changed = true
          }
        }
      } catch {
        // ignore network errors
      } finally {
        this.inFlight.delete(host)
      }
    }
    if (changed) onUpdated()
  }
}

function hostFromUrl (rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return null
  }
}

function sanitizeHost (host: string): string {
  return host.replace(/[^a-z0-9.-]/g, '_')
}
