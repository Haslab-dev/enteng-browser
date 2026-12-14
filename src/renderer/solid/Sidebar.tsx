import { createEffect, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { BookmarkFolder, TabState } from '../../shared/types'
import { closeHistoryView } from './Overlays'
import { applySidebarWidth } from '../features/sidebarResize'
import { openSavePresetModal } from './WorkspaceExtra'
import { $, faviconForURL, showToast, syncOverlays, ui } from '../state'
import { activateOnKey } from './a11y'
import { hideFavPreviewImmediate, mountFavoritesSolid } from './Favorites'
import { Icon } from './Icon'
import { openSettingsModal } from './Settings'
import { appState, scheduleHideTabBloatToast, scheduleShowTabBloatToast } from './store'

const [renamingFolderId, setRenamingFolderId] = createSignal<string | null>(null)
const [spacePopoverPos, setSpacePopoverPos] = createSignal<{ left: number; top: number } | null>(null)
const [sidebarPeeking, setSidebarPeeking] = createSignal(false)
const [folderPeekState, setFolderPeekState] = createSignal<{
  folderId: string
  left: number
  top: number
} | null>(null)

let folderPeekShowTimer: ReturnType<typeof setTimeout> | null = null
let folderPeekHideTimer: ReturnType<typeof setTimeout> | null = null

export function hideFolderPeekImmediate (): void {
  if (folderPeekShowTimer) clearTimeout(folderPeekShowTimer)
  if (folderPeekHideTimer) clearTimeout(folderPeekHideTimer)
  folderPeekShowTimer = null
  folderPeekHideTimer = null
  if (!ui.folderPeekOpen && !folderPeekState()) return
  ui.folderPeekOpen = false
  setFolderPeekState(null)
  syncOverlays()
}

function scheduleHideFolderPeek (): void {
  if (folderPeekShowTimer) clearTimeout(folderPeekShowTimer)
  if (folderPeekHideTimer) clearTimeout(folderPeekHideTimer)
  folderPeekHideTimer = setTimeout(() => {
    ui.folderPeekOpen = false
    setFolderPeekState(null)
    syncOverlays()
  }, 200)
}

function scheduleShowFolderPeek (folder: BookmarkFolder, anchorEl: HTMLElement): void {
  if (folder.expanded) return
  if (folderPeekHideTimer) clearTimeout(folderPeekHideTimer)
  if (folderPeekShowTimer) clearTimeout(folderPeekShowTimer)
  folderPeekShowTimer = setTimeout(() => {
    if (ui.commandBarOpen || ui.settingsOpen || ui.spacePopoverOpen || ui.draggingTabId || ui.draggingBookmark) return
    const sbRect = $('sidebar').getBoundingClientRect()
    const rect = anchorEl.getBoundingClientRect()
    ui.folderPeekOpen = true
    setFolderPeekState({
      folderId: folder.id,
      left: Math.max(12, sbRect.right - 2),
      top: Math.max(12, Math.min(rect.top - 4, window.innerHeight - 260))
    })
    syncOverlays()
  }, 380)
}

export function triggerFolderRename (folderId: string): void {
  setRenamingFolderId(folderId)
  ui.renamingFolderId = folderId
}

export function closeSpacePopover (): void {
  if (!ui.spacePopoverOpen && !spacePopoverPos()) return
  ui.spacePopoverOpen = false
  setSpacePopoverPos(null)
  syncOverlays()
}

export function openSidebarPeek (): void {
  const s = appState()
  if (!s || s.settings.tabLayout === 'topbar' || s.settings.sidebarVisible) return
  if (ui.commandBarOpen || ui.settingsOpen || ui.historyOpen) return
  if (ui.sidebarHideTimer) {
    clearTimeout(ui.sidebarHideTimer)
    ui.sidebarHideTimer = null
  }
  if (!ui.sidebarPeeking) {
    ui.sidebarPeeking = true
    setSidebarPeeking(true)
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
  setSidebarPeeking(false)
  hideFavPreviewImmediate()
  hideFolderPeekImmediate()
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

function toggleSpacePopover (anchorEl: HTMLElement): void {
  if (ui.spacePopoverOpen) {
    closeSpacePopover()
    return
  }
  const rect = anchorEl.getBoundingClientRect()
  ui.spacePopoverOpen = true
  setSpacePopoverPos({ left: rect.left, top: rect.bottom + 6 })
  syncOverlays()
}

function TabAudioButton (props: { tab: TabState }) {
  return (
    <Show when={props.tab.audible || props.tab.muted}>
      <button
        class={`tab-audio-btn${props.tab.muted ? ' muted' : ''}`}
        title={props.tab.muted ? 'Unmute tab' : 'Mute tab'}
        onClick={(e) => {
          e.stopPropagation()
          window.enteng.toggleMute(props.tab.id)
        }}
      >
        <Icon name={props.tab.muted ? 'volume-off' : 'volume'} size={13} />
      </button>
    </Show>
  )
}

function FolderGroup (props: { folder: BookmarkFolder }) {
  const [hdrDragOver, setHdrDragOver] = createSignal(false)
  let renameInputRef: HTMLInputElement | undefined
  let hdrRef!: HTMLButtonElement

  const visibleItems = () => {
    const s = appState()
    if (!s) return []
    if (props.folder.expanded) return props.folder.items
    return props.folder.items.filter((bm) => {
      const lt = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
      return Boolean(lt && !lt.sleeping)
    })
  }

  const isRenaming = () => renamingFolderId() === props.folder.id

  createEffect(() => {
    if (isRenaming() && renameInputRef) {
      setTimeout(() => {
        renameInputRef?.focus()
        renameInputRef?.select()
      }, 0)
    }
  })

  const commitRename = () => {
    const val = renameInputRef?.value.trim() || ''
    setRenamingFolderId(null)
    ui.renamingFolderId = null
    if (val && val !== props.folder.name) {
      window.enteng.renameFolder(props.folder.id, val)
    }
  }

  return (
    <div class={`folder-group${props.folder.expanded || visibleItems().length > 0 ? ' expanded' : ''}`}>
      <Show
        when={!isRenaming()}
        fallback={
          <div class="folder-hdr">
            <input
              ref={renameInputRef}
              type="text"
              value={props.folder.name}
              style={{
                flex: '1',
                'min-width': '0',
                height: '22px',
                background: 'var(--surface)',
                border: '1px solid var(--accent)',
                'border-radius': '5px',
                color: 'var(--text)',
                padding: '0 6px',
                'font-size': '12px',
                outline: 'none'
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') commitRename()
                else if (ev.key === 'Escape') {
                  setRenamingFolderId(null)
                  ui.renamingFolderId = null
                }
              }}
              onBlur={() => commitRename()}
            />
          </div>
        }
      >
        <button
          ref={hdrRef}
          class={`folder-hdr${hdrDragOver() ? ' drag-over' : ''}`}
          onMouseEnter={() => scheduleShowFolderPeek(props.folder, hdrRef)}
          onMouseLeave={() => scheduleHideFolderPeek()}
          onClick={() => {
            hideFolderPeekImmediate()
            window.enteng.toggleFolder(props.folder.id)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            window.enteng.openFolderContextMenu(props.folder.id)
          }}
          onDragOver={(e) => {
            if (ui.draggingTabId || (ui.draggingBookmark && ui.draggingBookmark.folderId !== props.folder.id)) {
              e.preventDefault()
              setHdrDragOver(true)
            }
          }}
          onDragLeave={() => setHdrDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setHdrDragOver(false)
            if (ui.draggingTabId) {
              window.enteng.moveTabToFolder(ui.draggingTabId, props.folder.id)
              ui.draggingTabId = null
            } else if (ui.draggingBookmark && ui.draggingBookmark.folderId !== props.folder.id) {
              window.enteng.moveBookmarkToFolder(ui.draggingBookmark.folderId, ui.draggingBookmark.itemId, props.folder.id)
              ui.draggingBookmark = null
            }
          }}
        >
          <span style={{ color: props.folder.color || '#9396A2', display: 'flex' }}>
            <Icon name={props.folder.icon || 'folder'} size={15} />
          </span>
          <span class="tab-title">{props.folder.name}</span>
          <span
            class="folder-chevron"
            style={{ transform: props.folder.expanded ? 'rotate(90deg)' : undefined }}
          >
            <Icon name="chevron-right" size={12} />
          </span>
        </button>
      </Show>

      <For each={visibleItems()}>
        {(bm) => {
          const [dropPos, setDropPos] = createSignal<'before' | 'after' | null>(null)
          let rowRef!: HTMLDivElement

          const linkedTab = () => {
            const s = appState()
            return s?.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
          }
          const isBmActive = () => {
            const t = linkedTab()
            return Boolean(t && t.id === appState()?.activeTabId)
          }
          const isLoaded = () => {
            const t = linkedTab()
            return Boolean(t && !t.sleeping)
          }
          const iconUrl = () => bm.favicon || faviconForURL(bm.url)

          return (
            <div
              ref={rowRef}
              role="button"
              tabIndex={0}
              class={`bm-row${isBmActive() ? ' active' : ''}${dropPos() === 'before' ? ' drop-before' : ''}${dropPos() === 'after' ? ' drop-after' : ''}`}
              title={bm.url}
              draggable={true}
              onDragStart={(e) => {
                e.stopPropagation()
                ui.draggingBookmark = { folderId: props.folder.id, itemId: bm.id }
              }}
              onDragEnd={() => {
                ui.draggingBookmark = null
                setDropPos(null)
              }}
              onDragOver={(e) => {
                if (
                  ui.draggingBookmark &&
                  ui.draggingBookmark.folderId === props.folder.id &&
                  ui.draggingBookmark.itemId !== bm.id
                ) {
                  e.preventDefault()
                  const rect = rowRef.getBoundingClientRect()
                  const after = e.clientY - rect.top > rect.height / 2
                  setDropPos(after ? 'after' : 'before')
                }
              }}
              onDragLeave={() => setDropPos(null)}
              onDrop={(e) => {
                const wasAfter = dropPos() === 'after'
                setDropPos(null)
                if (
                  ui.draggingBookmark &&
                  ui.draggingBookmark.folderId === props.folder.id &&
                  ui.draggingBookmark.itemId !== bm.id
                ) {
                  e.preventDefault()
                  e.stopPropagation()
                  window.enteng.reorderBookmark(props.folder.id, ui.draggingBookmark.itemId, bm.id, wasAfter)
                  ui.draggingBookmark = null
                }
              }}
              onClick={() => {
                closeHistoryView()
                window.enteng.openShortcut(bm.id, bm.url, bm.title)
              }}
              onKeyDown={activateOnKey(() => {
                closeHistoryView()
                window.enteng.openShortcut(bm.id, bm.url, bm.title)
              })}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                window.enteng.openSidebarContextMenu({ sourceId: bm.id, url: bm.url, title: bm.title })
              }}
            >
              <Show when={iconUrl()}>{(src) => <img class="tab-favicon" src={src()} alt="" />}</Show>
              <span class="tab-title">{bm.title}</span>
              <Show when={isLoaded() && linkedTab()}>
                {(lt) => (
                  <>
                    <TabAudioButton tab={lt()} />
                    <button
                      class="bm-close-btn"
                      title="Close active link"
                      onClick={(e) => {
                        e.stopPropagation()
                        window.enteng.unloadShortcut(lt().id)
                      }}
                    >
                      <Icon name="minus" size={13} />
                    </button>
                  </>
                )}
              </Show>
            </div>
          )
        }}
      </For>
    </div>
  )
}

