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
  isFirefox?: boolean
}

function resolveChromiumProfileDir (userDataDir: string): string {
  const def = path.join(userDataDir, 'Default')
  if (fs.existsSync(def)) return def
  const p1 = path.join(userDataDir, 'Profile 1')
  if (fs.existsSync(p1)) return p1
  try {
    const entries = fs.readdirSync(userDataDir)
    const found = entries.find((e) => e.startsWith('Profile ') && fs.existsSync(path.join(userDataDir, e, 'History')))
    if (found) return path.join(userDataDir, found)
  } catch {
    // ignore
  }
  return def
}

function resolveFirefoxProfileDir (profilesDir: string): string {
  try {
    const entries = fs.readdirSync(profilesDir)
    const preferred =
      entries.find((e) => e.includes('default-release') && fs.existsSync(path.join(profilesDir, e, 'places.sqlite'))) ||
      entries.find((e) => e.includes('default') && fs.existsSync(path.join(profilesDir, e, 'places.sqlite'))) ||
      entries.find((e) => fs.existsSync(path.join(profilesDir, e, 'places.sqlite')))
    if (preferred) return path.join(profilesDir, preferred)
  } catch {
    // ignore
  }
  return profilesDir
}

function getCandidateBrowsers (): CandidateBrowser[] {
  const appSupport = path.join(os.homedir(), 'Library', 'Application Support')
  return [
    {
      id: 'arc',
      name: 'Arc',
      basePath: path.join(appSupport, 'Arc'),
      profileDir: resolveChromiumProfileDir(path.join(appSupport, 'Arc', 'User Data')),
      sidebarPath: path.join(appSupport, 'Arc', 'StorableSidebar.json')
    },
    {
      id: 'dia',
      name: 'Dia',
      basePath: path.join(appSupport, 'Dia'),
      profileDir: resolveChromiumProfileDir(path.join(appSupport, 'Dia', 'User Data'))
    },
    {
      id: 'chrome',
      name: 'Google Chrome',
      basePath: path.join(appSupport, 'Google', 'Chrome'),
      profileDir: resolveChromiumProfileDir(path.join(appSupport, 'Google', 'Chrome'))
    },
    {
      id: 'brave',
      name: 'Brave',
      basePath: path.join(appSupport, 'BraveSoftware', 'Brave-Browser'),
      profileDir: resolveChromiumProfileDir(path.join(appSupport, 'BraveSoftware', 'Brave-Browser'))
    },
    {
      id: 'firefox',
      name: 'Firefox',
      basePath: path.join(appSupport, 'Firefox', 'Profiles'),
      profileDir: resolveFirefoxProfileDir(path.join(appSupport, 'Firefox', 'Profiles')),
      isFirefox: true
    }
  ]
}

