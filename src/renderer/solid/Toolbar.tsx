import { createEffect, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { TabState } from '../../shared/types'
import { activeHostname, startAreaScreenshot, toggleBoostsPopover } from './Capture'
import { toggleNotesClipboard } from './NotesClipboard'
import { toggleReaderMode } from './Overlays'
import { tablerIcon } from '../icons'
import { $, showToast, syncOverlays, ui } from '../state'
import { Icon } from './Icon'
import { activeTab, appState } from './store'

const [moreMenuOpen, setMoreMenuOpen] = createSignal(false)

export function closeMoreMenu (): void {
  if (!ui.moreMenuOpen && !moreMenuOpen()) return
  ui.moreMenuOpen = false
  setMoreMenuOpen(false)
  document.getElementById('btn-more-menu')?.setAttribute('aria-expanded', 'false')
  syncOverlays()
}

function toggleMoreMenu (): void {
  if (ui.moreMenuOpen) {
    closeMoreMenu()
    return
  }
  ui.moreMenuOpen = true
  setMoreMenuOpen(true)
  document.getElementById('btn-more-menu')?.setAttribute('aria-expanded', 'true')
  syncOverlays()
}

function MoreMenuPopover (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    props.hostEl.classList.toggle('hidden', !moreMenuOpen())
  })

  const tab = () => activeTab()
  const host = () => activeHostname()
  const boostActive = () => {
    const h = host()
    const b = h ? appState()?.siteBoosts?.[h] : undefined
    return Boolean(b?.darkFilter || b?.css?.trim())
  }

  return (
    <>
      <div class="more-menu-label">Page Tools</div>
      <button
        id="btn-reader"
        role="menuitem"
        class={`more-menu-item${ui.readerOpen && tab() ? ' active' : ''}`}
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          void toggleReaderMode()
        }}
      >
        <Icon name="book" size={14} />
        <span class="more-menu-item-text">Reader Mode</span>
        <span class="more-menu-kbd">⌘⌥R</span>
      </button>
      <button
        id="btn-boost"
        role="menuitem"
        class={`more-menu-item${boostActive() ? ' active' : ''}`}
        disabled={!host()}
        onClick={() => {
          closeMoreMenu()
          toggleBoostsPopover()
        }}
      >
        <Icon name="palette" size={14} />
        <span class="more-menu-item-text">Page Boosts (Dark / CSS)</span>
      </button>
      <button
        id="btn-screenshot"
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          startAreaScreenshot()
        }}
      >
        <Icon name="camera" size={14} />
        <span class="more-menu-item-text">Area Screenshot</span>
        <span class="more-menu-kbd">⌘⇧X</span>
      </button>
      <button
        role="menuitem"
        class="more-menu-item"
        onClick={() => {
          closeMoreMenu()
          toggleNotesClipboard(true)
        }}
      >
        <Icon name="copy" size={14} />
        <span class="more-menu-item-text">Notes Clipboard</span>
        <span class="more-menu-kbd">⌘⇧K</span>
      </button>
      <button
        id="btn-mute"
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.toggleMute()
        }}
      >
        <Icon name={tab()?.muted ? 'volume-off' : 'volume'} size={14} />
        <span class="more-menu-item-text">{tab()?.muted ? 'Unmute Tab' : 'Mute Tab'}</span>
      </button>

      <div class="more-menu-sep" />
      <div class="more-menu-label">Save & Organize</div>
      <button
        id="btn-pin-fav"
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.pinActiveToFavorites()
          showToast('Pinned to Favorites')
        }}
      >
        <Icon name="star" size={14} />
        <span class="more-menu-item-text">Pin to Favorites</span>
      </button>
      <button
        id="btn-bookmark"
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.bookmarkActive()
          showToast('Bookmarked to folder')
        }}
      >
        <Icon name="bookmark" size={14} />
        <span class="more-menu-item-text">Bookmark to Folder</span>
      </button>

      <div class="more-menu-sep" />
      <div class="more-menu-label">Developer</div>
      <button
        id="btn-devtools"
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.toggleDevTools()
        }}
      >
        <Icon name="terminal-2" size={14} />
        <span class="more-menu-item-text">Toggle DevTools</span>
        <span class="more-menu-kbd">⌘⌥I</span>
      </button>
      <button
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.hardReload()
        }}
      >
        <Icon name="refresh" size={14} />
        <span class="more-menu-item-text">Hard Reload (Bypass Cache)</span>
        <span class="more-menu-kbd">⌘⇧R</span>
      </button>
      <button
        role="menuitem"
        class="more-menu-item"
        disabled={!tab()}
        onClick={() => {
          closeMoreMenu()
          window.enteng.viewSource()
        }}
      >
        <Icon name="code" size={14} />
        <span class="more-menu-item-text">View Page Source</span>
        <span class="more-menu-kbd">⌘U</span>
      </button>
      <button
        role="menuitem"
        class="more-menu-item"
        disabled={!host()}
        onClick={async () => {
          closeMoreMenu()
          const ok = await window.enteng.clearOriginData()
          showToast(ok ? `Cleared site data for ${host()}` : 'Could not clear site data')
        }}
      >
        <Icon name="trash" size={14} />
        <span class="more-menu-item-text">Clear Site Data</span>
      </button>
    </>
  )
}

