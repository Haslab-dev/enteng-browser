import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'
import { BookmarkFolder, HistoryEntry, ImportResult, ImportSourceInfo, ShortcutItem, Space } from '../shared/types'

const execFileAsync = promisify(execFile)

interface CandidateBrowser {
  id: string
  name: string
  basePath: string
  profileDir: string
  sidebarPath?: string
}

function getCandidateBrowsers (): CandidateBrowser[] {
  const appSupport = path.join(os.homedir(), 'Library', 'Application Support')
  return [
    {
      id: 'arc',
      name: 'Arc',
      basePath: path.join(appSupport, 'Arc'),
      profileDir: path.join(appSupport, 'Arc', 'User Data', 'Default'),
      sidebarPath: path.join(appSupport, 'Arc', 'StorableSidebar.json')
    },
    {
      id: 'dia',
      name: 'Dia',
      basePath: path.join(appSupport, 'Dia'),
      profileDir: path.join(appSupport, 'Dia', 'User Data', 'Default')
    },
    {
      id: 'chrome',
      name: 'Google Chrome',
      basePath: path.join(appSupport, 'Google', 'Chrome'),
      profileDir: path.join(appSupport, 'Google', 'Chrome', 'Default')
    }
  ]
}

export function detectImportSources (): ImportSourceInfo[] {
  const results: ImportSourceInfo[] = []
  for (const c of getCandidateBrowsers()) {
    if (!fs.existsSync(c.basePath)) continue
    const hasSidebar = Boolean(c.sidebarPath && fs.existsSync(c.sidebarPath))
    const hasBookmarks = fs.existsSync(path.join(c.profileDir, 'Bookmarks'))
    const hasHistory = fs.existsSync(path.join(c.profileDir, 'History'))
    const hasPreferences = fs.existsSync(path.join(c.profileDir, 'Preferences'))
    if (hasSidebar || hasBookmarks || hasHistory || hasPreferences) {
      results.push({
        id: c.id,
        name: c.name,
        basePath: c.basePath,
        hasSidebar,
        hasBookmarks,
        hasHistory,
        hasPreferences
      })
    }
  }
  return results
}

export async function runBrowserImport (
  sourceId: string,
  targetSpaceId: string,
  existingSpaces: Space[],
  existingFolders: BookmarkFolder[],
  onHistory: (entries: HistoryEntry[]) => number,
  onSearchEngine: (templateUrl: string) => void
): Promise<ImportResult> {
  const candidate = getCandidateBrowsers().find((c) => c.id === sourceId)
  if (!candidate) {
    throw new Error(`Unknown import source: ${sourceId}`)
  }

  const result: ImportResult = {
    spacesImported: 0,
    foldersImported: 0,
    bookmarksImported: 0,
    historyImported: 0,
    searchEngineUpdated: false
  }

  // 1. Arc StorableSidebar.json (Spaces + Folders + Pinned items)
  if (candidate.sidebarPath && fs.existsSync(candidate.sidebarPath)) {
    const imported = parseArcSidebar(candidate.sidebarPath, existingSpaces, existingFolders)
    result.spacesImported += imported.spacesImported
    result.foldersImported += imported.foldersImported
    result.bookmarksImported += imported.bookmarksImported
  }

  // 2. Chromium Bookmarks JSON
  const bookmarksPath = path.join(candidate.profileDir, 'Bookmarks')
  if (fs.existsSync(bookmarksPath)) {
    const imported = parseChromiumBookmarks(bookmarksPath, targetSpaceId, existingFolders)
    result.foldersImported += imported.foldersImported
    result.bookmarksImported += imported.bookmarksImported
  }

  // 3. Chromium History SQLite (copy to temp first so locked DBs never fail)
  const historyPath = path.join(candidate.profileDir, 'History')
  if (fs.existsSync(historyPath)) {
    const entries = await readChromiumHistory(historyPath)
    result.historyImported = onHistory(entries)
  }

  // 4. Chromium Preferences JSON (default search engine)
  const prefsPath = path.join(candidate.profileDir, 'Preferences')
  if (fs.existsSync(prefsPath)) {
    const searchUrl = extractSearchEngine(prefsPath)
    if (searchUrl) {
      onSearchEngine(searchUrl)
      result.searchEngineUpdated = true
    }
  }

  return result
}

