import { AppStateSnapshot, TabState } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, escapeHTML, faviconForURL, showToast, syncOverlays, ui } from '../state'
import { bindFavoritesPreviewEvents, hideFavPreviewImmediate, renderFavoritesGrid, renderTopbarStrip } from './favorites'
import { closeHistoryView } from './overlays'
import { applySidebarWidth } from './sidebarResize'
import { openSavePresetModal } from './workspaceExtra'

const sidebarEl = $<HTMLElement>('sidebar')
const sidebarEdgeTriggerEl = $<HTMLElement>('sidebar-edge-trigger')
const topbarStripEl = $<HTMLElement>('topbar-strip')
const tbSpaceDotEl = $<HTMLElement>('tb-space-dot')
const tbSpaceNameEl = $<HTMLElement>('tb-space-name')
const spaceDotEl = $<HTMLElement>('space-dot')
const spaceNameEl = $<HTMLElement>('space-name')
const privatePillEl = $<HTMLElement>('private-pill')
const tbPrivatePillEl = $<HTMLElement>('tb-private-pill')
const foldersListEl = $<HTMLElement>('folders-list')
const tabsListEl = $<HTMLElement>('tabs-list')
const spaceSwitcherEl = $<HTMLElement>('space-switcher')
const splitDropzoneEl = $<HTMLElement>('split-dropzone')
const miniPlayerEl = $<HTMLElement>('mini-player')
const miniPlayerTitleEl = $<HTMLElement>('mini-player-title')
const miniPlayerMuteEl = $<HTMLButtonElement>('mini-player-mute')
const favPreviewEl = $<HTMLElement>('fav-preview')
const spacePopoverEl = $<HTMLElement>('space-popover')

export { hideFavPreviewImmediate }

/* ================= SIDEBAR AUTO-PEEK ================= */
export function openSidebarPeek (): void {
  if (!ui.state || ui.state.settings.tabLayout === 'topbar' || ui.state.settings.sidebarVisible) return
  if (ui.commandBarOpen || ui.settingsOpen || ui.historyOpen) return
  if (ui.sidebarHideTimer) {
    clearTimeout(ui.sidebarHideTimer)
    ui.sidebarHideTimer = null
  }
  if (!ui.sidebarPeeking) {
    ui.sidebarPeeking = true
    sidebarEl.classList.remove('hidden')
    sidebarEl.classList.add('peek-drawer')
    syncOverlays()
  }
}

export function closeSidebarPeekImmediate (): void {
  if (ui.sidebarHideTimer) {
    clearTimeout(ui.sidebarHideTimer)
    ui.sidebarHideTimer = null
  }
  if (!ui.sidebarPeeking) return
  ui.sidebarPeeking = false
  sidebarEl.classList.remove('peek-drawer')
  if (ui.state && !ui.state.settings.sidebarVisible && ui.state.settings.tabLayout !== 'topbar') {
    sidebarEl.classList.add('hidden')
  }
  hideFavPreviewImmediate()
  closeSpacePopover()
  syncOverlays()
}

function scheduleCloseSidebarPeek (): void {
  if (!ui.sidebarPeeking) return
  if (ui.sidebarHideTimer) clearTimeout(ui.sidebarHideTimer)
  ui.sidebarHideTimer = setTimeout(() => {
    if (ui.draggingTabId || ui.draggingFavId || ui.draggingBookmark || ui.favPreviewOpen || ui.spacePopoverOpen) return
    closeSidebarPeekImmediate()
  }, 220)
}

/* ================= SPACE POPOVER ================= */
export function closeSpacePopover (): void {
  if (!ui.spacePopoverOpen) return
  ui.spacePopoverOpen = false
  spacePopoverEl.classList.add('hidden')
  syncOverlays()
}

