import { app } from 'electron'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { BookmarkFolder, HistoryEntry, ShortcutItem, Space, SyncStatus, WorkspacePreset } from '../shared/types'
import { HistoryStore } from './historyStore'
import { PasswordVault, VaultEncEnvelope } from './vault'

interface SyncMeta {
  deviceId: string
  lastHistoryExportTs: number
  fileOffsets: Record<string, number>
  tombstones: Record<string, number>
}

interface SpacesBookmarksDoc {
  updatedAt: number
  tombstones: Record<string, number>
  spaces: Space[]
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  presets?: WorkspacePreset[]
}

export interface SyncSharedTarget {
  spaces: Space[]
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  presets: WorkspacePreset[]
  syncFolderPath?: string
}

function mergeListLWW<T extends { id: string; updatedAt?: number }> (
  local: T[],
  remote: T[],
  tombstones: Record<string, number>
): { merged: T[]; changed: boolean } {
  const byId = new Map<string, T>()
  let changed = false

  for (const item of local) {
    if (!item?.id) continue
    if ((tombstones[item.id] || 0) >= (item.updatedAt || 0) && (tombstones[item.id] || 0) > 0) {
      changed = true
      continue
    }
    byId.set(item.id, item)
  }

  for (const r of remote) {
    if (!r?.id) continue
    const tomb = tombstones[r.id] || 0
    if (tomb >= (r.updatedAt || 0) && tomb > 0) continue
    const l = byId.get(r.id)
    if (!l) {
      byId.set(r.id, r)
      changed = true
    } else if ((r.updatedAt || 0) > (l.updatedAt || 0)) {
      byId.set(r.id, r)
      changed = true
    }
  }

  return { merged: Array.from(byId.values()), changed }
}

async function atomicWriteJson (filePath: string, data: unknown): Promise<void> {
  const tmp = `${filePath}.tmp-${process.pid}`
  await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
  await fs.promises.rename(tmp, filePath)
}

export class SyncManager {
  private metaPath: string
  private meta: SyncMeta
  private history: HistoryStore
  private vault: PasswordVault
  private getTarget: () => SyncSharedTarget
  private onMerged: () => void
  private syncing = false
  private lastSyncAt: number | null = null
  private lastError: string | null = null
  private timer: NodeJS.Timeout | null = null

  constructor (
    history: HistoryStore,
    vault: PasswordVault,
    getTarget: () => SyncSharedTarget,
    onMerged: () => void
  ) {
    this.metaPath = path.join(app.getPath('userData'), 'enteng-sync-meta.json')
    this.history = history
    this.vault = vault
    this.getTarget = getTarget
    this.onMerged = onMerged
    this.meta = this.loadMeta()
  }

