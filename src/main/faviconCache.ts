import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import { ShortcutItem } from '../shared/types'

export class FaviconCache {
  private cacheDir: string
  private memCache = new Map<string, string>()
  private inFlight = new Set<string>()
  private static readonly MEM_CACHE_MAX = 256

  constructor () {
    this.cacheDir = path.join(app.getPath('userData'), 'favicons')
    fs.mkdirSync(this.cacheDir, { recursive: true })
  }

  /** CR-001: bounded memoization — memCache previously grew unbounded for process lifetime. */
  private memoize (host: string, dataUrl: string): void {
    this.memCache.set(host, dataUrl)
    while (this.memCache.size > FaviconCache.MEM_CACHE_MAX) {
      const oldest = this.memCache.keys().next().value
      if (oldest === undefined) break
      this.memCache.delete(oldest)
    }
  }

  getCachedDataUrl (rawUrl: string): string | undefined {
    const host = hostFromUrl(rawUrl)
    if (!host) return undefined
    const memoized = this.memCache.get(host)
    if (memoized) return memoized

    const file = path.join(this.cacheDir, `${sanitizeHost(host)}.png`)
    if (fs.existsSync(file)) {
      try {
        const buf = fs.readFileSync(file)
        if (buf.length > 0) {
          const dataUrl = `data:image/png;base64,${buf.toString('base64')}`
          this.memoize(host, dataUrl)
          return dataUrl
        }
      } catch {
        // ignore
      }
    }
    return undefined
  }

  async prefetchShortcuts (items: ShortcutItem[], onUpdated: () => void): Promise<void> {
    let changed = false
    const toFetch: Array<{ item: ShortcutItem; host: string }> = []

    for (const item of items) {
      if (item.favicon && item.favicon.startsWith('data:')) {
        const host = hostFromUrl(item.url)
        if (host && !this.memCache.has(host)) {
          this.memoize(host, item.favicon)
        }
        continue
      }
      const cached = this.getCachedDataUrl(item.url)
      if (cached) {
        item.favicon = cached
        changed = true
        continue
      }
      const host = hostFromUrl(item.url)
      if (!host || this.inFlight.has(host)) continue
      this.inFlight.add(host)
      toFetch.push({ item, host })
    }

    const CONCURRENCY = 4
    let cursor = 0
    const worker = async () => {
      while (cursor < toFetch.length) {
        const current = toFetch[cursor++]
        if (!current) break
        const { item, host } = current
        try {
          const res = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`)
          if (res.ok) {
            const arr = new Uint8Array(await res.arrayBuffer())
            if (arr.byteLength > 100) {
              const file = path.join(this.cacheDir, `${sanitizeHost(host)}.png`)
              await fs.promises.writeFile(file, arr)
              const dataUrl = `data:image/png;base64,${Buffer.from(arr).toString('base64')}`
              this.memoize(host, dataUrl)
              item.favicon = dataUrl
              changed = true
            }
          }
        } catch {
          // ignore network errors
        } finally {
          this.inFlight.delete(host)
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toFetch.length) }, () => worker()))
    if (changed) onUpdated()
  }

  async cacheFromUrl (pageUrl: string, iconUrl: string): Promise<string | undefined> {
    const host = hostFromUrl(pageUrl)
    if (!host) return undefined
    if (!iconUrl || iconUrl.startsWith('data:') || this.inFlight.has(host)) return undefined

    this.inFlight.add(host)
    try {
      const res = await fetch(iconUrl)
      if (!res.ok) return undefined
      const arr = new Uint8Array(await res.arrayBuffer())
      if (arr.byteLength <= 0) return undefined
      const file = path.join(this.cacheDir, `${sanitizeHost(host)}.png`)
      await fs.promises.writeFile(file, arr)
      const mime = res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
      const dataUrl = `data:${mime};base64,${Buffer.from(arr).toString('base64')}`
      this.memoize(host, dataUrl)
      return dataUrl
    } catch {
      return undefined
    } finally {
      this.inFlight.delete(host)
    }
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