function toggleSpacePopover (anchorEl: HTMLElement): void {
  if (ui.spacePopoverOpen) {
    closeSpacePopover()
    return
  }
  const s = ui.state
  if (!s) return
  spacePopoverEl.innerHTML = ''
  for (const sp of s.spaces) {
    const item = document.createElement('button')
    item.className = `space-pop-item${sp.id === s.activeSpaceId ? ' active' : ''}`
    item.innerHTML = `
      <span class="dot" style="background:${escapeHTML(sp.accent)}"></span>
      <span style="flex:1">${escapeHTML(sp.name)}</span>
      ${sp.id === s.activeSpaceId ? tablerIcon('check', 13) : ''}
    `
    item.onclick = () => {
      closeSpacePopover()
      window.enteng.switchSpace(sp.id)
    }
    spacePopoverEl.appendChild(item)
  }

  const spacePresets = (s.presets || []).filter((p) => p.spaceId === s.activeSpaceId)
  const div = document.createElement('div')
  div.style.cssText = 'border-top:1px solid var(--border);margin:4px 0;padding-top:4px;'
  spacePopoverEl.appendChild(div)

  const savePresetBtn = document.createElement('button')
  savePresetBtn.className = 'space-pop-item'
  savePresetBtn.innerHTML = `${tablerIcon('plus', 13)}<span>Save Workspace Preset...</span>`
  savePresetBtn.onclick = () => {
    closeSpacePopover()
    openSavePresetModal()
  }
  spacePopoverEl.appendChild(savePresetBtn)

  for (const preset of spacePresets) {
    const pRow = document.createElement('div')
    pRow.style.cssText = 'display:flex;align-items:center;gap:4px;'
    const loadBtn = document.createElement('button')
    loadBtn.className = 'space-pop-item'
    loadBtn.style.flex = '1'
    loadBtn.innerHTML = `<span class="tab-title">${escapeHTML(preset.name)}</span><span class="sdesc">${preset.tabs.length}t</span>`
    loadBtn.onclick = () => {
      closeSpacePopover()
      window.enteng.loadPreset(preset.id)
    }
    const delBtn = document.createElement('button')
    delBtn.className = 'tab-mini-btn'
    delBtn.innerHTML = tablerIcon('x', 12)
    delBtn.title = 'Delete Preset'
    delBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.deletePreset(preset.id)
      closeSpacePopover()
    }
    pRow.append(loadBtn, delBtn)
    spacePopoverEl.appendChild(pRow)
  }

  const rect = anchorEl.getBoundingClientRect()
  spacePopoverEl.style.left = `${rect.left}px`
  spacePopoverEl.style.top = `${rect.bottom + 6}px`
  spacePopoverEl.classList.remove('hidden')
  ui.spacePopoverOpen = true
  syncOverlays()
}

function createTabAudioButton (tab: TabState): HTMLButtonElement | null {
  if (!tab.audible && !tab.muted) return null
  const btn = document.createElement('button')
  btn.className = `tab-audio-btn${tab.muted ? ' muted' : ''}`
  btn.innerHTML = tablerIcon(tab.muted ? 'volume-off' : 'volume', 13)
  btn.title = tab.muted ? 'Unmute tab' : 'Mute tab'
  btn.onclick = (e) => {
    e.stopPropagation()
    window.enteng.toggleMute(tab.id)
  }
  return btn
}