  private loadMeta (): SyncMeta {
    try {
      if (fs.existsSync(this.metaPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.metaPath, 'utf-8')) as Partial<SyncMeta>
        if (parsed.deviceId) {
          return {
            deviceId: parsed.deviceId,
            lastHistoryExportTs: parsed.lastHistoryExportTs || 0,
            fileOffsets: parsed.fileOffsets || {},
            tombstones: parsed.tombstones || {}
          }
        }
      }
    } catch {
      // recreate clean meta
    }
    const fresh: SyncMeta = {
      deviceId: `mac-${crypto.randomBytes(4).toString('hex')}`,
      lastHistoryExportTs: 0,
      fileOffsets: {},
      tombstones: {}
    }
    this.saveMetaSync(fresh)
    return fresh
  }

  private saveMetaSync (meta = this.meta): void {
    try {
      fs.mkdirSync(path.dirname(this.metaPath), { recursive: true })
      fs.writeFileSync(this.metaPath, JSON.stringify(meta, null, 2), 'utf-8')
    } catch {
      // ignore
    }
  }

  recordDeletion (id: string): void {
    if (!id) return
    this.meta.tombstones[id] = Date.now()
    // Prune tombstones older than 90 days to bound metadata size
    const cutoff = Date.now() - 90 * 86_400_000
    for (const [k, ts] of Object.entries(this.meta.tombstones)) {
      if (ts < cutoff) delete this.meta.tombstones[k]
    }
    this.saveMetaSync()
  }

  getStatus (): SyncStatus {
    return {
      syncFolderPath: this.getTarget().syncFolderPath || '',
      deviceId: this.meta.deviceId,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      vaultMode: this.vault.getMode()
    }
  }

  startBackgroundSync (): void {
    if (this.timer) clearInterval(this.timer)
    if (this.getTarget().syncFolderPath) {
      setTimeout(() => void this.syncNow(), 1500)
    }
    this.timer = setInterval(() => {
      if (this.getTarget().syncFolderPath) void this.syncNow()
    }, 300_000)
  }

  stop (): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  async syncNow (): Promise<{ ok: boolean; error?: string }> {
    const target = this.getTarget()
    const dir = target.syncFolderPath?.trim()
    if (!dir) {
      this.lastError = null
      return { ok: false, error: 'Sync folder is not configured.' }
    }
    if (this.syncing) return { ok: true }
    this.syncing = true
    let uiNeedsRefresh = false

    try {
      await fs.promises.mkdir(dir, { recursive: true })
      if (await this.syncSpacesAndBookmarks(dir, target)) uiNeedsRefresh = true
      if (await this.syncHistoryJsonl(dir)) uiNeedsRefresh = true
      if (await this.syncVaultEnc(dir)) uiNeedsRefresh = true
      await this.syncScratchpad(dir)

      this.lastSyncAt = Date.now()
      this.lastError = null
      await fs.promises.writeFile(this.metaPath, JSON.stringify(this.meta, null, 2), 'utf-8')
      if (uiNeedsRefresh) this.onMerged()
      return { ok: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed'
      this.lastError = msg
      return { ok: false, error: msg }
    } finally {
      this.syncing = false
    }
  }

  private async syncSpacesAndBookmarks (dir: string, target: SyncSharedTarget): Promise<boolean> {
    const filePath = path.join(dir, 'spaces-bookmarks.json')
    let remote: Partial<SpacesBookmarksDoc> | null = null
    try {
      const raw = await fs.promises.readFile(filePath, 'utf-8')
      remote = JSON.parse(raw) as Partial<SpacesBookmarksDoc>
    } catch {
      // first sync writes initial local snapshot
    }

    const mergedTombstones: Record<string, number> = { ...this.meta.tombstones }
    if (remote?.tombstones) {
      for (const [id, ts] of Object.entries(remote.tombstones)) {
        if (typeof ts === 'number' && ts > (mergedTombstones[id] || 0)) {
          mergedTombstones[id] = ts
        }
      }
    }
    this.meta.tombstones = mergedTombstones

    const spacesRes = mergeListLWW(target.spaces, remote?.spaces || [], mergedTombstones)
    const favsRes = mergeListLWW(target.favorites, remote?.favorites || [], mergedTombstones)
    const foldersRes = mergeListLWW(target.folders, remote?.folders || [], mergedTombstones)
    const presetsRes = mergeListLWW(target.presets, remote?.presets || [], mergedTombstones)

    // Merge items inside matching folders so folder bookmark edits don't clobber each other
    const remoteFoldersById = new Map((remote?.folders || []).map((f) => [f.id, f]))
    const localFoldersById = new Map(target.folders.map((f) => [f.id, f]))
    let itemsChanged = false
    for (const fld of foldersRes.merged) {
      const lItems = localFoldersById.get(fld.id)?.items || []
      const rItems = remoteFoldersById.get(fld.id)?.items || []
      const mergedItems = mergeListLWW(lItems, rItems, mergedTombstones)
      if (mergedItems.changed) itemsChanged = true
      fld.items = mergedItems.merged
    }

    const changed = spacesRes.changed || favsRes.changed || foldersRes.changed || presetsRes.changed || itemsChanged
    if (spacesRes.merged.length > 0) target.spaces.splice(0, target.spaces.length, ...spacesRes.merged)
    target.favorites.splice(0, target.favorites.length, ...favsRes.merged)
    target.folders.splice(0, target.folders.length, ...foldersRes.merged)
    target.presets.splice(0, target.presets.length, ...presetsRes.merged)

    const outDoc: SpacesBookmarksDoc = {
      updatedAt: Date.now(),
      tombstones: mergedTombstones,
      spaces: target.spaces,
      favorites: target.favorites,
      folders: target.folders,
      presets: target.presets
    }
    await atomicWriteJson(filePath, outDoc)
    return changed
  }

  private async syncHistoryJsonl (dir: string): Promise<boolean> {
    const localFile = `history-${this.meta.deviceId}.jsonl`
    const freshEntries = this.history.entriesSince(this.meta.lastHistoryExportTs)
    if (freshEntries.length > 0) {
      const maxTs = freshEntries.reduce((m, e) => Math.max(m, e.lastVisited), this.meta.lastHistoryExportTs)
      const lines = freshEntries.map((e) => JSON.stringify(e)).join('\n') + '\n'
      await fs.promises.appendFile(path.join(dir, localFile), lines, 'utf-8')
      this.meta.lastHistoryExportTs = maxTs
    }

    let importedTotal = 0
    const files = await fs.promises.readdir(dir)
    for (const fname of files) {
      if (!fname.startsWith('history-') || !fname.endsWith('.jsonl') || fname === localFile) continue
      const full = path.join(dir, fname)
      const st = await fs.promises.stat(full)
      const prevOffset = this.meta.fileOffsets[fname] || 0
      if (st.size <= prevOffset) continue

      const handle = await fs.promises.open(full, 'r')
      try {
        const len = st.size - prevOffset
        const buf = Buffer.alloc(len)
        await handle.read(buf, 0, len, prevOffset)
        const text = buf.toString('utf-8')
        const entries: HistoryEntry[] = []
        for (const line of text.split('\n')) {
          const clean = line.trim()
          if (!clean) continue
          try {
            const parsed = JSON.parse(clean) as HistoryEntry
            if (parsed?.url) entries.push(parsed)
          } catch {
            // skip incomplete line
          }
        }
        if (entries.length > 0) importedTotal += this.history.importBulk(entries)
        this.meta.fileOffsets[fname] = st.size
      } finally {
        await handle.close()
      }
    }
    return importedTotal > 0
  }

  private async syncVaultEnc (dir: string): Promise<boolean> {
    const remotePath = path.join(dir, 'vault.enc')
    let changed = false
    try {
      const raw = await fs.promises.readFile(remotePath, 'utf-8')
      const remoteEnv = JSON.parse(raw) as VaultEncEnvelope
      if (this.vault.mergeEnvelope(remoteEnv)) changed = true
    } catch {
      // remote vault.enc does not exist yet
    }
    const localEnv = this.vault.getEnvelope()
    if (localEnv) {
      await atomicWriteJson(remotePath, localEnv)
    }
    return changed
  }

  private async syncScratchpad (dir: string): Promise<void> {
    const localPath = path.join(app.getPath('userData'), 'scratchpad.md')
    const remotePath = path.join(dir, 'scratchpad.md')
    const statSafe = async (p: string) => {
      try {
        return await fs.promises.stat(p)
      } catch {
        return null
      }
    }
    const [lStat, rStat] = await Promise.all([statSafe(localPath), statSafe(remotePath)])
    if (lStat && (!rStat || lStat.mtimeMs >= rStat.mtimeMs)) {
      const content = await fs.promises.readFile(localPath, 'utf-8')
      await fs.promises.writeFile(remotePath, content, 'utf-8')
    } else if (rStat) {
      const content = await fs.promises.readFile(remotePath, 'utf-8')
      await fs.promises.writeFile(localPath, content, 'utf-8')
    }
  }
}

export async function readScratchpadFile (): Promise<string> {
  const localPath = path.join(app.getPath('userData'), 'scratchpad.md')
  try {
    return await fs.promises.readFile(localPath, 'utf-8')
  } catch {
    return '# Scratchpad\n\nQuick Markdown notes saved locally across sessions.\n'
  }
}

export async function writeScratchpadFile (content: string): Promise<void> {
  const localPath = path.join(app.getPath('userData'), 'scratchpad.md')
  await fs.promises.mkdir(path.dirname(localPath), { recursive: true })
  const tmp = `${localPath}.tmp`
  await fs.promises.writeFile(tmp, content, 'utf-8')
  await fs.promises.rename(tmp, localPath)
}
