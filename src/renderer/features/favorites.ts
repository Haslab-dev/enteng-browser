import { AppStateSnapshot, ShortcutItem } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, displayHostFromUrl, escapeHTML, faviconForURL, showToast, syncOverlays, ui } from '../state'
import { closeHistoryView } from './overlays'

const favoritesGridEl = $<HTMLElement>('favorites-grid')
const emptyQuickFavsEl = $<HTMLElement>('empty-quick-favs')
const tbFavoritesRowEl = $<HTMLElement>('tb-favorites-row')
const tbTabsRowEl = $<HTMLElement>('tb-tabs-row')

const favPreviewEl = $<HTMLElement>('fav-preview')
const fpTitleEl = $<HTMLElement>('fp-title')
const fpHostEl = $<HTMLElement>('fp-host')
const fpResetBtn = $<HTMLButtonElement>('fp-reset')
const fpBookmarkBtn = $<HTMLButtonElement>('fp-bookmark')
const fpSplitBtn = $<HTMLButtonElement>('fp-split')
const fpSleepBtn = $<HTMLButtonElement>('fp-sleep')
const fpRemoveBtn = $<HTMLButtonElement>('fp-remove')

export function hideFavPreviewImmediate (): void {
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  ui.favPreviewOpen = false
  ui.previewFav = null
  favPreviewEl.classList.add('hidden')
  syncOverlays()
}

function scheduleHideFavPreview (): void {
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  ui.favHideTimer = setTimeout(() => {
    ui.favPreviewOpen = false
    ui.previewFav = null
    favPreviewEl.classList.add('hidden')
    syncOverlays()
  }, 180)
}