const [sslPopoverState, setSslPopoverState] = createSignal<{
  left: number
  isHttps: boolean
  host: string
  origin: string
} | null>(null)

export function focusActiveAddressBar (): void {
  const displayId = appState()?.splitTabId ? 'sl-addr-display' : 'addr-display'
  document.getElementById(displayId)?.click()
}

export function closeSslPopover (): void {
  if (!ui.sslPopoverOpen && !sslPopoverState()) return
  ui.sslPopoverOpen = false
  setSslPopoverState(null)
  syncOverlays()
}

function openSslPopover (): void {
  const tab = activeTab()
  if (!tab?.url) return
  let parsed: URL
  try {
    parsed = new URL(tab.url)
  } catch {
    return
  }
  const rect = $('addr-wrap').getBoundingClientRect()
  ui.sslPopoverOpen = true
  setSslPopoverState({
    left: Math.max(12, Math.min(rect.left, window.innerWidth - 320)),
    isHttps: parsed.protocol === 'https:',
    host: parsed.hostname,
    origin: parsed.origin.toLowerCase()
  })
  syncOverlays()
}

function SslPopover (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const st = sslPopoverState()
    if (!st) {
      props.hostEl.classList.add('hidden')
      return
    }
    props.hostEl.style.left = `${st.left}px`
    props.hostEl.classList.remove('hidden')
  })

  const permEntries = () => {
    const st = sslPopoverState()
    const s = appState()
    if (!st || !s) return []
    return Object.entries(s.permissions?.[st.origin] || {})
  }

  return (
    <Show when={sslPopoverState()}>
      {(st) => (
        <>
          <div class="ssl-pop-hdr">
            <span id="ssl-pop-icon" class={`ssl-pop-icon${st().isHttps ? '' : ' insecure'}`}>
              <Icon name={st().isHttps ? 'lock' : 'alert-triangle'} size={15} />
            </span>
            <div>
              <div id="ssl-pop-title" class="ssl-pop-title">
                {st().isHttps ? 'Connection is secure (HTTPS)' : 'Connection is not secure (HTTP)'}
              </div>
              <div id="ssl-pop-host" class="ssl-pop-host">
                {st().host}
              </div>
            </div>
          </div>
          <div id="ssl-pop-desc" class="sdesc">
            {st().isHttps
              ? 'Traffic between Enteng and this site is encrypted via TLS.'
              : 'Information sent over HTTP is unencrypted. Avoid entering passwords or sensitive data.'}
          </div>
          <div id="ssl-pop-perms" class="ssl-pop-perms">
            <Show
              when={permEntries().length > 0}
              fallback={<div class="sdesc">No saved site permissions for this origin.</div>}
            >
              <For each={permEntries()}>
                {([permKey, decision]) => (
                  <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '8px' }}>
                    <span class="sdesc" style={{ margin: '0' }}>
                      {permKey}: <strong>{decision}</strong>
                    </span>
                    <button
                      class="pill-btn"
                      onClick={() => {
                        window.enteng.revokePermission(st().origin, permKey)
                        closeSslPopover()
                      }}
                    >
                      Reset
                    </button>
                  </div>
                )}
              </For>
            </Show>
          </div>
          <div style={{ 'border-top': '1px solid var(--border)', 'margin-top': '8px', 'padding-top': '8px', display: 'flex', 'justify-content': 'flex-end' }}>
            <button
              class="pill-btn danger"
              onClick={async () => {
                closeSslPopover()
                const ok = await window.enteng.clearOriginData()
                showToast(ok ? `Cleared site data for ${st().host}` : 'Could not clear site data')
              }}
            >
              Clear Site Data
            </button>
          </div>
        </>
      )}
    </Show>
  )
}

