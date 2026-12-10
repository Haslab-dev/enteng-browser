import { AppStateSnapshot, TabState } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, escapeHTML, showToast, syncOverlays, ui } from '../state'
import { activeHostname, startAreaScreenshot, toggleBoostsPopover } from './capture'

const toolbarEl = $<HTMLElement>('toolbar')
const splitToolbarEl = $<HTMLElement>('split-toolbar')
const btnBackEl = $<HTMLButtonElement>('btn-back')
const btnForwardEl = $<HTMLButtonElement>('btn-forward')
const btnReloadEl = $<HTMLButtonElement>('btn-reload')
const btnAdblockPillEl = $<HTMLButtonElement>('btn-adblock-pill')
const btnPinFavEl = $<HTMLButtonElement>('btn-pin-fav')
const btnReaderEl = $<HTMLButtonElement>('btn-reader')
const btnBoostEl = $<HTMLButtonElement>('btn-boost')
const btnScreenshotEl = $<HTMLButtonElement>('btn-screenshot')
const btnBookmarkEl = $<HTMLButtonElement>('btn-bookmark')
const btnCopyUrlEl = $<HTMLButtonElement>('btn-copy-url')
const btnMuteEl = $<HTMLButtonElement>('btn-mute')
const btnDevToolsEl = $<HTMLButtonElement>('btn-devtools')

const addrSecBtnEl = $<HTMLButtonElement>('addr-sec-btn')
const sslPopoverEl = $<HTMLElement>('ssl-popover')
const sslPopIconEl = $<HTMLElement>('ssl-pop-icon')
const sslPopTitleEl = $<HTMLElement>('ssl-pop-title')
const sslPopHostEl = $<HTMLElement>('ssl-pop-host')
const sslPopDescEl = $<HTMLElement>('ssl-pop-desc')
const sslPopPermsEl = $<HTMLElement>('ssl-pop-perms')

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

export function focusActiveAddressBar (): void {
  if (ui.state?.splitTabId) slAddrDisplayEl.click()
  else addrDisplayEl.click()
}

export function closeSslPopover (): void {
  if (!ui.sslPopoverOpen) return
  ui.sslPopoverOpen = false
  sslPopoverEl.classList.add('hidden')
  syncOverlays()
}