function FoldersList () {
  const spaceFolders = () => {
    const s = appState()
    if (!s) return []
    return s.folders.filter((f) => f.spaceId === s.activeSpaceId)
  }

  return <For each={spaceFolders()}>{(fld) => <FolderGroup folder={fld} />}</For>
}

function TabsList (props: { splitDropzoneEl: HTMLElement }) {
  const todayTabs = () => {
    const s = appState()
    if (!s) return []
    return s.tabs.filter((t) => t.spaceId === s.activeSpaceId && !t.sourceId)
  }

  return (
    <For each={todayTabs()}>
      {(tab) => {
        const isSplit = () => tab.id === appState()?.splitTabId
        const isActive = () => tab.id === appState()?.activeTabId
        return (
          <div
            role="button"
            tabIndex={0}
            class={`tab-row${isActive() ? ' active' : ''}${isSplit() ? ' split' : ''}${tab.sleeping ? ' sleeping' : ''}${tab.loading ? ' loading' : ''}${tab.crashed ? ' crashed' : ''}`}
            draggable={true}
            onMouseEnter={() => scheduleShowTabBloatToast(tab.id)}
            onMouseLeave={() => scheduleHideTabBloatToast()}
            onDragStart={() => {
              ui.draggingTabId = tab.id
              const activeId = appState()?.activeTabId
              if (activeId && activeId !== tab.id) {
                props.splitDropzoneEl.classList.remove('hidden')
                window.enteng.setOverlayOpen(true)
              }
            }}
            onDragEnd={() => {
              ui.draggingTabId = null
              props.splitDropzoneEl.classList.add('hidden')
              syncOverlays()
            }}
            onDragOver={(e) => {
              if (ui.draggingTabId && ui.draggingTabId !== tab.id) e.preventDefault()
            }}
            onDrop={(e) => {
              if (ui.draggingTabId && ui.draggingTabId !== tab.id) {
                e.preventDefault()
                window.enteng.reorderTab(ui.draggingTabId, tab.id)
                ui.draggingTabId = null
              }
            }}
            onClick={() => {
              closeHistoryView()
              window.enteng.selectTab(tab.id)
            }}
            onKeyDown={activateOnKey(() => {
              closeHistoryView()
              window.enteng.selectTab(tab.id)
            })}
            onContextMenu={(e) => {
              e.preventDefault()
              window.enteng.openSidebarContextMenu({ tabId: tab.id })
            }}
          >
            <Show when={tab.favicon && !tab.sleeping} fallback={<span class="tab-dot" />}>
              <img class="tab-favicon" src={tab.favicon} alt="" />
            </Show>
            <Show when={tab.pinned}>
              <span style={{ display: 'flex' }}>
                <Icon name="pin" size={12} />
              </span>
            </Show>
            <span class="tab-title">{tab.title || tab.url}</span>
            <Show
              when={tab.sleeping}
              fallback={
                <Show when={tab.protectedReason}>
                  <span class="tab-tag protected">{tab.protectedReason}</span>
                </Show>
              }
            >
              <span class="tab-tag">zzz</span>
            </Show>
            <TabAudioButton tab={tab} />
            <div class="tab-actions">
              <Show when={!isActive() && appState()?.activeTabId}>
                <button
                  class="tab-mini-btn"
                  title={isSplit() ? 'Close Split' : 'Split View'}
                  onClick={(e) => {
                    e.stopPropagation()
                    window.enteng.toggleSplit(tab.id)
                  }}
                >
                  <Icon name="layout-columns" size={13} />
                </button>
              </Show>
              <Show when={!tab.sleeping && !isActive() && !isSplit()}>
                <button
                  class="tab-mini-btn"
                  title="Sleep tab"
                  onClick={(e) => {
                    e.stopPropagation()
                    window.enteng.sleepTab(tab.id)
                  }}
                >
                  <Icon name="moon" size={13} />
                </button>
              </Show>
              <button
                class="tab-mini-btn"
                title="Close tab"
                onClick={(e) => {
                  e.stopPropagation()
                  window.enteng.closeTab(tab.id)
                }}
              >
                <Icon name="x" size={13} />
              </button>
            </div>
          </div>
        )
      }}
    </For>
  )
}