function renderFolders (s: AppStateSnapshot, onRenderSelf: (snap: AppStateSnapshot) => void): void {
  foldersListEl.innerHTML = ''
  for (const fld of s.folders.filter((f) => f.spaceId === s.activeSpaceId)) {
    const visibleItems = fld.expanded
      ? fld.items
      : fld.items.filter((bm) => {
          const lt = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
          return Boolean(lt && !lt.sleeping)
        })

    const container = document.createElement('div')
    container.className = `folder-group${fld.expanded || visibleItems.length > 0 ? ' expanded' : ''}`

    if (ui.renamingFolderId === fld.id) {
      const renameRow = document.createElement('div')
      renameRow.className = 'folder-hdr'
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.value = fld.name
      inp.style.cssText =
        'flex:1;min-width:0;height:22px;background:var(--surface);border:1px solid var(--accent);border-radius:5px;color:var(--text);padding:0 6px;font-size:12px;outline:none;'
      const commit = () => {
        const val = inp.value.trim()
        ui.renamingFolderId = null
        if (val && val !== fld.name) window.enteng.renameFolder(fld.id, val)
        else if (ui.state) onRenderSelf(ui.state)
      }
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') commit()
        else if (ev.key === 'Escape') {
          ui.renamingFolderId = null
          if (ui.state) onRenderSelf(ui.state)
        }
      }
      inp.onblur = () => commit()
      renameRow.appendChild(inp)
      container.appendChild(renameRow)
      setTimeout(() => {
        inp.focus()
        inp.select()
      }, 0)
    } else {
      const hdr = document.createElement('button')
      hdr.className = 'folder-hdr'
      const fIconSvg = tablerIcon(fld.icon || 'folder', 15)
      const fColor = fld.color || '#9396A2'
      hdr.innerHTML = `<span style="color:${escapeHTML(fColor)};display:flex">${fIconSvg}</span><span class="tab-title">${escapeHTML(fld.name)}</span><span class="folder-chevron">${tablerIcon('chevron-right', 12)}</span>`
      if (fld.expanded) {
        const chev = hdr.querySelector('.folder-chevron') as HTMLElement | null
        if (chev) chev.style.transform = 'rotate(90deg)'
      }
      hdr.onclick = () => window.enteng.toggleFolder(fld.id)
      hdr.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.openFolderContextMenu(fld.id)
      }
      hdr.ondragover = (e) => {
        if (ui.draggingTabId || (ui.draggingBookmark && ui.draggingBookmark.folderId !== fld.id)) {
          e.preventDefault()
          hdr.classList.add('drag-over')
        }
      }
      hdr.ondragleave = () => hdr.classList.remove('drag-over')
      hdr.ondrop = (e) => {
        e.preventDefault()
        hdr.classList.remove('drag-over')
        if (ui.draggingTabId) {
          window.enteng.moveTabToFolder(ui.draggingTabId, fld.id)
          ui.draggingTabId = null
        } else if (ui.draggingBookmark && ui.draggingBookmark.folderId !== fld.id) {
          window.enteng.moveBookmarkToFolder(ui.draggingBookmark.folderId, ui.draggingBookmark.itemId, fld.id)
          ui.draggingBookmark = null
        }
      }
      container.appendChild(hdr)
    }

    for (const bm of visibleItems) {
      const linkedTab = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
      const isBmActive = Boolean(linkedTab && linkedTab.id === s.activeTabId)
      const isLoaded = Boolean(linkedTab && !linkedTab.sleeping)

      const row = document.createElement('div')
      row.className = `bm-row${isBmActive ? ' active' : ''}`
      row.title = bm.url
      row.draggable = true
      row.ondragstart = (e) => {
        e.stopPropagation()
        ui.draggingBookmark = { folderId: fld.id, itemId: bm.id }
      }
      row.ondragend = () => {
        ui.draggingBookmark = null
        row.classList.remove('drop-before', 'drop-after')
      }
      row.ondragover = (e) => {
        if (ui.draggingBookmark && ui.draggingBookmark.folderId === fld.id && ui.draggingBookmark.itemId !== bm.id) {
          e.preventDefault()
          const rect = row.getBoundingClientRect()
          const after = e.clientY - rect.top > rect.height / 2
          row.classList.toggle('drop-before', !after)
          row.classList.toggle('drop-after', after)
        }
      }
      row.ondragleave = () => row.classList.remove('drop-before', 'drop-after')
      row.ondrop = (e) => {
        const wasAfter = row.classList.contains('drop-after')
        row.classList.remove('drop-before', 'drop-after')
        if (ui.draggingBookmark && ui.draggingBookmark.folderId === fld.id && ui.draggingBookmark.itemId !== bm.id) {
          e.preventDefault()
          e.stopPropagation()
          window.enteng.reorderBookmark(fld.id, ui.draggingBookmark.itemId, bm.id, wasAfter)
          ui.draggingBookmark = null
        }
      }

      const iconUrl = bm.favicon || faviconForURL(bm.url)
      row.innerHTML = `${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : ''}<span class="tab-title">${escapeHTML(bm.title)}</span>`

      if (isLoaded && linkedTab) {
        const audioBtn = createTabAudioButton(linkedTab)
        if (audioBtn) row.appendChild(audioBtn)
        const closeLinkBtn = document.createElement('button')
        closeLinkBtn.className = 'bm-close-btn'
        closeLinkBtn.innerHTML = tablerIcon('minus', 13)
        closeLinkBtn.title = 'Close active link'
        closeLinkBtn.onclick = (e) => {
          e.stopPropagation()
          window.enteng.unloadShortcut(linkedTab.id)
        }
        row.appendChild(closeLinkBtn)
      }

      row.onclick = () => {
        closeHistoryView()
        window.enteng.openShortcut(bm.id, bm.url, bm.title)
      }
      row.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.openSidebarContextMenu({ sourceId: bm.id, url: bm.url, title: bm.title })
      }
      container.appendChild(row)
    }
    foldersListEl.appendChild(container)
  }
}

