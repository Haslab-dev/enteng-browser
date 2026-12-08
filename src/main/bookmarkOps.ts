import { ShortcutItem, TabState, WorkspacePreset } from '../shared/types'
import { BrowserWindowController } from './browserTypes'
import { shortTitleFromURL } from './contentTools'

function unlinkDeletedSource (bm: BrowserWindowController, sourceId: string): void {
  bm.tabs = bm.tabs.filter((t) => {
    if (t.sourceId !== sourceId) return true
    if (t.sleeping && t.id !== bm.activeTabId && t.id !== bm.splitTabId) return false
    t.sourceId = undefined
    t.pinned = false
    t.pinnedUrl = undefined
    return true
  })
}

function insertFavoriteAt (favorites: ShortcutItem[], item: ShortcutItem, targetFavId?: string): void {
  if (targetFavId) {
    const targetIdx = favorites.findIndex((f) => f.id === targetFavId)
    if (targetIdx !== -1) {
      favorites.splice(targetIdx, 0, item)
      return
    }
  }
  favorites.push(item)
}

export function removeFavoriteById (bm: BrowserWindowController, favId: string): void {
  const favorites = bm.services.shared.favorites
  const idx = favorites.findIndex((f) => f.id === favId)
  if (idx === -1) return
  favorites.splice(idx, 1)
  bm.services.syncMgr.recordDeletion(favId)
  unlinkDeletedSource(bm, favId)
  bm.persistAndEmit()
}

export function removeBookmarkItem (bm: BrowserWindowController, folderId: string, itemId: string): void {
  const fld = bm.services.shared.folders.find((f) => f.id === folderId)
  if (!fld) return
  const idx = fld.items.findIndex((i) => i.id === itemId)
  if (idx === -1) return
  fld.items.splice(idx, 1)
  fld.updatedAt = Date.now()
  bm.services.syncMgr.recordDeletion(itemId)
  unlinkDeletedSource(bm, itemId)
  bm.persistAndEmit()
}

export function bookmarkActiveTab (bm: BrowserWindowController): void {
  const tab = bm.tabs.find((t) => t.id === bm.activeTabId)
  if (!tab || !tab.url) return
  const folders = bm.services.shared.folders
  let folder = folders.find((f) => f.spaceId === bm.activeSpaceId) || folders[0]
  if (!folder) {
    folder = {
      id: `fld-${Date.now()}`,
      name: 'Bookmarks',
      spaceId: bm.activeSpaceId,
      expanded: true,
      icon: 'folder',
      color: '#60A5FA',
      items: []
    }
    folders.push(folder)
  }
  if (!folder.items.some((i) => i.url === tab.url)) {
    const title = tab.title || shortTitleFromURL(tab.url)
    const item: ShortcutItem = {
      id: `bm-${Date.now()}`,
      title,
      url: tab.url,
      badge: title.slice(0, 2).toUpperCase(),
      favicon: tab.favicon || bm.services.faviconCache.getCachedDataUrl(tab.url),
      updatedAt: Date.now()
    }
    folder.items.push(item)
    folder.expanded = true
    folder.updatedAt = Date.now()
    bm.persistAndEmit()
    void bm.services.faviconCache.prefetchShortcuts([item], () => bm.persistAndEmit())
  }
}

export function moveTabToFavorites (bm: BrowserWindowController, tabId: string, targetFavId?: string): void {
  const tab = bm.tabs.find((t) => t.id === tabId)
  if (!tab || !tab.url) return
  const favorites = bm.services.shared.favorites
  const existingIdx = favorites.findIndex((f) => f.url === tab.url)
  if (existingIdx !== -1) {
    const [existing] = favorites.splice(existingIdx, 1)
    insertFavoriteAt(favorites, existing, targetFavId)
    if (!tab.sourceId) {
      tab.sourceId = existing.id
      tab.pinned = true
      tab.pinnedUrl = tab.url
    }
    bm.persistAndEmit()
    return
  }
  const title = tab.title || shortTitleFromURL(tab.url)
  const item: ShortcutItem = {
    id: `fav-${Date.now()}`,
    title: title.slice(0, 24),
    url: tab.url,
    badge: title.slice(0, 2).toUpperCase(),
    favicon: tab.favicon || bm.services.faviconCache.getCachedDataUrl(tab.url),
    updatedAt: Date.now()
  }
  insertFavoriteAt(favorites, item, targetFavId)
  if (!tab.sourceId) {
    tab.sourceId = item.id
    tab.pinned = true
    tab.pinnedUrl = tab.url
  }
  bm.persistAndEmit()
  void bm.services.faviconCache.prefetchShortcuts([item], () => bm.persistAndEmit())
}