function FolderPeekPopover (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const st = folderPeekState()
    if (!st) {
      props.hostEl.classList.add('hidden')
      return
    }
    props.hostEl.style.left = `${st.left}px`
    props.hostEl.style.top = `${st.top}px`
    props.hostEl.classList.remove('hidden')
  })

  props.hostEl.onmouseenter = () => {
    if (folderPeekHideTimer) {
      clearTimeout(folderPeekHideTimer)
      folderPeekHideTimer = null
    }
  }
  props.hostEl.onmouseleave = () => scheduleHideFolderPeek()

  const folder = () => {
    const st = folderPeekState()
    const s = appState()
    if (!st || !s) return undefined
    return s.folders.find((f) => f.id === st.folderId)
  }

  return (
    <Show when={folder()}>
      {(fld) => (
        <Show
          when={fld().items.length > 0}
          fallback={<div class="folder-peek-empty">No links in {fld().name}</div>}
        >
          <For each={fld().items}>
            {(bm) => {
              const iconUrl = () => bm.favicon || faviconForURL(bm.url)
              const linkedTab = () => {
                const s = appState()
                return s?.tabs.find((t) => t.spaceId === s.activeSpaceId && t.sourceId === bm.id)
              }
              const isActive = () => {
                const t = linkedTab()
                return Boolean(t && t.id === appState()?.activeTabId)
              }
              return (
                <button
                  class={`bm-row${isActive() ? ' active' : ''}`}
                  title={bm.url}
                  onClick={() => {
                    hideFolderPeekImmediate()
                    closeHistoryView()
                    window.enteng.openShortcut(bm.id, bm.url, bm.title)
                  }}
                >
                  <Show when={iconUrl()} fallback={<Icon name="globe" size={14} />}>
                    {(src) => <img class="tab-favicon" src={src()} alt="" />}
                  </Show>
                  <span class="tab-title">{bm.title}</span>
                </button>
              )
            }}
          </For>
        </Show>
      )}
    </Show>
  )
}