export function detectImportSources (): ImportSourceInfo[] {
  const results: ImportSourceInfo[] = []
  for (const c of getCandidateBrowsers()) {
    if (!fs.existsSync(c.basePath)) continue
    if (c.isFirefox) {
      const hasPlaces = fs.existsSync(path.join(c.profileDir, 'places.sqlite'))
      if (hasPlaces) {
        results.push({
          id: c.id,
          name: c.name,
          basePath: c.basePath,
          hasSidebar: false,
          hasBookmarks: true,
          hasHistory: true,
          hasPreferences: false
        })
      }
      continue
    }
    const hasSidebar = Boolean(c.sidebarPath && fs.existsSync(c.sidebarPath))
    let hasBookmarks = false
    const bmPath = path.join(c.profileDir, 'Bookmarks')
    if (fs.existsSync(bmPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(bmPath, 'utf-8')) as {
          roots?: Record<string, { children?: unknown[] }>
        }
        hasBookmarks = Object.values(raw.roots || {}).some(
          (r) => Array.isArray(r?.children) && r.children.length > 0
        )
      } catch {
        hasBookmarks = false
      }
    }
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
  existingFavorites: ShortcutItem[],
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

  if (candidate.isFirefox) {
    const placesPath = path.join(candidate.profileDir, 'places.sqlite')
    if (fs.existsSync(placesPath)) {
      const ffBm = await readFirefoxBookmarks(placesPath, targetSpaceId, existingFolders)
      result.foldersImported += ffBm.foldersImported
      result.bookmarksImported += ffBm.bookmarksImported
      const ffHist = await readFirefoxHistory(placesPath)
      result.historyImported = onHistory(ffHist)
    }
    return result
  }

  // 1. Arc StorableSidebar.json (Spaces + Top Apps Favorites + Grouped Folders)
  let importedArcSidebar = false
  if (candidate.sidebarPath && fs.existsSync(candidate.sidebarPath)) {
    const imported = parseArcSidebar(candidate.sidebarPath, existingSpaces, existingFavorites, existingFolders)
    result.spacesImported += imported.spacesImported
    result.foldersImported += imported.foldersImported
    result.bookmarksImported += imported.bookmarksImported
    importedArcSidebar = true
  }

  // 2. Chromium Bookmarks JSON (for Dia / Chrome, or Arc if no StorableSidebar)
  const bookmarksPath = path.join(candidate.profileDir, 'Bookmarks')
  if (!importedArcSidebar && fs.existsSync(bookmarksPath)) {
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

interface ArcItem {
  id: string
  parentID?: string | null
  title?: string | null
  childrenIds?: string[]
  data?: {
    tab?: {
      savedURL?: string
      savedTitle?: string
    }
  }
}

function parseArcSidebar (
  filePath: string,
  existingSpaces: Space[],
  existingFavorites: ShortcutItem[],
  existingFolders: BookmarkFolder[]
): { spacesImported: number; foldersImported: number; bookmarksImported: number } {
  let spacesImported = 0
  let foldersImported = 0
  let bookmarksImported = 0

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
      sidebar?: { containers?: Array<Record<string, unknown>> }
    }
    const containers = raw?.sidebar?.containers || []

    const itemMap = new Map<string, ArcItem>()
    const topAppsContainerIds = new Set<string>()
    const arcSpaces: Array<{ id: string; title: string; pinnedContainerId: string }> = []

    for (const container of containers) {
      const items = (container?.items as unknown[]) || []
      for (const entry of items) {
        if (entry && typeof entry === 'object' && 'id' in entry) {
          const it = entry as ArcItem
          if (typeof it.id === 'string') {
            itemMap.set(it.id, it)
          }
        }
      }

      const topIds = (container?.topAppsContainerIDs as unknown[]) || []
      for (const tid of topIds) {
        if (typeof tid === 'string') {
          topAppsContainerIds.add(tid)
        }
      }

      const spaces = (container?.spaces as unknown[]) || []
      for (const sp of spaces) {
        if (sp && typeof sp === 'object' && 'title' in sp) {
          const sobj = sp as { id?: string; title?: string; containerIDs?: string[] }
          if (typeof sobj.id === 'string' && typeof sobj.title === 'string' && sobj.title.trim()) {
            const cids = Array.isArray(sobj.containerIDs) ? sobj.containerIDs : []
            const pinnedIdx = cids.indexOf('pinned')
            const pinnedContainerId = pinnedIdx !== -1 && typeof cids[pinnedIdx + 1] === 'string' ? cids[pinnedIdx + 1] : ''
            if (pinnedContainerId) {
              arcSpaces.push({ id: sobj.id, title: sobj.title.trim(), pinnedContainerId })
            }
          }
        }
      }
    }

    // Remove legacy flat "Arc Pinned" folder if present from earlier import
    for (let i = existingFolders.length - 1; i >= 0; i--) {
      if (existingFolders[i].name === 'Arc Pinned') {
        existingFolders.splice(i, 1)
      }
    }

    // 1. Import Top Apps -> Extend Favorites Grid (merge unique URLs without wiping existing)
    for (const it of itemMap.values()) {
      if (!it.parentID || !topAppsContainerIds.has(it.parentID)) continue
      const savedUrl = it.data?.tab?.savedURL
      if (!savedUrl || !/^https?:\/\//i.test(savedUrl)) continue
      const title = (it.title || it.data?.tab?.savedTitle || shortHost(savedUrl)).trim()
      if (!existingFavorites.some((x) => x.url === savedUrl)) {
        existingFavorites.push({
          id: `fav-arc-${it.id.slice(0, 8)}`,
          title: title.slice(0, 32),
          url: savedUrl,
          badge: title.slice(0, 2).toUpperCase() || '★'
        })
        bookmarksImported++
      }
    }

    // Helper: recursively collect all bookmarks inside a folder item
    const collectFolderItems = (folderId: string, out: ShortcutItem[], visited = new Set<string>()) => {
      if (visited.has(folderId)) return
      visited.add(folderId)
      const folderNode = itemMap.get(folderId)
      const childIds = folderNode?.childrenIds || []

      // Collect by explicit childrenIds order first, then fallback to parentID scan
      const orderedChildren: ArcItem[] = []
      for (const cid of childIds) {
        const child = itemMap.get(cid)
        if (child) orderedChildren.push(child)
      }
      for (const candidate of itemMap.values()) {
        if (candidate.parentID === folderId && !orderedChildren.some((c) => c.id === candidate.id)) {
          orderedChildren.push(candidate)
        }
      }

      for (const child of orderedChildren) {
        const savedUrl = child.data?.tab?.savedURL
        if (savedUrl && /^https?:\/\//i.test(savedUrl)) {
          const title = (child.title || child.data?.tab?.savedTitle || shortHost(savedUrl)).trim()
          if (!out.some((x) => x.url === savedUrl)) {
            out.push({
              id: `arc-${child.id.slice(0, 8)}`,
              title: title.slice(0, 60),
              url: savedUrl,
              badge: title.slice(0, 2).toUpperCase() || 'BM'
            })
          }
        } else if (child.childrenIds && child.childrenIds.length > 0) {
          collectFolderItems(child.id, out, visited)
        }
      }
    }

    // 2. Map each Arc Space and its Folders
    const accents = ['#34D399', '#60A5FA', '#F472B6', '#FBBF24', '#A78BFA']
    for (const asp of arcSpaces) {
      let targetSpace = existingSpaces.find((s) => s.name.toLowerCase() === asp.title.toLowerCase())
      if (!targetSpace) {
        const slug = asp.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        targetSpace = {
          id: `space-${slug}`,
          name: asp.title,
          accent: accents[existingSpaces.length % accents.length],
          partition: `persist:space-${slug}`
        }
        existingSpaces.push(targetSpace)
        spacesImported++
      }

      // Direct children of this Space's pinned container
      const loosePinned: ShortcutItem[] = []
      for (const it of itemMap.values()) {
        if (it.parentID !== asp.pinnedContainerId) continue
        const savedUrl = it.data?.tab?.savedURL
        if (savedUrl && /^https?:\/\//i.test(savedUrl)) {
          const title = (it.title || it.data?.tab?.savedTitle || shortHost(savedUrl)).trim()
          loosePinned.push({
            id: `arc-${it.id.slice(0, 8)}`,
            title: title.slice(0, 60),
            url: savedUrl,
            badge: title.slice(0, 2).toUpperCase() || 'BM'
          })
        } else {
          const folderName = (it.title || 'Folder').trim()
          const items: ShortcutItem[] = []
          collectFolderItems(it.id, items)
          if (items.length > 0) {
            const existing = existingFolders.find(
              (f) => f.spaceId === targetSpace!.id && f.name.toLowerCase() === folderName.toLowerCase()
            )
            if (existing) {
              for (const bm of items) {
                if (!existing.items.some((x) => x.url === bm.url)) {
                  existing.items.push(bm)
                  bookmarksImported++
                }
              }
            } else {
              const vis = pickFolderVisual(folderName)
              existingFolders.push({
                id: `fld-arc-${it.id.slice(0, 8)}`,
                name: folderName,
                spaceId: targetSpace.id,
                expanded: false,
                icon: vis.icon,
                color: vis.color,
                items
              })
              foldersImported++
              bookmarksImported += items.length
            }
          }
        }
      }

      if (loosePinned.length > 0) {
        const existingPinned = existingFolders.find(
          (f) => f.spaceId === targetSpace!.id && f.name === 'Pinned'
        )
        if (existingPinned) {
          for (const bm of loosePinned) {
            if (!existingPinned.items.some((x) => x.url === bm.url)) {
              existingPinned.items.push(bm)
              bookmarksImported++
            }
          }
        } else {
          existingFolders.push({
            id: `fld-arc-pin-${targetSpace.id}`,
            name: 'Pinned',
            spaceId: targetSpace.id,
            expanded: true,
            items: loosePinned
          })
          foldersImported++
          bookmarksImported += loosePinned.length
        }
      }
    }
  } catch (err) {
    console.warn('[importer] Arc sidebar parse error:', err)
  }

  return { spacesImported, foldersImported, bookmarksImported }
}

export function importBookmarksHTML (
  htmlContent: string,
  targetSpaceId: string,
  existingFolders: BookmarkFolder[]
): { foldersImported: number; bookmarksImported: number } {
  let foldersImported = 0
  let bookmarksImported = 0
  const folderStack: string[] = ['Imported Bookmarks']
  const byFolder = new Map<string, ShortcutItem[]>()

  const lines = htmlContent.split(/\r?\n/)
  for (const line of lines) {
    const h3Match = line.match(/<H3[^>]*>([^<]+)<\/H3>/i)
    if (h3Match) {
      const name = decodeHtmlEntities(h3Match[1].trim())
      if (name) folderStack.push(name)
      continue
    }
    if (/<\/DL>/i.test(line) && folderStack.length > 1) {
      folderStack.pop()
      continue
    }
    const aMatch = line.match(/<A[^>]+HREF="([^"]+)"[^>]*>([^<]*)<\/A>/i)
    if (aMatch) {
      const url = aMatch[1].trim()
      if (!/^https?:\/\//i.test(url)) continue
      const title = decodeHtmlEntities((aMatch[2] || shortHost(url)).trim()).slice(0, 60)
      const folderName = folderStack[folderStack.length - 1] || 'Imported Bookmarks'
      if (!byFolder.has(folderName)) byFolder.set(folderName, [])
      const list = byFolder.get(folderName)!
      if (!list.some((x) => x.url === url)) {
        list.push({
          id: `html-${Date.now()}-${list.length}`,
          title,
          url,
          badge: title.slice(0, 2).toUpperCase() || 'BM'
        })
      }
    }
  }

  for (const [folderName, items] of byFolder.entries()) {
    if (items.length === 0) continue
    const existing = existingFolders.find(
      (f) => f.spaceId === targetSpaceId && f.name.toLowerCase() === folderName.toLowerCase()
    )
    if (existing) {
      for (const it of items) {
        if (!existing.items.some((x) => x.url === it.url)) {
          existing.items.push(it)
          bookmarksImported++
        }
      }
    } else {
      const vis = pickFolderVisual(folderName)
      existingFolders.push({
        id: `fld-html-${Date.now()}-${foldersImported}`,
        name: folderName,
        spaceId: targetSpaceId,
        expanded: false,
        icon: vis.icon,
        color: vis.color,
        items
      })
      foldersImported++
      bookmarksImported += items.length
    }
  }

  return { foldersImported, bookmarksImported }
}

function decodeHtmlEntities (str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function pickFolderVisual (name: string): { icon: string; color: string } {
  const n = name.toLowerCase()
  if (n.includes('git') || n.includes('dev') || n.includes('code')) return { icon: 'git-branch', color: '#34D399' }
  if (n.includes('gpt') || n.includes('ai')) return { icon: 'sparkles', color: '#A78BFA' }
  if (n.includes('doc')) return { icon: 'file-text', color: '#60A5FA' }
  if (n.includes('drive') || n.includes('cloud')) return { icon: 'cloud', color: '#38BDF8' }
  if (n.includes('figma') || n.includes('design')) return { icon: 'palette', color: '#FB7185' }
  if (n.includes('social')) return { icon: 'message-circle', color: '#F472B6' }
  if (n.includes('util') || n.includes('tool')) return { icon: 'tool', color: '#FBBF24' }
  return { icon: 'folder', color: '#9396A2' }
}

function shortHost (rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '') || rawUrl
  } catch {
    return rawUrl
  }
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
          const existing = existingFolders.find(
            (f) => f.name.toLowerCase() === folderName.toLowerCase() && f.spaceId === targetSpaceId
          )
          if (existing) {
            for (const item of directUrls) {
              if (!existing.items.some((x) => x.url === item.url)) {
                existing.items.push(item)
                bookmarksImported++
              }
            }
          } else {
            const vis = pickFolderVisual(folderName)
            existingFolders.push({
              id: `fld-imp-${Date.now()}-${foldersImported}`,
              name: folderName,
              spaceId: targetSpaceId,
              expanded: false,
              icon: vis.icon,
              color: vis.color,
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

async function readFirefoxHistory (placesPath: string): Promise<HistoryEntry[]> {
  const tmpCopy = path.join(os.tmpdir(), `enteng-ff-hist-${Date.now()}.sqlite`)
  try {
    fs.copyFileSync(placesPath, tmpCopy)
    const query =
      "SELECT url, title, visit_count, last_visit_date FROM moz_places WHERE url LIKE 'http%' ORDER BY last_visit_date DESC LIMIT 2000;"
    const { stdout } = await execFileAsync('sqlite3', [tmpCopy, '-json', query], { maxBuffer: 10 * 1024 * 1024 })
    const rows = JSON.parse(stdout || '[]') as Array<{
      url: string
      title: string
      visit_count: number
      last_visit_date: number
    }>
    return rows.map((r) => ({
      url: r.url,
      title: r.title || r.url,
      visitCount: Number(r.visit_count) || 1,
      lastVisited: Math.max(0, Math.round(Number(r.last_visit_date) / 1000))
    }))
  } catch (err) {
    console.warn('[importer] firefox history failed:', err)
    return []
  } finally {
    try {
      fs.unlinkSync(tmpCopy)
    } catch {
      // ignore
    }
  }
}

async function readFirefoxBookmarks (
  placesPath: string,
  targetSpaceId: string,
  existingFolders: BookmarkFolder[]
): Promise<{ foldersImported: number; bookmarksImported: number }> {
  const tmpCopy = path.join(os.tmpdir(), `enteng-ff-bm-${Date.now()}.sqlite`)
  let foldersImported = 0
  let bookmarksImported = 0
  try {
    fs.copyFileSync(placesPath, tmpCopy)
    const query =
      "SELECT b.title AS title, p.url AS url, COALESCE(parent.title, 'Firefox') AS folder FROM moz_bookmarks b JOIN moz_places p ON b.fk = p.id LEFT JOIN moz_bookmarks parent ON b.parent = parent.id WHERE b.type = 1 AND p.url LIKE 'http%';"
    const { stdout } = await execFileAsync('sqlite3', [tmpCopy, '-json', query], { maxBuffer: 10 * 1024 * 1024 })
    const rows = JSON.parse(stdout || '[]') as Array<{ title: string; url: string; folder: string }>
    const byFolder = new Map<string, ShortcutItem[]>()
    for (const r of rows) {
      const fName = (r.folder || 'Firefox').trim() || 'Firefox'
      if (!byFolder.has(fName)) byFolder.set(fName, [])
      const list = byFolder.get(fName)!
      const title = (r.title || shortHost(r.url)).slice(0, 60)
      if (!list.some((x) => x.url === r.url)) {
        list.push({
          id: `ff-${Date.now()}-${list.length}`,
          title,
          url: r.url,
          badge: title.slice(0, 2).toUpperCase() || 'FF'
        })
      }
    }
    for (const [fName, items] of byFolder.entries()) {
      if (items.length === 0) continue
      const vis = pickFolderVisual(fName)
      const existing = existingFolders.find(
        (f) => f.spaceId === targetSpaceId && f.name.toLowerCase() === fName.toLowerCase()
      )
      if (existing) {
        for (const it of items) {
          if (!existing.items.some((x) => x.url === it.url)) {
            existing.items.push(it)
            bookmarksImported++
          }
        }
      } else {
        existingFolders.push({
          id: `fld-ff-${Date.now()}-${foldersImported}`,
          name: fName,
          spaceId: targetSpaceId,
          expanded: false,
          icon: vis.icon,
          color: vis.color,
          items
        })
        foldersImported++
        bookmarksImported += items.length
      }
    }
  } catch (err) {
    console.warn('[importer] firefox bookmarks failed:', err)
  } finally {
    try {
      fs.unlinkSync(tmpCopy)
    } catch {
      // ignore
    }
  }
  return { foldersImported, bookmarksImported }
}
