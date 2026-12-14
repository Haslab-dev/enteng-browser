import { createEffect, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { ShortcutItem } from '../../shared/types'
import { closeHistoryView } from './Overlays'
import { displayHostFromUrl, faviconForURL, showToast, syncOverlays, ui } from '../state'
import { activateOnKey } from './a11y'
import { Icon } from './Icon'
import { appState } from './store'

const [favPreviewState, setFavPreviewState] = createSignal<{
  fav: ShortcutItem
  left: number
  top: number
} | null>(null)
const [gridDragOver, setGridDragOver] = createSignal(false)

export function hideFavPreviewImmediate (): void {
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  ui.favPreviewOpen = false
  ui.previewFav = null
  setFavPreviewState(null)
  syncOverlays()
}

function scheduleHideFavPreview (): void {
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  ui.favHideTimer = setTimeout(() => {
    ui.favPreviewOpen = false
    ui.previewFav = null
    setFavPreviewState(null)
    syncOverlays()
  }, 180)
}

function scheduleShowFavPreview (fav: ShortcutItem, anchorEl: HTMLElement): void {
  if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  if (ui.favShowTimer) clearTimeout(ui.favShowTimer)
  ui.favShowTimer = setTimeout(() => {
    if (ui.commandBarOpen || ui.settingsOpen || ui.draggingFavId || ui.draggingTabId) return
    ui.previewFav = fav
    const rect = anchorEl.getBoundingClientRect()
    setFavPreviewState({
      fav,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 230)),
      top: Math.min(window.innerHeight - 130, rect.bottom + 8)
    })
    ui.favPreviewOpen = true
    syncOverlays()
  }, 750)
}

function FavoriteTile (props: { fav: ShortcutItem }) {
  const [dragOver, setDragOver] = createSignal(false)
  const [imgFailed, setImgFailed] = createSignal(false)
  let tileRef!: HTMLButtonElement

  const linkedTab = () => {
    const s = appState()
    return s?.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === props.fav.id)
  }
  const isFavActive = () => {
    const t = linkedTab()
    return Boolean(t && t.id === appState()?.activeTabId)
  }
  const isLoaded = () => {
    const t = linkedTab()
    return Boolean(t && !t.sleeping)
  }
  const iconUrl = () => (imgFailed() ? null : props.fav.favicon || faviconForURL(props.fav.url))

  return (
    <button
      ref={tileRef}
      class={`fav-tile${isFavActive() ? ' active' : ''}${isLoaded() ? ' loaded' : ''}${dragOver() ? ' drag-over' : ''}`}
      title={props.fav.title}
      draggable={true}
      onDragStart={() => {
        ui.draggingFavId = props.fav.id
        hideFavPreviewImmediate()
      }}
      onDragEnd={() => {
        ui.draggingFavId = null
        setDragOver(false)
      }}
      onDragOver={(e) => {
        if ((ui.draggingFavId && ui.draggingFavId !== props.fav.id) || ui.draggingTabId || ui.draggingBookmark) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false)
        if (ui.draggingFavId && ui.draggingFavId !== props.fav.id) {
          e.preventDefault()
          e.stopPropagation()
          window.enteng.reorderFavorite(ui.draggingFavId, props.fav.id)
          ui.draggingFavId = null
        } else if (ui.draggingTabId) {
          e.preventDefault()
          e.stopPropagation()
          window.enteng.moveTabToFavorites(ui.draggingTabId, props.fav.id)
          ui.draggingTabId = null
          setGridDragOver(false)
          showToast('Moved to Favorites')
        } else if (ui.draggingBookmark) {
          e.preventDefault()
          e.stopPropagation()
          window.enteng.moveBookmarkToFavorites(ui.draggingBookmark.folderId, ui.draggingBookmark.itemId, props.fav.id)
          ui.draggingBookmark = null
          setGridDragOver(false)
          showToast('Moved to Favorites')
        }
      }}
      onMouseEnter={() => scheduleShowFavPreview(props.fav, tileRef)}
      onMouseLeave={() => scheduleHideFavPreview()}
      onClick={() => {
        closeHistoryView()
        hideFavPreviewImmediate()
        window.enteng.openShortcut(props.fav.id, props.fav.url, props.fav.title)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        hideFavPreviewImmediate()
        window.enteng.openSidebarContextMenu({ sourceId: props.fav.id, url: props.fav.url, title: props.fav.title })
      }}
    >
      <Show when={iconUrl()} fallback={<span class="fav-badge">{props.fav.badge}</span>}>
        {(src) => <img class="fav-icon" src={src()} alt="" onError={() => setImgFailed(true)} />}
      </Show>
    </button>
  )
}