function bindAddressBar (
  displayEl: HTMLButtonElement,
  formEl: HTMLFormElement,
  inputEl: HTMLInputElement,
  getTab: () => TabState | undefined
): void {
  const openEdit = () => {
    const tab = getTab()
    displayEl.classList.add('hidden')
    formEl.classList.remove('hidden')
    inputEl.value = tab?.url || ''
    inputEl.focus()
    inputEl.select()
  }
  const closeEdit = () => {
    formEl.classList.add('hidden')
    displayEl.classList.remove('hidden')
  }
  displayEl.onclick = openEdit
  inputEl.onblur = closeEdit
  inputEl.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeEdit()
    }
  }
  formEl.onsubmit = (e) => {
    e.preventDefault()
    const val = inputEl.value.trim()
    const tab = getTab()
    if (val) window.enteng.navigate(val, tab?.id)
    closeEdit()
  }
}

function updateAddressDisplay (
  hostEl: HTMLElement,
  sepEl: HTMLElement,
  titleEl: HTMLElement,
  formEl: HTMLFormElement,
  inputEl: HTMLInputElement,
  tab?: TabState
): void {
  if (document.activeElement === inputEl && !formEl.classList.contains('hidden')) return
  if (!tab || !tab.url) {
    hostEl.textContent = ''
    sepEl.classList.add('hidden')
    titleEl.textContent = 'Search or enter URL'
    return
  }
  let host = tab.url
  try {
    host = new URL(tab.url).hostname.replace(/^www\./, '') || tab.url
  } catch {
    // keep raw
  }
  const cleanTitle = tab.title && tab.title !== host ? tab.title : ''
  hostEl.textContent = host
  if (cleanTitle) {
    sepEl.classList.remove('hidden')
    titleEl.textContent = cleanTitle
  } else {
    sepEl.classList.add('hidden')
    titleEl.textContent = ''
  }
}

function setIcon (el: HTMLButtonElement, name: string, size: number, suffix = ''): void {
  if (el.dataset.icon === name + suffix) return
  el.dataset.icon = name + suffix
  el.innerHTML = tablerIcon(name, size) + suffix
}