function scheduleShowFavPreview (fav: ShortcutItem, anchorEl: HTMLElement): void {
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  ui.favShowTimer = setTimeout(() => {
    if (ui.commandBarOpen || ui.settingsOpen || ui.draggingFavId || ui.draggingTabId) return
    ui.previewFav = fav
    const linkedTab = ui.state?.tabs.find((t) => t.spaceId === ui.state?.activeSpaceId && t.sourceId === fav.id)
    const isLoaded = Boolean(linkedTab && !linkedTab.sleeping)

    fpTitleEl.textContent = linkedTab?.title || fav.title
    fpHostEl.textContent = displayHostFromUrl(linkedTab?.url || fav.url)
    fpSleepBtn.disabled = !isLoaded
    fpSleepBtn.style.opacity = isLoaded ? '1' : '0.35'
    fpSleepBtn.title = isLoaded ? 'Sleep / Unload' : 'Not loaded'

    const rect = anchorEl.getBoundingClientRect()
    favPreviewEl.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 230))}px`
    favPreviewEl.style.top = `${Math.min(window.innerHeight - 130, rect.bottom + 8)}px`
    favPreviewEl.classList.remove('hidden')
    ui.favPreviewOpen = true
    syncOverlays()
  }, 280)
}

export function renderFavoritesGrid (s: AppStateSnapshot): void {
  favoritesGridEl.innerHTML = ''
  favoritesGridEl.ondragover = (e) => {
    if (ui.draggingTabId || ui.draggingBookmark) {
      e.preventDefault()
      favoritesGridEl.classList.add('drag-over')
    }
  }
  favoritesGridEl.ondragleave = () => favoritesGridEl.classList.remove('drag-over')
  favoritesGridEl.ondrop = (e) => {
    e.preventDefault()
    favoritesGridEl.classList.remove('drag-over')
    if (ui.draggingTabId) {
      window.enteng.moveTabToFavorites(ui.draggingTabId)
      ui.draggingTabId = null
      showToast('Moved to Favorites')
    } else if (ui.draggingBookmark) {
      window.enteng.moveBookmarkToFavorites(ui.draggingBookmark.folderId, ui.draggingBookmark.itemId)
      ui.draggingBookmark = null
      showToast('Moved to Favorites')
    }
  }

  // Post-merge fix: with no favorites the grid collapsed to nothing, leaving the
  // sidebar looking empty right under the New Tab row. Show an affordance instead.
  if (s.favorites.length === 0) {
    const hint = document.createElement('div')
    hint.className = 'fav-empty-hint'
    hint.innerHTML =
      '<span class="fav-empty-plus" aria-hidden="true">+</span>' +
      '<span>Drag a tab here to pin it</span>'
    favoritesGridEl.appendChild(hint)
  }

  for (const fav of s.favorites) {
    const linkedTab = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === fav.id)
    const isFavActive = Boolean(linkedTab && linkedTab.id === s.activeTabId)
    const isLoaded = Boolean(linkedTab && !linkedTab.sleeping)
    const tile = document.createElement('button')
    tile.className = `fav-tile${isFavActive ? ' active' : ''}${isLoaded ? ' loaded' : ''}`
    tile.title = fav.title
    tile.draggable = true
    tile.ondragstart = () => {
      ui.draggingFavId = fav.id
      hideFavPreviewImmediate()
    }
    tile.ondragend = () => {
      ui.draggingFavId = null
      tile.classList.remove('drag-over')
    }
    tile.ondragover = (e) => {
      if ((ui.draggingFavId && ui.draggingFavId !== fav.id) || ui.draggingTabId || ui.draggingBookmark) {
        e.preventDefault()
        tile.classList.add('drag-over')
      }
    }
    tile.ondragleave = () => tile.classList.remove('drag-over')
    tile.ondrop = (e) => {
      tile.classList.remove('drag-over')
      if (ui.draggingFavId && ui.draggingFavId !== fav.id) {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.reorderFavorite(ui.draggingFavId, fav.id)
        ui.draggingFavId = null
      } else if (ui.draggingTabId) {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.moveTabToFavorites(ui.draggingTabId, fav.id)
        ui.draggingTabId = null
        favoritesGridEl.classList.remove('drag-over')
        showToast('Moved to Favorites')
      } else if (ui.draggingBookmark) {
        e.preventDefault()
        e.stopPropagation()
        window.enteng.moveBookmarkToFavorites(ui.draggingBookmark.folderId, ui.draggingBookmark.itemId, fav.id)
        ui.draggingBookmark = null
        favoritesGridEl.classList.remove('drag-over')
        showToast('Moved to Favorites')
      }
    }
    tile.onmouseenter = () => scheduleShowFavPreview(fav, tile)
    tile.onmouseleave = () => scheduleHideFavPreview()

    const iconUrl = fav.favicon || faviconForURL(fav.url)
    if (iconUrl) {
      const img = document.createElement('img')
      img.className = 'fav-icon'
      img.src = iconUrl
      img.onerror = () => {
        tile.innerHTML = `<span class="fav-badge">${escapeHTML(fav.badge)}</span>`
      }
      tile.appendChild(img)
    } else {
      tile.innerHTML = `<span class="fav-badge">${escapeHTML(fav.badge)}</span>`
    }
    tile.onclick = () => {
      closeHistoryView()
      hideFavPreviewImmediate()
      window.enteng.openShortcut(fav.id, fav.url, fav.title)
    }
    tile.oncontextmenu = (e) => {
      e.preventDefault()
      e.stopPropagation()
      hideFavPreviewImmediate()
      window.enteng.openSidebarContextMenu({ sourceId: fav.id, url: fav.url, title: fav.title })
    }
    favoritesGridEl.appendChild(tile)
  }

  emptyQuickFavsEl.innerHTML = ''
  for (const fav of s.favorites.slice(0, 6)) {
    const chip = document.createElement('button')
    chip.className = 'empty-fav-chip'
    const iconUrl = fav.favicon || faviconForURL(fav.url)
    chip.innerHTML = `${iconUrl ? `<img src="${iconUrl}" alt="" />` : ''}<span>${escapeHTML(fav.title)}</span>`
    chip.onclick = () => {
      closeHistoryView()
      window.enteng.openShortcut(fav.id, fav.url, fav.title)
    }
    emptyQuickFavsEl.appendChild(chip)
  }
}

export function renderTopbarStrip (s: AppStateSnapshot): void {
  tbFavoritesRowEl.innerHTML = ''
  for (const fav of s.favorites.slice(0, 6)) {
    const linkedTab = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === fav.id)
    const isFavActive = Boolean(linkedTab && linkedTab.id === s.activeTabId)
    const btn = document.createElement('button')
    btn.className = `tb-fav-mini${isFavActive ? ' active' : ''}`
    btn.title = fav.title
    const iconUrl = fav.favicon || faviconForURL(fav.url)
    btn.innerHTML = iconUrl ? `<img src="${iconUrl}" alt="" />` : `<span class="fav-badge">${escapeHTML(fav.badge)}</span>`
    btn.onclick = () => {
      closeHistoryView()
      window.enteng.openShortcut(fav.id, fav.url, fav.title)
    }
    tbFavoritesRowEl.appendChild(btn)
  }

  tbTabsRowEl.innerHTML = ''
  for (const tab of s.tabs.filter((t) => t.spaceId === s.activeSpaceId && !t.sourceId)) {
    const pill = document.createElement('button')
    pill.className = `tb-tab-pill${tab.id === s.activeTabId ? ' active' : ''}`
    const iconHtml =
      tab.favicon && !tab.sleeping ? `<img class="tab-favicon" src="${tab.favicon}" alt="" />` : '<span class="tab-dot"></span>'
    pill.innerHTML = `${iconHtml}<span class="tab-title">${escapeHTML(tab.title || tab.url)}</span>`
    const closeBtn = document.createElement('button')
    closeBtn.className = 'tb-pill-close'
    closeBtn.innerHTML = tablerIcon('x', 12)
    closeBtn.onclick = (e) => {
      e.stopPropagation()
      window.enteng.closeTab(tab.id)
    }
    pill.appendChild(closeBtn)
    pill.onclick = () => {
      closeHistoryView()
      window.enteng.selectTab(tab.id)
    }
    tbTabsRowEl.appendChild(pill)
  }
}

export function bindFavoritesPreviewEvents (): void {
  favPreviewEl.onmouseenter = () => {
    if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  }
  favPreviewEl.onmouseleave = () => scheduleHideFavPreview()

  fpResetBtn.onclick = () => {
    if (!ui.previewFav) return
    const fav = ui.previewFav
    const linkedTab = ui.state?.tabs.find((t) => t.spaceId === ui.state?.activeSpaceId && t.sourceId === fav.id)
    hideFavPreviewImmediate()
    closeHistoryView()
    if (linkedTab && !linkedTab.sleeping) {
      window.enteng.selectTab(linkedTab.id)
      window.enteng.navigate(fav.url, linkedTab.id)
    } else {
      window.enteng.openShortcut(fav.id, fav.url, fav.title)
    }
  }
  fpBookmarkBtn.onclick = () => {
    if (!ui.previewFav) return
    void navigator.clipboard.writeText(ui.previewFav.url)
    hideFavPreviewImmediate()
    showToast('Link copied to clipboard')
  }
  fpSplitBtn.onclick = () => {
    if (!ui.previewFav) return
    const fav = ui.previewFav
    hideFavPreviewImmediate()
    closeHistoryView()
    window.enteng.openShortcutInSplit(fav.id, fav.url, fav.title)
  }
  fpSleepBtn.onclick = () => {
    if (!ui.previewFav) return
    const linkedTab = ui.state?.tabs.find((t) => t.spaceId === ui.state?.activeSpaceId && t.sourceId === ui.previewFav?.id)
    hideFavPreviewImmediate()
    if (linkedTab && !linkedTab.sleeping) {
      window.enteng.unloadShortcut(linkedTab.id)
      showToast('Tab slept')
    }
  }
  fpRemoveBtn.onclick = () => {
    if (!ui.previewFav) return
    const favId = ui.previewFav.id
    hideFavPreviewImmediate()
    window.enteng.removeFavorite(favId)
    showToast('Removed from Favorites')
  }
}