function renderTodayTabs (s: AppStateSnapshot): void {
  tabsListEl.innerHTML = ''
  for (const tab of s.tabs.filter((t) => t.spaceId === s.activeSpaceId && !t.sourceId)) {
    const isSplit = tab.id === s.splitTabId
    const row = document.createElement('div')
    row.className = `tab-row${tab.id === s.activeTabId ? ' active' : ''}${isSplit ? ' split' : ''}${tab.sleeping ? ' sleeping' : ''}${tab.loading ? ' loading' : ''}${tab.crashed ? ' crashed' : ''}`
    row.draggable = true
    row.ondragstart = () => {
      ui.draggingTabId = tab.id
      if (s.activeTabId && s.activeTabId !== tab.id) {
        splitDropzoneEl.classList.remove('hidden')
        window.enteng.setOverlayOpen(true)
      }
    }
    row.ondragend = () => {
      ui.draggingTabId = null
      splitDropzoneEl.classList.add('hidden')
      syncOverlays()
    }
    row.ondragover = (e) => {
      if (ui.draggingTabId && ui.draggingTabId !== tab.id) e.preventDefault()
    }
    row.ondrop = (e) => {
      if (ui.draggingTabId && ui.draggingTabId !== tab.id) {
        e.preventDefault()
        window.enteng.reorderTab(ui.draggingTabId, tab.id)
        ui.draggingTabId = null
      }
    }
    row.onclick = () => {
      closeHistoryView()
      window.enteng.selectTab(tab.id)
    }
    row.oncontextmenu = (e) => {
      e.preventDefault()
      window.enteng.openSidebarContextMenu({ tabId: tab.id })
    }

    if (tab.favicon && !tab.sleeping) {
      const img = document.createElement('img')
      img.className = 'tab-favicon'
      img.src = tab.favicon
      row.appendChild(img)
    } else {
      const dot = document.createElement('span')
      dot.className = 'tab-dot'
      row.appendChild(dot)
    }

    if (tab.pinned) {
      const pinEl = document.createElement('span')
      pinEl.style.display = 'flex'
      pinEl.innerHTML = tablerIcon('pin', 12)
      row.appendChild(pinEl)
    }

    const title = document.createElement('span')
    title.className = 'tab-title'
    title.textContent = tab.title || tab.url
    row.appendChild(title)

    if (tab.sleeping) {
      const tag = document.createElement('span')
      tag.className = 'tab-tag'
      tag.textContent = 'zzz'
      row.appendChild(tag)
    } else if (tab.protectedReason) {
      const tag = document.createElement('span')
      tag.className = 'tab-tag protected'
      tag.textContent = tab.protectedReason
      row.appendChild(tag)
    }

    const audioBtn = createTabAudioButton(tab)
    if (audioBtn) row.appendChild(audioBtn)

    const actions = document.createElement('div')
    actions.className = 'tab-actions'

    if (tab.id !== s.activeTabId && s.activeTabId) {
      const splitBtn = document.createElement('button')
      splitBtn.className = 'tab-mini-btn'
      splitBtn.innerHTML = tablerIcon('layout-columns', 13)
      splitBtn.title = isSplit ? 'Close Split' : 'Split View'
      splitBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.toggleSplit(tab.id)
      }
      actions.appendChild(splitBtn)
    }

    if (!tab.sleeping && tab.id !== s.activeTabId && !isSplit) {
      const sleepBtn = document.createElement('button')
      sleepBtn.className = 'tab-mini-btn'
      sleepBtn.innerHTML = tablerIcon('moon', 13)
      sleepBtn.title = 'Sleep tab'
      sleepBtn.onclick = (e) => {
        e.stopPropagation()
        window.enteng.sleepTab(tab.id)
      }
      actions.appendChild(sleepBtn)
    }

    const closeBtn = document.createElement('button')
    closeBtn.className = 'tab-mini-btn'
    closeBtn.innerHTML = tablerIcon('x', 13)
    closeBtn.title = 'Close tab'
    closeBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.closeTab(tab.id)
    }
    actions.appendChild(closeBtn)

    row.appendChild(actions)
    tabsListEl.appendChild(row)
  }
}