function FavoritesGrid (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    props.hostEl.classList.toggle('drag-over', gridDragOver())
  })

  props.hostEl.ondragover = (e) => {
    if (ui.draggingTabId || ui.draggingBookmark) {
      e.preventDefault()
      setGridDragOver(true)
    }
  }
  props.hostEl.ondragleave = () => setGridDragOver(false)
  props.hostEl.ondrop = (e) => {
    e.preventDefault()
    setGridDragOver(false)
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

  return (
    <>
      <Show when={(appState()?.favorites.length ?? 0) === 0}>
        <div class="fav-empty-hint">
          <span class="fav-empty-plus" aria-hidden="true">+</span>
          <span>Drag a tab here to pin it</span>
        </div>
      </Show>
      <For each={appState()?.favorites ?? []}>{(fav) => <FavoriteTile fav={fav} />}</For>
    </>
  )
}

function EmptyQuickFavs () {
  return (
    <For each={(appState()?.favorites ?? []).slice(0, 6)}>
      {(fav) => {
        const iconUrl = () => fav.favicon || faviconForURL(fav.url)
        return (
          <button
            class="empty-fav-chip"
            onClick={() => {
              closeHistoryView()
              window.enteng.openShortcut(fav.id, fav.url, fav.title)
            }}
          >
            <Show when={iconUrl()}>{(src) => <img src={src()} alt="" />}</Show>
            <span>{fav.title}</span>
          </button>
        )
      }}
    </For>
  )
}

function TopbarFavoritesRow () {
  return (
    <For each={(appState()?.favorites ?? []).slice(0, 6)}>
      {(fav) => {
        const isFavActive = () => {
          const s = appState()
          const linked = s?.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === fav.id)
          return Boolean(linked && linked.id === s?.activeTabId)
        }
        const iconUrl = () => fav.favicon || faviconForURL(fav.url)
        return (
          <button
            class={`tb-fav-mini${isFavActive() ? ' active' : ''}`}
            title={fav.title}
            onClick={() => {
              closeHistoryView()
              window.enteng.openShortcut(fav.id, fav.url, fav.title)
            }}
          >
            <Show when={iconUrl()} fallback={<span class="fav-badge">{fav.badge}</span>}>
              {(src) => <img src={src()} alt="" />}
            </Show>
          </button>
        )
      }}
    </For>
  )
}

function TopbarTabsRow () {
  const spaceTabs = () => {
    const s = appState()
    if (!s) return []
    return s.tabs.filter((t) => t.spaceId === s.activeSpaceId && !t.sourceId)
  }

  return (
    <For each={spaceTabs()}>
      {(tab) => (
        <div
          role="button"
          tabIndex={0}
          class={`tb-tab-pill${tab.id === appState()?.activeTabId ? ' active' : ''}`}
          onClick={() => {
            closeHistoryView()
            window.enteng.selectTab(tab.id)
          }}
          onKeyDown={activateOnKey(() => {
            closeHistoryView()
            window.enteng.selectTab(tab.id)
          })}
        >
          <Show when={tab.favicon && !tab.sleeping} fallback={<span class="tab-dot" />}>
            <img class="tab-favicon" src={tab.favicon} alt="" />
          </Show>
          <span class="tab-title">{tab.title || tab.url}</span>
          <button
            class="tb-pill-close"
            aria-label={`Close ${tab.title || tab.url}`}
            onClick={(e) => {
              e.stopPropagation()
              window.enteng.closeTab(tab.id)
            }}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      )}
    </For>
  )
}