function openSslPopover (): void {
  const activeTab = ui.state?.tabs.find((t) => t.id === ui.state?.activeTabId)
  if (!activeTab?.url) return
  let parsed: URL | null = null
  try {
    parsed = new URL(activeTab.url)
  } catch {
    return
  }
  const isHttps = parsed.protocol === 'https:'
  sslPopIconEl.className = `ssl-pop-icon${isHttps ? '' : ' insecure'}`
  sslPopIconEl.innerHTML = tablerIcon(isHttps ? 'lock' : 'alert-triangle', 15)
  sslPopTitleEl.textContent = isHttps ? 'Connection is secure (HTTPS)' : 'Connection is not secure (HTTP)'
  sslPopHostEl.textContent = parsed.hostname
  sslPopDescEl.textContent = isHttps
    ? 'Traffic between Enteng and this site is encrypted via TLS.'
    : 'Information sent over HTTP is unencrypted. Avoid entering passwords or sensitive data.'

  const origin = parsed.origin.toLowerCase()
  const entries = Object.entries(ui.state?.permissions?.[origin] || {})
  sslPopPermsEl.innerHTML = ''
  if (entries.length === 0) {
    sslPopPermsEl.innerHTML = '<div class="sdesc">No saved site permissions for this origin.</div>'
  } else {
    for (const [permKey, decision] of entries) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;'
      row.innerHTML = `<span class="sdesc" style="margin:0">${escapeHTML(permKey)}: <strong>${escapeHTML(decision)}</strong></span>`
      const revBtn = document.createElement('button')
      revBtn.className = 'pill-btn'
      revBtn.textContent = 'Reset'
      revBtn.onclick = () => {
        window.enteng.revokePermission(origin, permKey)
        closeSslPopover()
      }
      row.appendChild(revBtn)
      sslPopPermsEl.appendChild(row)
    }
  }

  const rect = $('addr-wrap').getBoundingClientRect()
  sslPopoverEl.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 320))}px`
  sslPopoverEl.classList.remove('hidden')
  ui.sslPopoverOpen = true
  syncOverlays()
}

function setIcon (el: HTMLButtonElement, name: string, size: number, suffix = ''): void {
  // CR-001: skip innerHTML re-parse when the icon is unchanged (runs on every state push)
  if (el.dataset.icon === name + suffix) return
  el.dataset.icon = name + suffix
  el.innerHTML = tablerIcon(name, size) + suffix
}

function updateSecurityBadge (tab?: TabState): void {
  if (!tab || !tab.url || (!tab.url.startsWith('https://') && !tab.url.startsWith('http://'))) {
    addrSecBtnEl.classList.add('hidden')
    if (ui.sslPopoverOpen) closeSslPopover()
    return
  }
  const isHttps = tab.url.startsWith('https://')
  addrSecBtnEl.classList.remove('hidden')
  addrSecBtnEl.classList.toggle('insecure', !isHttps)
  setIcon(addrSecBtnEl, isHttps ? 'lock' : 'alert-triangle', 13, isHttps ? '' : '<span>Not Secure</span>')
}

export function renderToolbars (s: AppStateSnapshot, activeTab?: TabState, splitTab?: TabState): void {
  const isTopbarMode = s.settings.tabLayout === 'topbar'
  const showSidebar = !isTopbarMode && s.settings.sidebarVisible
  const hasSplit = Boolean(activeTab && splitTab)

  toolbarEl.classList.toggle('with-traffic-lights', !showSidebar && !isTopbarMode)
  splitToolbarEl.classList.toggle('with-traffic-lights', !showSidebar && !isTopbarMode)
  toolbarEl.classList.toggle('hidden', hasSplit)
  splitToolbarEl.classList.toggle('hidden', !hasSplit)

  btnBackEl.disabled = !activeTab || !activeTab.canGoBack
  btnForwardEl.disabled = !activeTab || !activeTab.canGoForward
  btnReloadEl.disabled = !activeTab
  setIcon(btnReloadEl, activeTab?.loading ? 'x' : 'refresh', 14)
  btnPinFavEl.disabled = !activeTab
  btnReaderEl.disabled = !activeTab
  btnReaderEl.classList.toggle('active', ui.readerOpen && Boolean(activeTab))
  const host = activeHostname()
  const boost = host ? s.siteBoosts?.[host] : undefined
  btnBoostEl.disabled = !host
  btnBoostEl.classList.toggle('active', Boolean(boost?.darkFilter || boost?.css?.trim()))
  btnScreenshotEl.disabled = !activeTab
  btnBookmarkEl.disabled = !activeTab
  btnCopyUrlEl.disabled = !activeTab
  btnMuteEl.disabled = !activeTab
  setIcon(btnMuteEl, activeTab?.muted ? 'volume-off' : 'volume', 15)
  btnDevToolsEl.disabled = !activeTab
  btnAdblockPillEl.classList.toggle('active', s.settings.adblockEnabled)
  btnAdblockPillEl.title = s.settings.adblockEnabled ? 'Adblocker Active (Click to toggle)' : 'Adblocker Paused'
  updateAddressDisplay(addrHostEl, addrSepEl, addrTitleEl, addrFormEl, addrInputEl, activeTab)
  updateSecurityBadge(activeTab)

  if (hasSplit && activeTab && splitTab) {
    slSidebarBtn.classList.toggle('hidden', isTopbarMode)
    slBackBtn.disabled = !activeTab.canGoBack
    slForwardBtn.disabled = !activeTab.canGoForward
    setIcon(slReloadBtn, activeTab.loading ? 'x' : 'refresh', 14)
    setIcon(slMuteBtn, activeTab.muted ? 'volume-off' : 'volume', 14)
    updateAddressDisplay(slAddrHostEl, slAddrSepEl, slAddrTitleEl, slAddrFormEl, slAddrInputEl, activeTab)

    srBackBtn.disabled = !splitTab.canGoBack
    srForwardBtn.disabled = !splitTab.canGoForward
    setIcon(srReloadBtn, splitTab.loading ? 'x' : 'refresh', 14)
    setIcon(srMuteBtn, splitTab.muted ? 'volume-off' : 'volume', 14)
    updateAddressDisplay(srAddrHostEl, srAddrSepEl, srAddrTitleEl, srAddrFormEl, srAddrInputEl, splitTab)
  }
}

export function bindToolbarEvents (): void {
  bindAddressBar(addrDisplayEl, addrFormEl, addrInputEl, () => ui.state?.tabs.find((t) => t.id === ui.state?.activeTabId))
  bindAddressBar(slAddrDisplayEl, slAddrFormEl, slAddrInputEl, () => ui.state?.tabs.find((t) => t.id === ui.state?.activeTabId))
  bindAddressBar(srAddrDisplayEl, srAddrFormEl, srAddrInputEl, () => ui.state?.tabs.find((t) => t.id === ui.state?.splitTabId))

  addrSecBtnEl.onclick = () => (ui.sslPopoverOpen ? closeSslPopover() : openSslPopover())
  btnBoostEl.onclick = () => toggleBoostsPopover()
  btnScreenshotEl.onclick = () => startAreaScreenshot()
  btnAdblockPillEl.onclick = () => window.enteng.toggleAdblock()
  btnBackEl.onclick = () => window.enteng.back()
  btnForwardEl.onclick = () => window.enteng.forward()
  btnReloadEl.onclick = () => window.enteng.reload()
  btnPinFavEl.onclick = () => {
    window.enteng.pinActiveToFavorites()
    showToast('Pinned to Favorites')
  }
  btnBookmarkEl.onclick = () => {
    window.enteng.bookmarkActive()
    showToast('Bookmarked to folder')
  }
  btnCopyUrlEl.onclick = () => window.enteng.copyURL()
  btnMuteEl.onclick = () => window.enteng.toggleMute()
  btnDevToolsEl.onclick = () => window.enteng.toggleDevTools()

  slSidebarBtn.onclick = () => window.enteng.toggleSidebar()
  slBackBtn.onclick = () => window.enteng.back(ui.state?.activeTabId || undefined)
  slForwardBtn.onclick = () => window.enteng.forward(ui.state?.activeTabId || undefined)
  slReloadBtn.onclick = () => window.enteng.reload(ui.state?.activeTabId || undefined)
  slMuteBtn.onclick = () => window.enteng.toggleMute(ui.state?.activeTabId || undefined)
  slCloseBtn.onclick = () => {
    if (ui.state?.activeTabId) window.enteng.closeTab(ui.state.activeTabId)
  }

  srBackBtn.onclick = () => window.enteng.back(ui.state?.splitTabId || undefined)
  srForwardBtn.onclick = () => window.enteng.forward(ui.state?.splitTabId || undefined)
  srReloadBtn.onclick = () => window.enteng.reload(ui.state?.splitTabId || undefined)
  srFocusBtn.onclick = () => {
    if (ui.state?.splitTabId) window.enteng.selectTab(ui.state.splitTabId)
  }
  srMuteBtn.onclick = () => window.enteng.toggleMute(ui.state?.splitTabId || undefined)
  srCloseBtn.onclick = () => {
    if (ui.state?.splitTabId) window.enteng.toggleSplit(ui.state.splitTabId)
  }
}