function parseArcSidebar (
  filePath: string,
  existingSpaces: Space[],
  existingFolders: BookmarkFolder[]
): { spacesImported: number; foldersImported: number; bookmarksImported: number } {
  let spacesImported = 0
  let foldersImported = 0
  let bookmarksImported = 0

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>
    const sidebar = raw?.sidebar as Record<string, unknown> | undefined
    const containers = (sidebar?.containers as Array<Record<string, unknown>>) || []

    const itemMap = new Map<string, Record<string, unknown>>()
    const spaceList: Array<{ id: string; title: string }> = []

    for (const container of containers) {
      const items = (container?.items as unknown[]) || []
      for (let i = 0; i < items.length; i++) {
        const entry = items[i]
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>
          if (typeof obj.id === 'string') {
            itemMap.set(obj.id, obj)
          }
        }
      }
      const spaces = (container?.spaces as unknown[]) || []
      for (const sp of spaces) {
        if (sp && typeof sp === 'object') {
          const sobj = sp as Record<string, unknown>
          if (typeof sobj.id === 'string' && typeof sobj.title === 'string' && sobj.title.trim()) {
            spaceList.push({ id: sobj.id, title: sobj.title.trim() })
          }
        }
      }
    }

    const accents = ['#34D399', '#60A5FA', '#F472B6', '#FBBF24', '#A78BFA']
    for (const sp of spaceList) {
      if (!existingSpaces.some((s) => s.name.toLowerCase() === sp.title.toLowerCase())) {
        const slug = sp.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        existingSpaces.push({
          id: `imp-${slug}-${Date.now().toString(36).slice(-4)}`,
          name: sp.title,
          accent: accents[existingSpaces.length % accents.length],
          partition: `persist:space-${slug}`
        })
        spacesImported++
      }
    }

    // Extract pinned bookmarks from Arc items into a dedicated imported folder
    const importedItems: ShortcutItem[] = []
    for (const obj of itemMap.values()) {
      const data = obj.data as Record<string, unknown> | undefined
      const tab = data?.tab as Record<string, unknown> | undefined
      const savedUrl = (tab?.savedURL as string) || (obj.savedURL as string)
      const savedTitle = (tab?.savedTitle as string) || (obj.title as string) || savedUrl
      if (savedUrl && (savedUrl.startsWith('http://') || savedUrl.startsWith('https://'))) {
        if (!importedItems.some((x) => x.url === savedUrl)) {
          importedItems.push({
            id: `arc-${Date.now()}-${importedItems.length}`,
            title: String(savedTitle).slice(0, 60),
            url: savedUrl,
            badge: String(savedTitle).trim().slice(0, 2).toUpperCase() || 'BK'
          })
        }
      }
    }

    if (importedItems.length > 0) {
      const targetSpaceId = existingSpaces[0]?.id || 'work'
      existingFolders.push({
        id: `fld-arc-${Date.now()}`,
        name: 'Arc Pinned',
        spaceId: targetSpaceId,
        expanded: true,
        items: importedItems.slice(0, 100)
      })
      foldersImported++
      bookmarksImported += Math.min(importedItems.length, 100)
    }
  } catch (err) {
    console.warn('[importer] Arc sidebar parse error:', err)
  }

  return { spacesImported, foldersImported, bookmarksImported }
}

function parseChromiumBookmarks (
  filePath: string,
  targetSpaceId: string,
  existingFolders: BookmarkFolder[]
): { foldersImported: number; bookmarksImported: number } {
  let foldersImported = 0
  let bookmarksImported = 0

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
      roots?: Record<string, BookmarkNode>
    }
    if (!raw.roots) return { foldersImported, bookmarksImported }

    const walk = (node: BookmarkNode, folderName: string) => {
      if (!node) return
      if (node.type === 'folder' && Array.isArray(node.children)) {
        const directUrls: ShortcutItem[] = []
        for (const child of node.children) {
          if (child.type === 'url' && child.url && /^https?:\/\//i.test(child.url)) {
            const title = child.name || child.url
            directUrls.push({
              id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title: title.slice(0, 60),
              url: child.url,
              badge: title.trim().slice(0, 2).toUpperCase() || 'BM'
            })
          } else if (child.type === 'folder') {
            walk(child, child.name || folderName)
          }
        }
        if (directUrls.length > 0) {
          const existing = existingFolders.find((f) => f.name === folderName && f.spaceId === targetSpaceId)
          if (existing) {
            for (const item of directUrls) {
              if (!existing.items.some((x) => x.url === item.url)) {
                existing.items.push(item)
                bookmarksImported++
              }
            }
          } else {
            existingFolders.push({
              id: `fld-imp-${Date.now()}-${foldersImported}`,
              name: folderName,
              spaceId: targetSpaceId,
              expanded: false,
              items: directUrls
            })
            foldersImported++
            bookmarksImported += directUrls.length
          }
        }
      }
    }

    for (const [rootKey, rootNode] of Object.entries(raw.roots)) {
      if (rootNode && typeof rootNode === 'object') {
        walk(rootNode, rootNode.name || rootKey)
      }
    }
  } catch (err) {
    console.warn('[importer] Chromium bookmarks parse error:', err)
  }

  return { foldersImported, bookmarksImported }
}

interface BookmarkNode {
  type?: string
  name?: string
  url?: string
  children?: BookmarkNode[]
}

async function readChromiumHistory (historyPath: string): Promise<HistoryEntry[]> {
  const tmpCopy = path.join(os.tmpdir(), `enteng-history-${Date.now()}.sqlite`)
  try {
    fs.copyFileSync(historyPath, tmpCopy)
    const query =
      "SELECT url, title, visit_count, last_visit_time FROM urls WHERE url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 2000;"
    const { stdout } = await execFileAsync('sqlite3', [tmpCopy, '-json', query], { maxBuffer: 10 * 1024 * 1024 })
    const rows = JSON.parse(stdout || '[]') as Array<{
      url: string
      title: string
      visit_count: number
      last_visit_time: number
    }>
    return rows.map((r) => ({
      url: r.url,
      title: r.title || r.url,
      visitCount: Number(r.visit_count) || 1,
      // Convert WebKit microseconds since 1601 to JS epoch ms
      lastVisited: Math.max(0, Math.round(Number(r.last_visit_time) / 1000 - 11644473600000))
    }))
  } catch (err) {
    console.warn('[importer] history read failed:', err)
    return []
  } finally {
    try {
      fs.unlinkSync(tmpCopy)
    } catch {
      // ignore
    }
  }
}

function extractSearchEngine (prefsPath: string): string | null {
  try {
    const raw = JSON.parse(fs.readFileSync(prefsPath, 'utf-8')) as {
      default_search_provider_data?: {
        template_url_data?: { url?: string }
      }
    }
    const tmpl = raw.default_search_provider_data?.template_url_data?.url
    if (tmpl && tmpl.includes('{searchTerms}')) {
      return tmpl.split('{searchTerms}')[0]
    }
  } catch {
    // ignore
  }
  return null
}