// CR-001: cheap structural signature — skips the full sidebar DOM rebuild when
// an unrelated state push arrives (memory stats, downloads, permissions, other spaces).
let lastSidebarSig = ''
function sidebarSignature (s: AppStateSnapshot, isTopbarMode: boolean): string {
  const parts = [
    s.activeSpaceId || '',
    s.activeTabId || '',
    s.splitTabId || '',
    isTopbarMode ? 'T' : 'S',
    s.miniPlayerTab ? `${s.miniPlayerTab.id}${s.miniPlayerTab.muted ? 'm' : ''}` : '',
    ui.renamingFolderId || ''
  ]
  for (const f of s.favorites) parts.push(`${f.id}\u0001${f.title}\u0001${f.url}\u0001${f.favicon ? 1 : 0}`)
  for (const fld of s.folders) {
    if (fld.spaceId !== s.activeSpaceId) continue
    parts.push(`${fld.id}\u0001${fld.name}\u0001${fld.expanded ? 1 : 0}\u0001${fld.color || ''}\u0001${fld.icon || ''}`)
    for (const it of fld.items) parts.push(`${it.id}\u0001${it.title}\u0001${it.url}\u0001${it.favicon ? 1 : 0}`)
  }
  for (const t of s.tabs) {
    if (t.spaceId !== s.activeSpaceId) continue
    parts.push(
      `${t.id}\u0001${t.sourceId || ''}\u0001${t.title}\u0001${t.url}\u0001${t.loading ? 1 : 0}\u0001${t.sleeping ? 1 : 0}\u0001${t.audible ? 1 : 0}\u0001${t.muted ? 1 : 0}\u0001${t.pinned ? 1 : 0}\u0001${t.protectedReason || ''}\u0001${t.favicon ? 1 : 0}`
    )
  }
  return parts.join('\u0002')
}