export function mountToolbarSolid (): void {
  const toolbarEl = $<HTMLElement>('toolbar')
  const splitToolbarEl = $<HTMLElement>('split-toolbar')
  const btnBackEl = $<HTMLButtonElement>('btn-back')
  const btnForwardEl = $<HTMLButtonElement>('btn-forward')
  const btnReloadEl = $<HTMLButtonElement>('btn-reload')
  const btnZoomPillEl = $<HTMLButtonElement>('btn-zoom-pill')
  const btnAdblockPillEl = $<HTMLButtonElement>('btn-adblock-pill')
  const btnCopyUrlEl = $<HTMLButtonElement>('btn-copy-url')
  const btnMoreMenuEl = $<HTMLButtonElement>('btn-more-menu')
  const moreMenuPopoverEl = $<HTMLElement>('more-menu-popover')

  const addrSecBtnEl = $<HTMLButtonElement>('addr-sec-btn')
  const sslPopoverEl = $<HTMLElement>('ssl-popover')

  const addrDisplayEl = $<HTMLButtonElement>('addr-display')
  const addrHostEl = $<HTMLElement>('addr-host')
  const addrSepEl = $<HTMLElement>('addr-sep')
  const addrTitleEl = $<HTMLElement>('addr-title')
  const addrFormEl = $<HTMLFormElement>('addr-form')
  const addrInputEl = $<HTMLInputElement>('addr-input')

  const slSidebarBtn = $<HTMLButtonElement>('sl-sidebar')
  const slBackBtn = $<HTMLButtonElement>('sl-back')
  const slForwardBtn = $<HTMLButtonElement>('sl-forward')
  const slReloadBtn = $<HTMLButtonElement>('sl-reload')
  const slAddrDisplayEl = $<HTMLButtonElement>('sl-addr-display')
  const slAddrHostEl = $<HTMLElement>('sl-addr-host')
  const slAddrSepEl = $<HTMLElement>('sl-addr-sep')
  const slAddrTitleEl = $<HTMLElement>('sl-addr-title')
  const slAddrFormEl = $<HTMLFormElement>('sl-addr-form')
  const slAddrInputEl = $<HTMLInputElement>('sl-addr-input')
  const slMuteBtn = $<HTMLButtonElement>('sl-mute')
  const slCloseBtn = $<HTMLButtonElement>('sl-close')

  const srBackBtn = $<HTMLButtonElement>('sr-back')
  const srForwardBtn = $<HTMLButtonElement>('sr-forward')
  const srReloadBtn = $<HTMLButtonElement>('sr-reload')
  const srAddrDisplayEl = $<HTMLButtonElement>('sr-addr-display')
  const srAddrHostEl = $<HTMLElement>('sr-addr-host')
  const srAddrSepEl = $<HTMLElement>('sr-addr-sep')
  const srAddrTitleEl = $<HTMLElement>('sr-addr-title')
  const srAddrFormEl = $<HTMLFormElement>('sr-addr-form')
  const srAddrInputEl = $<HTMLInputElement>('sr-addr-input')
  const srFocusBtn = $<HTMLButtonElement>('sr-focus')
  const srMuteBtn = $<HTMLButtonElement>('sr-mute')
  const srCloseBtn = $<HTMLButtonElement>('sr-close')

  sslPopoverEl.innerHTML = ''
  solidRender(() => <SslPopover hostEl={sslPopoverEl} />, sslPopoverEl)

  moreMenuPopoverEl.innerHTML = ''
  solidRender(() => <MoreMenuPopover hostEl={moreMenuPopoverEl} />, moreMenuPopoverEl)

  createRoot(() => {
    createEffect(() => {
      const s = appState()
      if (!s) return
      const tab = activeTab()
      const splitTab = s.splitTabId && s.splitTabId !== s.activeTabId ? s.tabs.find((t) => t.id === s.splitTabId) : undefined
      const isTopbarMode = s.settings.tabLayout === 'topbar'
      const showSidebar = !isTopbarMode && s.settings.sidebarVisible
      const hasSplit = Boolean(tab && splitTab)

      toolbarEl.classList.toggle('with-traffic-lights', !showSidebar && !isTopbarMode)
      splitToolbarEl.classList.toggle('with-traffic-lights', !showSidebar && !isTopbarMode)
      toolbarEl.classList.toggle('hidden', hasSplit)
      splitToolbarEl.classList.toggle('hidden', !hasSplit)

      btnBackEl.disabled = !tab || !tab.canGoBack
      btnForwardEl.disabled = !tab || !tab.canGoForward
      btnReloadEl.disabled = !tab
      setIcon(btnReloadEl, tab?.loading ? 'x' : 'refresh', 14)
      btnCopyUrlEl.disabled = !tab
      const zoomPct = tab?.zoomPercent ?? 100
      btnZoomPillEl.classList.toggle('hidden', !tab || zoomPct === 100)
      btnZoomPillEl.textContent = `${zoomPct}%`
      btnAdblockPillEl.classList.toggle('active', s.settings.adblockEnabled)
      btnAdblockPillEl.title = s.settings.adblockEnabled ? 'Adblocker Active (Click to toggle)' : 'Adblocker Paused'
      updateAddressDisplay(addrHostEl, addrSepEl, addrTitleEl, addrFormEl, addrInputEl, tab)

      if (!tab || !tab.url || (!tab.url.startsWith('https://') && !tab.url.startsWith('http://'))) {
        addrSecBtnEl.classList.add('hidden')
        if (ui.sslPopoverOpen) closeSslPopover()
      } else {
        const isHttps = tab.url.startsWith('https://')
        addrSecBtnEl.classList.remove('hidden')
        addrSecBtnEl.classList.toggle('insecure', !isHttps)
        setIcon(addrSecBtnEl, isHttps ? 'lock' : 'alert-triangle', 13, isHttps ? '' : '<span>Not Secure</span>')
      }

      if (hasSplit && tab && splitTab) {
        slSidebarBtn.classList.toggle('hidden', isTopbarMode)
        slBackBtn.disabled = !tab.canGoBack
        slForwardBtn.disabled = !tab.canGoForward
        setIcon(slReloadBtn, tab.loading ? 'x' : 'refresh', 14)
        setIcon(slMuteBtn, tab.muted ? 'volume-off' : 'volume', 14)
        updateAddressDisplay(slAddrHostEl, slAddrSepEl, slAddrTitleEl, slAddrFormEl, slAddrInputEl, tab)

        srBackBtn.disabled = !splitTab.canGoBack
        srForwardBtn.disabled = !splitTab.canGoForward
        setIcon(srReloadBtn, splitTab.loading ? 'x' : 'refresh', 14)
        setIcon(srMuteBtn, splitTab.muted ? 'volume-off' : 'volume', 14)
        updateAddressDisplay(srAddrHostEl, srAddrSepEl, srAddrTitleEl, srAddrFormEl, srAddrInputEl, splitTab)
      }
    })
  })

  bindAddressBar(addrDisplayEl, addrFormEl, addrInputEl, () => activeTab())
  bindAddressBar(slAddrDisplayEl, slAddrFormEl, slAddrInputEl, () => activeTab())
  bindAddressBar(srAddrDisplayEl, srAddrFormEl, srAddrInputEl, () => {
    const s = appState()
    return s?.tabs.find((t) => t.id === s.splitTabId)
  })

  addrSecBtnEl.onclick = () => (ui.sslPopoverOpen ? closeSslPopover() : openSslPopover())
  btnZoomPillEl.onclick = () => window.enteng.resetZoom()
  btnAdblockPillEl.onclick = () => window.enteng.toggleAdblock()
  btnBackEl.onclick = () => window.enteng.back()
  btnForwardEl.onclick = () => window.enteng.forward()
  btnReloadEl.onclick = () => window.enteng.reload()
  btnCopyUrlEl.onclick = () => window.enteng.copyURL()
  btnMoreMenuEl.onclick = () => toggleMoreMenu()

  slSidebarBtn.onclick = () => window.enteng.toggleSidebar()
  slBackBtn.onclick = () => window.enteng.back(appState()?.activeTabId || undefined)
  slForwardBtn.onclick = () => window.enteng.forward(appState()?.activeTabId || undefined)
  slReloadBtn.onclick = () => window.enteng.reload(appState()?.activeTabId || undefined)
  slMuteBtn.onclick = () => window.enteng.toggleMute(appState()?.activeTabId || undefined)
  slCloseBtn.onclick = () => {
    const id = appState()?.activeTabId
    if (id) window.enteng.closeTab(id)
  }

  srBackBtn.onclick = () => window.enteng.back(appState()?.splitTabId || undefined)
  srForwardBtn.onclick = () => window.enteng.forward(appState()?.splitTabId || undefined)
  srReloadBtn.onclick = () => window.enteng.reload(appState()?.splitTabId || undefined)
  srFocusBtn.onclick = () => {
    const id = appState()?.splitTabId
    if (id) window.enteng.selectTab(id)
  }
  srMuteBtn.onclick = () => window.enteng.toggleMute(appState()?.splitTabId || undefined)
  srCloseBtn.onclick = () => {
    const id = appState()?.splitTabId
    if (id) window.enteng.toggleSplit(id)
  }
}
