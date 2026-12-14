import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { HistoryEntry } from '../shared/types'

const MAX_HISTORY_ITEMS = 5000

export class HistoryStore {
  private filePath: string
  private entries = new Map<string, HistoryEntry>()
  private saveTimer: NodeJS.Timeout | null = null

  constructor () {
    this.filePath = path.join(app.getPath('userData'), 'enteng-history.json')
    this.load()
  }

  private load (): void {
    try {
      if (!fs.existsSync(this.filePath)) return
      const raw = fs.readFileSync(this.filePath, 'utf-8')
      const list = JSON.parse(raw) as HistoryEntry[]
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.url) {
            this.entries.set(item.url, item)
          }
        }
      }
    } catch (err) {
      console.warn('[history] failed to load:', err)
    }
  }

  recordVisit (url: string, title?: string): void {
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return
    const existing = this.entries.get(url)
    const now = Date.now()
    if (existing) {
      existing.visitCount += 1
      existing.lastVisited = now
      if (title && title.trim()) existing.title = title.trim()
    } else {
      this.entries.set(url, {
        url,
        title: (title && title.trim()) || url,
        visitCount: 1,
        lastVisited: now
      })
    }
    this.trimIfNeeded()
    this.scheduleSave()
  }

  importBulk (items: HistoryEntry[]): number {
    let added = 0
    for (const item of items) {
      if (!item.url || (!item.url.startsWith('http://') && !item.url.startsWith('https://'))) continue
      const existing = this.entries.get(item.url)
      if (!existing) {
        this.entries.set(item.url, item)
        added++
      } else if (item.lastVisited > existing.lastVisited) {
        existing.lastVisited = item.lastVisited
        existing.visitCount = Math.max(existing.visitCount, item.visitCount)
        if (item.title) existing.title = item.title
      }
    }
    this.trimIfNeeded()
    this.scheduleSave()
    return added
  }

  search (query: string, limit = 10): HistoryEntry[] {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const all = Array.from(this.entries.values())
    const matched =
      tokens.length > 0
        ? all.filter((e) => {
            const hay = `${e.title} ${e.url}`.toLowerCase()
            return tokens.every((tok) => hay.includes(tok))
          })
        : all
    matched.sort((a, b) => b.lastVisited - a.lastVisited)
    return matched.slice(0, limit)
  }

  count (): number {
    return this.entries.size
  }

  entriesSince (sinceMs: number): HistoryEntry[] {
    return Array.from(this.entries.values()).filter((e) => e.lastVisited > sinceMs)
  }

  deleteEntry (url: string): boolean {
    const deleted = this.entries.delete(url)
    if (deleted) {
      this.scheduleSave()
    }
    return deleted
  }

  clearAll (): void {
    this.entries.clear()
    this.saveNow()
  }

  clearSince (sinceMs: number): number {
    if (sinceMs <= 0) {
      const count = this.entries.size
      this.clearAll()
      return count
    }
    let removed = 0
    for (const [url, entry] of this.entries.entries()) {
      if (entry.lastVisited >= sinceMs) {
        this.entries.delete(url)
        removed++
      }
    }
    if (removed > 0) this.saveNow()
    return removed
  }

  private trimIfNeeded (): void {
    if (this.entries.size <= MAX_HISTORY_ITEMS) return
    const sorted = Array.from(this.entries.values()).sort((a, b) => b.lastVisited - a.lastVisited)
    this.entries.clear()
    for (const item of sorted.slice(0, MAX_HISTORY_ITEMS)) {
      this.entries.set(item.url, item)
    }
  }

  private scheduleSave (): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveNow()
    }, 1000)
  }

  saveNow (): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(Array.from(this.entries.values())), 'utf-8')
      fs.renameSync(tmp, this.filePath)
    } catch (err) {
      console.warn('[history] failed to save:', err)
    }
  }
}