export function renderSidebarAndSpaces (s: AppStateSnapshot, onRenderSelf: (snap: AppStateSnapshot) => void): void {
  const isTopbarMode = s.settings.tabLayout === 'topbar'
  const showSidebar = !isTopbarMode && s.settings.sidebarVisible
  const extendTint = s.settings.extendTint !== false
  const activeSpace = s.spaces.find((sp) => sp.id === s.activeSpaceId) || s.spaces[0]

  if (showSidebar || isTopbarMode) {
    ui.sidebarPeeking = false
    sidebarEl.classList.remove('peek-drawer')
  }
  sidebarEdgeTriggerEl.classList.toggle('hidden', showSidebar || isTopbarMode)
  sidebarEl.classList.toggle('hidden', !showSidebar && !ui.sidebarPeeking)
  sidebarEl.classList.toggle('peek-drawer', ui.sidebarPeeking && !showSidebar && !isTopbarMode)
  if (!showSidebar && !ui.sidebarPeeking) hideFavPreviewImmediate()
  topbarStripEl.classList.toggle('hidden', !isTopbarMode)
  $<HTMLElement>('main').classList.toggle('no-sidebar', !showSidebar)

  $<HTMLElement>('app').classList.toggle('is-private', Boolean(s.isPrivate))
  privatePillEl.classList.toggle('hidden', !s.isPrivate)
  tbPrivatePillEl.classList.toggle('hidden', !s.isPrivate)
  if (activeSpace) {
    spaceDotEl.style.background = activeSpace.accent
    spaceNameEl.textContent = activeSpace.name
    tbSpaceDotEl.style.background = activeSpace.accent
    tbSpaceNameEl.textContent = activeSpace.name
    $<HTMLElement>('empty-space-dot').style.background = activeSpace.accent
    $<HTMLElement>('empty-space-label').textContent = s.isPrivate
      ? 'Private Session · No History Saved'
      : `${activeSpace.name} Space`
    // CR-2026.12-PLATFORM-01 WS-01b: resolve the tint against the ACTIVE palette.
    // A raw hex here was baked from a dark base, so Light Mode kept a near-black
    // slab behind a light UI. CSS values keep it theme-aware at every repaint.
    const tint = s.isPrivate
      ? 'var(--private-sidebar-bg)'
      : extendTint
        ? `color-mix(in srgb, ${activeSpace.accent} 8.5%, var(--sidebar-bg))`
        : 'var(--sidebar-bg)'
    document.documentElement.style.setProperty('--sidebar-tint', tint)
    // CR-001: Arc-style whole-window immersion — wash the canvas region too.
    // Resolved against the ACTIVE palette for the same reason as --sidebar-tint:
    // a raw rgba() baked from a dark base would stay dark in Light Mode.
    const mainTint = s.isPrivate
      ? 'color-mix(in srgb, #583caa 10%, var(--bg))'
      : extendTint
        ? `color-mix(in srgb, ${activeSpace.accent} 4.5%, var(--bg))`
        : 'transparent'
    document.documentElement.style.setProperty('--main-tint', mainTint)
    applySidebarWidth(s.settings.sidebarWidth)
  }

  const sig = sidebarSignature(s, isTopbarMode)
  if (sig !== lastSidebarSig) {
    lastSidebarSig = sig
    renderFavoritesGrid(s)
    if (isTopbarMode) renderTopbarStrip(s)
    renderFolders(s, onRenderSelf)
    renderTodayTabs(s)
  }

  if (s.miniPlayerTab) {
    const mp = s.miniPlayerTab
    miniPlayerEl.classList.remove('hidden')
    miniPlayerTitleEl.textContent = mp.title || mp.url
    miniPlayerMuteEl.innerHTML = tablerIcon(mp.muted ? 'volume-off' : 'volume', 13)
    $<HTMLElement>('mini-player-jump').onclick = () => {
      closeHistoryView()
      window.enteng.selectTab(mp.id)
    }
    miniPlayerMuteEl.onclick = () => window.enteng.toggleMute(mp.id)
  } else {
    miniPlayerEl.classList.add('hidden')
  }

  spaceSwitcherEl.innerHTML = ''
  for (const sp of s.spaces) {
    const btn = document.createElement('button')
    btn.className = `space-dot-btn${sp.id === s.activeSpaceId ? ' active' : ''}`
    btn.title = sp.name
    btn.onclick = () => window.enteng.switchSpace(sp.id)
    spaceSwitcherEl.appendChild(btn)
  }
}

export function bindSidebarEvents (openCommandBar: () => void): void {
  sidebarEdgeTriggerEl.addEventListener('mouseenter', () => openSidebarPeek())
  sidebarEl.addEventListener('mouseenter', () => {
    if (ui.sidebarHideTimer) {
      clearTimeout(ui.sidebarHideTimer)
      ui.sidebarHideTimer = null
    }
  })
  window.addEventListener(
    'mousemove',
    (e) => {
      if (!ui.sidebarPeeking) return
      const target = e.target as Node | null
      const inside =
        Boolean(target && sidebarEl.contains(target)) ||
        Boolean(target && favPreviewEl.contains(target)) ||
        Boolean(target && spacePopoverEl.contains(target))
      if (e.clientX <= 264 || inside) {
        if (ui.sidebarHideTimer) {
          clearTimeout(ui.sidebarHideTimer)
          ui.sidebarHideTimer = null
        }
      } else {
        scheduleCloseSidebarPeek()
      }
    },
    { passive: true }
  )

  bindFavoritesPreviewEvents()

  $('space-badge').onclick = () => toggleSpacePopover($('space-badge'))
  $('tb-space-badge').onclick = () => toggleSpacePopover($('tb-space-badge'))

  splitDropzoneEl.ondragover = (e) => {
    if (ui.draggingTabId) e.preventDefault()
  }
  splitDropzoneEl.ondrop = (e) => {
    e.preventDefault()
    splitDropzoneEl.classList.add('hidden')
    if (ui.draggingTabId) {
      window.enteng.toggleSplit(ui.draggingTabId)
      ui.draggingTabId = null
    }
    syncOverlays()
  }

  $('btn-sidebar').onclick = () => window.enteng.toggleSidebar()
  $('btn-sleep-all').onclick = () => {
    window.enteng.sleepAllIdle()
    showToast('Slept idle tabs')
  }
  $('btn-new-tab').onclick = () => openCommandBar()
  $('tb-new-tab').onclick = () => openCommandBar()
}