function SpacePopover (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const pos = spacePopoverPos()
    if (!pos) {
      props.hostEl.classList.add('hidden')
      return
    }
    props.hostEl.style.left = `${pos.left}px`
    props.hostEl.style.top = `${pos.top}px`
    props.hostEl.classList.remove('hidden')
  })

  const spacePresets = () => {
    const s = appState()
    if (!s) return []
    return (s.presets || []).filter((p) => p.spaceId === s.activeSpaceId)
  }

  return (
    <>
      <For each={appState()?.spaces ?? []}>
        {(sp, idx) => (
          <button
            class={`space-pop-item${sp.id === appState()?.activeSpaceId ? ' active' : ''}`}
            onClick={() => {
              closeSpacePopover()
              window.enteng.switchSpace(sp.id)
            }}
          >
            <span class="space-pop-check">
              <Show when={sp.id === appState()?.activeSpaceId}>
                <Icon name="check" size={13} />
              </Show>
            </span>
            <span class="dot" style={{ background: sp.accent }} />
            <span style={{ flex: '1' }}>{sp.name}</span>
            <Show when={idx() < 9}>
              <span class="space-pop-kbd">⌃{idx() + 1}</span>
            </Show>
          </button>
        )}
      </For>
      <button
        class="space-pop-item"
        onClick={() => {
          closeSpacePopover()
          void openSettingsModal('spaces').then(() => document.getElementById('new-space-input')?.focus())
        }}
      >
        <span class="space-pop-check" />
        <span>New Space...</span>
      </button>
      <div style={{ 'border-top': '1px solid var(--border)', margin: '4px 0', 'padding-top': '4px' }} />
      <button
        class="space-pop-item"
        onClick={() => {
          closeSpacePopover()
          void openSettingsModal('spaces')
        }}
      >
        <span class="space-pop-check" />
        <span>Space Settings</span>
      </button>
      <div style={{ 'border-top': '1px solid var(--border)', margin: '4px 0', 'padding-top': '4px' }} />
      <button
        class="space-pop-item"
        onClick={() => {
          closeSpacePopover()
          openSavePresetModal()
        }}
      >
        <Icon name="plus" size={13} />
        <span>Save Workspace Preset...</span>
      </button>
      <For each={spacePresets()}>
        {(preset) => (
          <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
            <button
              class="space-pop-item"
              style={{ flex: '1' }}
              onClick={() => {
                closeSpacePopover()
                window.enteng.loadPreset(preset.id)
              }}
            >
              <span class="tab-title">{preset.name}</span>
              <span class="sdesc">{preset.tabs.length}t</span>
            </button>
            <button
              class="tab-mini-btn"
              title="Delete Preset"
              onClick={(e) => {
                e.stopPropagation()
                window.enteng.deletePreset(preset.id)
                closeSpacePopover()
              }}
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        )}
      </For>
    </>
  )
}

