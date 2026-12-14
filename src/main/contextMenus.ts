import { clipboard, Menu, MenuItemConstructorOptions, WebContents } from 'electron'
import { ShortcutItem } from '../shared/types'
import { BrowserWindowController, SidebarContextMenuOpts } from './browserTypes'
import { shortTitleFromURL } from './contentTools'

export function attachPageContextMenu (bm: BrowserWindowController, wc: WebContents): void {
  wc.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = []

    if (params.linkURL) {
      template.push(
        { label: 'Open Link in New Tab', click: () => bm.openTab(params.linkURL, true) },
        { label: 'Open Link in Peek', click: () => bm.openPeek(params.linkURL) },
        { label: 'Copy Link Address', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' }
      )
    }

    if (params.mediaType === 'image') {
      template.push(
        ...(params.srcURL
          ? [{ label: 'Save Image As...', click: () => wc.downloadURL(params.srcURL) }]
          : []),
        { label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) },
        ...(params.srcURL
          ? [{ label: 'Copy Image Address', click: () => clipboard.writeText(params.srcURL) }]
          : []),
        { type: 'separator' as const }
      )
    }

    const sel = params.selectionText?.trim()
    if (params.isEditable) {
      template.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' })
    } else if (sel) {
      const shortSel = sel.length > 28 ? `${sel.slice(0, 28)}…` : sel
      const searchBase = bm.services.shared.settings.searchEngineUrl || 'https://www.google.com/search?q='
      const engineName = searchBase.includes('duckduckgo')
        ? 'DuckDuckGo'
        : searchBase.includes('kagi')
          ? 'Kagi'
          : searchBase.includes('bing')
            ? 'Bing'
            : 'Google'
      template.push(
        { role: 'copy' },
        {
          label: `Search ${engineName} for "${shortSel}"`,
          click: () => bm.openTab(`${searchBase}${encodeURIComponent(sel)}`, true)
        },
        { type: 'separator' }
      )
    }

    template.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { label: 'Hard Reload (Bypass Cache)', click: () => wc.reloadIgnoringCache() },
      { type: 'separator' },
      {
        label: 'View Page Source',
        enabled: !wc.getURL().startsWith('view-source:'),
        click: () => bm.openTab(`view-source:${wc.getURL()}`, true)
      },
      { label: 'Inspect Element', click: () => wc.inspectElement(params.x, params.y) }
    )

    Menu.buildFromTemplate(template).popup()
  })
}

export function buildAndShowSidebarContextMenu (bm: BrowserWindowController, opts: SidebarContextMenuOpts): void {
  const shared = bm.services.shared
  const tab = opts.tabId
    ? bm.tabs.find((t) => t.id === opts.tabId)
    : opts.sourceId
      ? bm.tabs.find((t) => t.spaceId === bm.activeSpaceId && t.sourceId === opts.sourceId)
      : undefined

  const targetUrl = tab?.url || opts.url || ''
  const spaceFolders = shared.folders.filter((f) => f.spaceId === bm.activeSpaceId)
  const template: MenuItemConstructorOptions[] = []

  if (tab && bm.activeTabId && tab.id !== bm.activeTabId) {
    template.push({
      label: bm.splitTabId === tab.id ? 'Close Split' : 'Open as Split',
      click: () => bm.toggleSplitTab(tab.id)
    })
  } else if (opts.sourceId && targetUrl && bm.activeTabId) {
    template.push({
      label: 'Open as Split',
      click: () => {
        const opened = bm.openPinnedShortcut(opts.sourceId!, targetUrl, opts.title)
        if (opened.id !== bm.activeTabId) bm.toggleSplitTab(opened.id)
      }
    })
  }

  if (targetUrl) {
    template.push({ label: 'Duplicate', click: () => bm.openTab(targetUrl, true) })
  }

  if (spaceFolders.length > 0 && targetUrl) {
    template.push(
      { type: 'separator' },
      {
        label: 'Move to Folder',
        submenu: spaceFolders.map((fld) => ({
          label: fld.name,
          click: () => {
            const url = tab?.url || targetUrl
            const title = tab?.title || opts.title || shortTitleFromURL(url)
            if (!fld.items.some((i) => i.url === url)) {
              const item: ShortcutItem = {
                id: `bm-${Date.now()}`,
                title,
                url,
                badge: title.slice(0, 2).toUpperCase(),
                favicon: tab?.favicon || bm.services.faviconCache.getCachedDataUrl(url)
              }
              fld.items.push(item)
              fld.expanded = true
              bm.persistAndEmit()
            }
          }
        }))
      }
    )
  }

  const isFavorite = opts.sourceId ? shared.favorites.some((f) => f.id === opts.sourceId) : false
  const ownerFolder = opts.sourceId
    ? shared.folders.find((f) => f.items.some((i) => i.id === opts.sourceId))
    : undefined

  if (targetUrl) {
    if (isFavorite && opts.sourceId) {
      template.push({ label: 'Remove from Favorites', click: () => bm.removeFavoriteById(opts.sourceId!) })
    } else {
      template.push({
        label: ownerFolder ? 'Move to Favorites' : 'Add to Favorites',
        click: () => {
          if (ownerFolder && opts.sourceId) {
            bm.moveBookmarkToFavorites(ownerFolder.id, opts.sourceId)
          } else if (tab) {
            bm.moveTabToFavorites(tab.id)
          } else if (!shared.favorites.some((f) => f.url === targetUrl)) {
            const title = (opts.title || shortTitleFromURL(targetUrl)).slice(0, 24)
            shared.favorites.push({
              id: `fav-${Date.now()}`,
              title,
              url: targetUrl,
              badge: title.slice(0, 2).toUpperCase(),
              favicon: bm.services.faviconCache.getCachedDataUrl(targetUrl)
            })
            bm.persistAndEmit()
          }
        }
      })
    }

    if (ownerFolder && opts.sourceId) {
      template.push({
        label: `Remove from "${ownerFolder.name}"`,
        click: () => bm.removeBookmarkItem(ownerFolder.id, opts.sourceId!)
      })
    }

    template.push(
      { type: 'separator' },
      {
        label: 'Copy Link',
        accelerator: 'CmdOrCtrl+Shift+C',
        click: () => {
          clipboard.writeText(targetUrl)
          bm.sendToast('URL copied to clipboard')
        }
      }
    )
  }

  if (tab && tab.pinned && tab.pinnedUrl) {
    template.push({
      label: 'Reset to Pinned URL',
      click: () => {
        tab.url = tab.pinnedUrl!
        const view = bm.views.get(tab.id)
        if (view && !view.webContents.isDestroyed()) {
          void view.webContents.loadURL(tab.pinnedUrl!)
        }
        bm.persistAndEmit()
      }
    })
  }

  if (tab && !tab.sleeping) {
    template.push({
      label: tab.muted ? 'Unmute Site' : 'Mute Site',
      click: () => {
        tab.muted = !tab.muted
        const view = bm.views.get(tab.id)
        if (view && !view.webContents.isDestroyed()) view.webContents.setAudioMuted(tab.muted)
        bm.persistAndEmit()
      }
    })
    if (tab.id !== bm.activeTabId) {
      template.push({ label: 'Sleep Tab', click: () => bm.sleepTab(tab.id) })
    }
  }

  if (tab) {
    template.push(
      { type: 'separator' },
      { label: tab.sourceId ? 'Close Active Tab' : 'Close', accelerator: 'CmdOrCtrl+W', click: () => bm.closeTab(tab.id) }
    )
  }

  if (template.length > 0) Menu.buildFromTemplate(template).popup()
}