export function moveBookmarkToFavorites (
  bm: BrowserWindowController,
  folderId: string,
  itemId: string,
  targetFavId?: string
): void {
  const fld = bm.services.shared.folders.find((f) => f.id === folderId)
  if (!fld) return
  const bmIdx = fld.items.findIndex((i) => i.id === itemId)
  if (bmIdx === -1) return
  const [item] = fld.items.splice(bmIdx, 1)
  fld.updatedAt = Date.now()
  item.updatedAt = Date.now()

  const favorites = bm.services.shared.favorites
  const existingIdx = favorites.findIndex((f) => f.url === item.url)
  if (existingIdx !== -1) {
    const [existing] = favorites.splice(existingIdx, 1)
    insertFavoriteAt(favorites, existing, targetFavId)
    for (const t of bm.tabs) {
      if (t.sourceId === item.id) t.sourceId = existing.id
    }
  } else {
    insertFavoriteAt(favorites, item, targetFavId)
    void bm.services.faviconCache.prefetchShortcuts([item], () => bm.persistAndEmit())
  }
  bm.persistAndEmit()
}

export function moveBookmarkToFolder (
  bm: BrowserWindowController,
  fromFolderId: string,
  itemId: string,
  toFolderId: string
): void {
  if (fromFolderId === toFolderId) return
  const folders = bm.services.shared.folders
  const fromFld = folders.find((f) => f.id === fromFolderId)
  const toFld = folders.find((f) => f.id === toFolderId)
  if (!fromFld || !toFld) return
  const idx = fromFld.items.findIndex((i) => i.id === itemId)
  if (idx === -1) return
  const [item] = fromFld.items.splice(idx, 1)
  fromFld.updatedAt = Date.now()
  item.updatedAt = Date.now()
  if (!toFld.items.some((i) => i.url === item.url)) toFld.items.push(item)
  toFld.expanded = true
  toFld.updatedAt = Date.now()
  bm.persistAndEmit()
}

export function saveWorkspacePreset (bm: BrowserWindowController, rawName: string): WorkspacePreset | null {
  const clean = rawName.trim()
  if (!clean) return null
  const spaceTabs = bm.tabs.filter((t) => t.spaceId === bm.activeSpaceId)
  if (spaceTabs.length === 0) return null
  const activeIdx = bm.activeTabId ? spaceTabs.findIndex((t) => t.id === bm.activeTabId) : -1
  const splitIdx = bm.splitTabId ? spaceTabs.findIndex((t) => t.id === bm.splitTabId) : -1
  const preset: WorkspacePreset = {
    id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    spaceId: bm.activeSpaceId,
    name: clean,
    tabs: spaceTabs.map((t) => ({ title: t.title, url: t.url, sourceId: t.sourceId, pinned: t.pinned })),
    ...(activeIdx >= 0 && splitIdx >= 0 && activeIdx !== splitIdx ? { splitPair: [activeIdx, splitIdx] } : {}),
    updatedAt: Date.now()
  }
  bm.services.shared.presets.push(preset)
  bm.persistAndEmit()
  return preset
}

export function loadWorkspacePreset (bm: BrowserWindowController, presetId: string): boolean {
  const preset = bm.services.shared.presets.find((p) => p.id === presetId)
  if (!preset || preset.tabs.length === 0) return false
  const spaces = bm.isPrivate ? [bm.services.shared.spaces[0]].filter(Boolean) : bm.services.shared.spaces
  const targetSpace = spaces.some((s) => s.id === preset.spaceId) ? preset.spaceId : bm.activeSpaceId
  bm.switchSpace(targetSpace)

  const loadedTabs: TabState[] = []
  for (const pt of preset.tabs) {
    let existing =
      (pt.sourceId
        ? bm.tabs.find((t) => t.spaceId === targetSpace && t.sourceId === pt.sourceId)
        : undefined) || bm.tabs.find((t) => t.spaceId === targetSpace && t.url === pt.url)
    if (!existing) {
      existing = bm.openTab(pt.url, false)
      if (pt.title) existing.title = pt.title
      if (pt.sourceId) existing.sourceId = pt.sourceId
      if (pt.pinned) {
        existing.pinned = true
        existing.pinnedUrl = pt.url
      }
    }
    loadedTabs.push(existing)
  }

  const primaryIdx = preset.splitPair ? preset.splitPair[0] : 0
  const splitIdx = preset.splitPair ? preset.splitPair[1] : -1
  const primaryTab = loadedTabs[primaryIdx] || loadedTabs[0]
  if (primaryTab) bm.activateTab(primaryTab.id)
  const splitTab = splitIdx >= 0 ? loadedTabs[splitIdx] : undefined
  if (splitTab && primaryTab && splitTab.id !== primaryTab.id) {
    bm.toggleSplitTab(splitTab.id)
  }
  return true
}