function SpaceSwitcher () {
  return (
    <For each={appState()?.spaces ?? []}>
      {(sp) => (
        <button
          class={`space-dot-btn${sp.id === appState()?.activeSpaceId ? ' active' : ''}`}
          title={sp.name}
          onClick={() => window.enteng.switchSpace(sp.id)}
        />
      )}
    </For>
  )
}

export function mountSidebarSolid (openCommandBar: () => void): void {
  mountFavoritesSolid()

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
  const folderPeekEl = $<HTMLElement>('folder-peek-popover')

  foldersListEl.innerHTML = ''
  solidRender(() => <FoldersList />, foldersListEl)

  tabsListEl.innerHTML = ''
  solidRender(() => <TabsList splitDropzoneEl={splitDropzoneEl} />, tabsListEl)

  spacePopoverEl.innerHTML = ''
  solidRender(() => <SpacePopover hostEl={spacePopoverEl} />, spacePopoverEl)

  folderPeekEl.innerHTML = ''
  solidRender(() => <FolderPeekPopover hostEl={folderPeekEl} />, folderPeekEl)

  spaceSwitcherEl.innerHTML = ''
  solidRender(() => <SpaceSwitcher />, spaceSwitcherEl)

  miniPlayerMuteEl.innerHTML = ''
  solidRender(
    () => <Icon name={appState()?.miniPlayerTab?.muted ? 'volume-off' : 'volume'} size={13} />,
    miniPlayerMuteEl
  )

  createRoot(() => {
    createEffect(() => {
    const s = appState()
    if (!s) return
    const peeking = sidebarPeeking()
    const isTopbarMode = s.settings.tabLayout === 'topbar'
    const showSidebar = !isTopbarMode && s.settings.sidebarVisible
    const extendTint = s.settings.extendTint !== false
    const activeSpace = s.spaces.find((sp) => sp.id === s.activeSpaceId) || s.spaces[0]

    if ((showSidebar || isTopbarMode) && peeking) {
      ui.sidebarPeeking = false
      setSidebarPeeking(false)
    }

    sidebarEdgeTriggerEl.classList.toggle('hidden', showSidebar || isTopbarMode)
    sidebarEl.classList.toggle('hidden', !showSidebar && !peeking)
    sidebarEl.classList.toggle('peek-drawer', peeking && !showSidebar && !isTopbarMode)
    if (!showSidebar && !peeking) hideFavPreviewImmediate()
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
      const tint = s.isPrivate
        ? 'var(--private-sidebar-bg)'
        : extendTint
          ? `color-mix(in srgb, ${activeSpace.accent} 8.5%, var(--sidebar-bg))`
          : 'var(--sidebar-bg)'
      document.documentElement.style.setProperty('--sidebar-tint', tint)
      const mainTint = s.isPrivate
        ? 'color-mix(in srgb, #583caa 10%, var(--bg))'
        : extendTint
          ? `color-mix(in srgb, ${activeSpace.accent} 4.5%, var(--bg))`
          : 'transparent'
      document.documentElement.style.setProperty('--main-tint', mainTint)
      applySidebarWidth(s.settings.sidebarWidth)
    }

    if (s.miniPlayerTab) {
      const mp = s.miniPlayerTab
      miniPlayerEl.classList.remove('hidden')
      miniPlayerTitleEl.textContent = mp.title || mp.url
      $<HTMLElement>('mini-player-jump').onclick = () => {
        closeHistoryView()
        window.enteng.selectTab(mp.id)
      }
      miniPlayerMuteEl.onclick = () => window.enteng.toggleMute(mp.id)
    } else {
      miniPlayerEl.classList.add('hidden')
    }
    })
  })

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
        Boolean(target && folderPeekEl.contains(target)) ||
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