export function buildAndShowFolderContextMenu (bm: BrowserWindowController, folderId: string): void {
  const shared = bm.services.shared
  const fld = shared.folders.find((f) => f.id === folderId)
  if (!fld) return

  const colors = [
    { label: 'Default (Gray)', hex: '#9396A2' },
    { label: 'Emerald', hex: '#34D399' },
    { label: 'Blue', hex: '#60A5FA' },
    { label: 'Purple', hex: '#A78BFA' },
    { label: 'Amber', hex: '#FBBF24' },
    { label: 'Pink', hex: '#F472B6' },
    { label: 'Rose', hex: '#FB7185' },
    { label: 'Orange', hex: '#FB923C' }
  ]
  const icons = [
    { label: 'Folder', key: 'folder' },
    { label: 'Git / Code', key: 'git-branch' },
    { label: 'AI / Sparkles', key: 'sparkles' },
    { label: 'Docs', key: 'file-text' },
    { label: 'Cloud', key: 'cloud' },
    { label: 'Design', key: 'palette' },
    { label: 'Chat', key: 'message-circle' },
    { label: 'Tools', key: 'tool' }
  ]

  const spaces = bm.isPrivate ? [] : shared.spaces
  const template: MenuItemConstructorOptions[] = [
    { label: 'Rename...', click: () => bm.sendShortcut('shortcut:renameFolder', fld.id) },
    {
      label: 'Color Accent',
      submenu: colors.map((c) => ({
        label: c.label,
        type: 'radio',
        checked: (fld.color || '#9396A2').toLowerCase() === c.hex.toLowerCase(),
        click: () => {
          fld.color = c.hex
          fld.updatedAt = Date.now()
          bm.persistAndEmit()
        }
      }))
    },
    {
      label: 'Change Icon...',
      submenu: icons.map((ic) => ({
        label: ic.label,
        type: 'radio',
        checked: (fld.icon || 'folder') === ic.key,
        click: () => {
          fld.icon = ic.key
          fld.updatedAt = Date.now()
          bm.persistAndEmit()
        }
      }))
    },
    { type: 'separator' },
    {
      label: 'New Tab in Folder',
      click: () => {
        bm.openTab('https://www.google.com', true)
        fld.expanded = true
        bm.persistAndEmit()
      }
    },
    {
      label: 'Duplicate Folder',
      click: () => {
        shared.folders.push({
          id: `fld-${Date.now()}`,
          name: `${fld.name} Copy`,
          spaceId: fld.spaceId,
          expanded: fld.expanded,
          icon: fld.icon,
          color: fld.color,
          items: fld.items.map((it) => ({ ...it, id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }))
        })
        bm.persistAndEmit()
      }
    },
    ...(spaces.length > 0
      ? [
          {
            label: 'Move to Space',
            submenu: spaces.map((sp) => ({
              label: sp.name,
              type: 'radio' as const,
              checked: fld.spaceId === sp.id,
              click: () => {
                fld.spaceId = sp.id
                bm.persistAndEmit()
              }
            }))
          }
        ]
      : []),
    { type: 'separator' },
    {
      label: 'Copy All Links',
      enabled: fld.items.length > 0,
      click: () => {
        clipboard.writeText(fld.items.map((i) => i.url).join('\n'))
        bm.sendToast(`Copied ${fld.items.length} link(s)`)
      }
    },
    { type: 'separator' },
    {
      label: 'Delete Folder',
      click: () => {
        const idx = shared.folders.findIndex((f) => f.id === fld.id)
        if (idx !== -1) {
          shared.folders.splice(idx, 1)
          bm.services.syncMgr.recordDeletion(fld.id)
          bm.persistAndEmit()
        }
      }
    }
  ]

  Menu.buildFromTemplate(template).popup()
}