function FavPreviewCard (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const st = favPreviewState()
    if (!st) {
      props.hostEl.classList.add('hidden')
      return
    }
    props.hostEl.style.left = `${st.left}px`
    props.hostEl.style.top = `${st.top}px`
    props.hostEl.classList.remove('hidden')
  })

  props.hostEl.onmouseenter = () => {
    if (ui.favHideTimer) clearTimeout(ui.favHideTimer)
  }
  props.hostEl.onmouseleave = () => scheduleHideFavPreview()

  const linkedTab = () => {
    const fav = favPreviewState()?.fav
    const s = appState()
    if (!fav || !s) return undefined
    return s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === fav.id)
  }
  const isLoaded = () => {
    const t = linkedTab()
    return Boolean(t && !t.sleeping)
  }

  return (
    <>
      <div class="fav-preview-title" id="fp-title">
        {linkedTab()?.title || favPreviewState()?.fav.title || ''}
      </div>
      <div class="fav-preview-host" id="fp-host">
        {displayHostFromUrl(linkedTab()?.url || favPreviewState()?.fav.url)}
      </div>
      <div class="fav-preview-actions">
        <button
          id="fp-reset"
          class="fp-btn"
          title="Open / Reload"
          onClick={() => {
            const fav = favPreviewState()?.fav
            if (!fav) return
            const t = linkedTab()
            hideFavPreviewImmediate()
            closeHistoryView()
            if (t && !t.sleeping) {
              window.enteng.selectTab(t.id)
              window.enteng.navigate(fav.url, t.id)
            } else {
              window.enteng.openShortcut(fav.id, fav.url, fav.title)
            }
          }}
        >
          <Icon name="refresh" size={14} />
        </button>
        <button
          id="fp-bookmark"
          class="fp-btn"
          title="Copy Link"
          onClick={() => {
            const fav = favPreviewState()?.fav
            if (!fav) return
            void navigator.clipboard.writeText(fav.url)
            hideFavPreviewImmediate()
            showToast('Link copied to clipboard')
          }}
        >
          <Icon name="link" size={14} />
        </button>
        <button
          id="fp-split"
          class="fp-btn"
          title="Open in Split View"
          onClick={() => {
            const fav = favPreviewState()?.fav
            if (!fav) return
            hideFavPreviewImmediate()
            closeHistoryView()
            window.enteng.openShortcutInSplit(fav.id, fav.url, fav.title)
          }}
        >
          <Icon name="layout-columns" size={14} />
        </button>
        <button
          id="fp-sleep"
          class="fp-btn"
          disabled={!isLoaded()}
          style={{ opacity: isLoaded() ? '1' : '0.35' }}
          title={isLoaded() ? 'Sleep / Unload' : 'Not loaded'}
          onClick={() => {
            const t = linkedTab()
            hideFavPreviewImmediate()
            if (t && !t.sleeping) {
              window.enteng.unloadShortcut(t.id)
              showToast('Tab slept')
            }
          }}
        >
          <Icon name="moon" size={14} />
        </button>
        <button
          id="fp-remove"
          class="fp-btn"
          title="Remove Favorite"
          onClick={() => {
            const fav = favPreviewState()?.fav
            if (!fav) return
            hideFavPreviewImmediate()
            window.enteng.removeFavorite(fav.id)
            showToast('Removed from Favorites')
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    </>
  )
}

export function mountFavoritesSolid (): void {
  const gridEl = document.getElementById('favorites-grid')
  const quickFavsEl = document.getElementById('empty-quick-favs')
  const tbFavsEl = document.getElementById('tb-favorites-row')
  const tbTabsEl = document.getElementById('tb-tabs-row')
  const previewEl = document.getElementById('fav-preview')

  if (gridEl) {
    gridEl.innerHTML = ''
    solidRender(() => <FavoritesGrid hostEl={gridEl} />, gridEl)
  }
  if (quickFavsEl) {
    quickFavsEl.innerHTML = ''
    solidRender(() => <EmptyQuickFavs />, quickFavsEl)
  }
  if (tbFavsEl) {
    tbFavsEl.innerHTML = ''
    solidRender(() => <TopbarFavoritesRow />, tbFavsEl)
  }
  if (tbTabsEl) {
    tbTabsEl.innerHTML = ''
    solidRender(() => <TopbarTabsRow />, tbTabsEl)
  }
  if (previewEl) {
    previewEl.innerHTML = ''
    solidRender(() => <FavPreviewCard hostEl={previewEl} />, previewEl)
  }
}
