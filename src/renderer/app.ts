import { AppStateSnapshot, BloatWarning, MemoryStats } from '../shared/types'
import { bindCaptureEvents, closeAreaScreenshot, closeBoostsPopover, startAreaScreenshot } from './features/capture'
import { bindCommandBarEvents, closeCommandBar, openCommandBar } from './features/commandBar'
import {
  bindOverlayEvents,
  closeFindBar,
  closeHistoryView,
  closeReaderMode,
  openFindBar,
  openHistoryView,
  renderDownloadsDrawer,
  toggleDownloadsDrawer,
  toggleReaderMode,
  updateDownloadProgressUI
} from './features/overlays'
import { bindSettingsEvents, closeSettingsModal, openSettingsModal, renderSettingsState } from './features/settings'
import { bindSidebarEvents, closeSpacePopover, openSidebarPeek, renderSidebarAndSpaces } from './features/sidebar'
import { initSidebarResize } from './features/sidebarResize'
import { bindToolbarEvents, closeSslPopover, focusActiveAddressBar, renderToolbars } from './features/toolbar'
import {
  bindWorkspaceExtraEvents,
  cancelMruSwitcher,
  closeSavePresetModal,
  closeScratchpad,
  commitMruSwitcher,
  stepMruSwitcher
} from './features/workspaceExtra'
import { tablerIcon } from './icons'
import { $, showToast, syncOverlays, ui } from './state'

const ramTextEl = $<HTMLElement>('ram-text')
const setMemSummaryEl = $<HTMLElement>('set-mem-summary')
const peekOverlayEl = $<HTMLElement>('peek-overlay')
const peekUrlEl = $<HTMLElement>('peek-url')
const permPopoverEl = $<HTMLElement>('perm-popover')
// CR-2026.12-PLATFORM-01 WS-02: crash / hang recovery overlay
const crashOverlayEl = $<HTMLElement>('crash-overlay')
const crashTitleEl = $<HTMLElement>('crash-title')
const crashDescEl = $<HTMLElement>('crash-desc')
const crashReloadBtn = $<HTMLButtonElement>('crash-reload-btn')
const crashCloseBtn = $<HTMLButtonElement>('crash-close-btn')

// CR-2026.12-PLATFORM-01 WS-02: recovery actions for a dead/frozen tab.
crashReloadBtn.onclick = () => {
  const tabId = ui.state?.activeTabId
  if (tabId) window.enteng.reload(tabId)
}
crashCloseBtn.onclick = () => {
  const tabId = ui.state?.activeTabId
  if (tabId) window.enteng.closeTab(tabId)
}
const permPopTitleEl = $<HTMLElement>('perm-pop-title')
const permRememberChkEl = $<HTMLInputElement>('perm-remember-chk')
const emptySearchFormEl = $<HTMLFormElement>('empty-search-form')
const emptySearchInputEl = $<HTMLInputElement>('empty-search-input')
const bloatToastEl = $<HTMLElement>('bloat-toast')
const bloatToastMsgEl = $<HTMLElement>('bloat-toast-msg')
let activeBloatWarning: BloatWarning | null = null

function hideBloatToast (): void {
  activeBloatWarning = null
  ui.bloatToastOpen = false
  bloatToastEl.classList.add('hidden')
  syncOverlays()
}

function showBloatWarning (warn: BloatWarning): void {
  activeBloatWarning = warn
  bloatToastMsgEl.textContent =
    warn.reason === 'cpu'
      ? `"${warn.title}" is sustaining ${warn.cpuPercent}% CPU (${warn.memoryMB} MB RAM)`
      : `"${warn.title}" is using ${warn.memoryMB} MB RAM`
  ui.bloatToastOpen = true
  bloatToastEl.classList.remove('hidden')
  syncOverlays()
}

function updateMemoryUI (mem: MemoryStats): void {
  if (ui.state) ui.state.memory = mem
  ramTextEl.textContent = `${mem.activeTabs}/${mem.activeTabs + mem.sleepingTabs} · ${mem.totalMemoryMB}M`
  setMemSummaryEl.textContent = `${mem.activeTabs} active · ${mem.sleepingTabs} sleeping · ${mem.totalMemoryMB} MB total`
}

function applyTheme (s: AppStateSnapshot): void {
  // CR-2026.12-PLATFORM-01 WS-01: swap the CSS palette when the OS appearance
  // changes. Falls back to dark so older snapshots keep the original look.
  const theme = s.resolvedTheme === 'light' ? 'light' : 'dark'
  if (document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme
  }
}

function render (s: AppStateSnapshot): void {
  ui.state = s
  applyTheme(s)
  if (ui.readerOpen && s.activeTabId !== ui.readerTabId) {
    closeReaderMode()
  }

  const activeTab = s.tabs.find((t) => t.id === s.activeTabId)
  const splitTab = s.splitTabId && s.splitTabId !== s.activeTabId ? s.tabs.find((t) => t.id === s.splitTabId) : undefined

  // CR-2026.12-PLATFORM-01 WS-02: show the recovery card when the active tab's
  // renderer died or froze, instead of leaving an unexplained blank view.
  if (activeTab && (activeTab.crashed || activeTab.unresponsive)) {
    crashTitleEl.textContent = activeTab.crashed
      ? 'This page stopped working'
      : 'This page is not responding'
    crashDescEl.textContent = activeTab.crashed
      ? `${activeTab.title || activeTab.url} crashed. Reload to try again.`
      : `${activeTab.title || activeTab.url} is taking too long. You can reload it now.`
    crashOverlayEl.classList.remove('hidden')
  } else {
    crashOverlayEl.classList.add('hidden')
  }

  $<HTMLElement>('empty-view').classList.toggle(
    'hidden',
    Boolean(s.activeTabId) || ui.historyOpen || ui.readerOpen || ui.scratchpadMode === 'overlay'
  )

  renderSidebarAndSpaces(s, render)
  renderToolbars(s, activeTab, splitTab)
  if (ui.settingsOpen) renderSettingsState(s) // CR-001: skip while modal is closed
  updateMemoryUI(s.memory)

  if (s.peekUrl) {
    peekUrlEl.textContent = s.peekUrl
    peekOverlayEl.classList.remove('hidden')
  } else {
    peekOverlayEl.classList.add('hidden')
  }

  if (s.pendingPermission) {
    const p = s.pendingPermission
    permPopTitleEl.textContent = `${p.host} wants to access ${p.label}`
    permRememberChkEl.checked = true
    const rect = $('addr-wrap').getBoundingClientRect()
    permPopoverEl.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 310))}px`
    permPopoverEl.classList.remove('hidden')
  } else {
    permPopoverEl.classList.add('hidden')
  }

  const hasActiveDl = s.downloads.some((d) => d.state === 'progressing')
  $<HTMLElement>('dl-active-dot').classList.toggle('hidden', !hasActiveDl)
  $<HTMLElement>('downloads-bar').classList.add('hidden')
  if (ui.downloadsDrawerOpen) {
    renderDownloadsDrawer(s.downloads)
  }

  syncOverlays()
}

/* ================= FEATURE EVENT WIRING ================= */
bindSidebarEvents(openCommandBar)
initSidebarResize()
bindToolbarEvents()
bindCaptureEvents()
bindCommandBarEvents()
bindWorkspaceExtraEvents()
bindSettingsEvents(closeCommandBar)
bindOverlayEvents(
  () => {
    if (ui.settingsOpen) closeSettingsModal()
    if (ui.commandBarOpen) closeCommandBar()
  },
  () => {
    if (ui.settingsOpen) closeSettingsModal()
    if (ui.commandBarOpen) closeCommandBar()
  }
)

$('perm-allow-btn').onclick = () => {
  if (!ui.state?.pendingPermission) return
  window.enteng.respondPermission({
    id: ui.state.pendingPermission.id,
    allow: true,
    remember: permRememberChkEl.checked
  })
}
$('perm-block-btn').onclick = () => {
  if (!ui.state?.pendingPermission) return
  window.enteng.respondPermission({
    id: ui.state.pendingPermission.id,
    allow: false,
    remember: permRememberChkEl.checked
  })
}
$('peek-close').onclick = () => window.enteng.closePeek()
$('peek-expand').onclick = () => window.enteng.expandPeek()
$('bloat-sleep-btn').onclick = () => {
  if (!activeBloatWarning) return
  const tabId = activeBloatWarning.tabId
  hideBloatToast()
  if (ui.state?.activeTabId === tabId) {
    showToast('Switch away from active tab before sleeping')
    return
  }
  window.enteng.sleepTab(tabId)
  showToast('Tab slept to free RAM')
}
$('bloat-reload-btn').onclick = () => {
  if (!activeBloatWarning) return
  const tabId = activeBloatWarning.tabId
  hideBloatToast()
  window.enteng.reload(tabId)
}
$('bloat-ignore-btn').onclick = () => {
  if (!activeBloatWarning) return
  window.enteng.ignoreBloatTab(activeBloatWarning.tabId)
  hideBloatToast()
}
peekOverlayEl.onclick = (e) => {
  if (e.target === peekOverlayEl) window.enteng.closePeek()
}
emptySearchFormEl.onsubmit = (e) => {
  e.preventDefault()
  const val = emptySearchInputEl.value.trim()
  if (val) {
    window.enteng.openTab(val)
    emptySearchInputEl.value = ''
  }
}

window.addEventListener('mousedown', (e) => {
  const target = e.target as HTMLElement | null
  if (ui.spacePopoverOpen && !$('space-popover').contains(target) && !target?.closest('.space-badge')) {
    closeSpacePopover()
  }
  if (ui.sslPopoverOpen && !$('ssl-popover').contains(target) && !target?.closest('#addr-sec-btn')) {
    closeSslPopover()
  }
  if (ui.boostsPopoverOpen && !$('boosts-popover').contains(target) && !target?.closest('#btn-boost')) {
    closeBoostsPopover()
  }
  if (
    ui.downloadsDrawerOpen &&
    !$('downloads-drawer').contains(target) &&
    !target?.closest('#btn-downloads') &&
    !target?.closest('#tb-downloads')
  ) {
    toggleDownloadsDrawer(false)
  }
})

window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey
  const key = e.key.toLowerCase()
  if (e.ctrlKey && key === 'tab') {
    e.preventDefault()
    stepMruSwitcher(e.shiftKey)
    return
  }
  if (e.key === 'Escape') {
    if (ui.mruOpen) cancelMruSwitcher()
    else if (ui.presetModalOpen) closeSavePresetModal()
    else if (ui.screenshotOpen) closeAreaScreenshot()
    else if (ui.commandBarOpen) closeCommandBar()
    else if (ui.settingsOpen) closeSettingsModal()
    else if (ui.downloadsDrawerOpen) toggleDownloadsDrawer(false)
    else if (ui.boostsPopoverOpen) closeBoostsPopover()
    else if (ui.sslPopoverOpen) closeSslPopover()
    else if (ui.spacePopoverOpen) closeSpacePopover()
    else if (ui.findBarOpen) closeFindBar()
    else if (ui.readerOpen) closeReaderMode()
    else if (ui.scratchpadMode !== 'closed') closeScratchpad()
    else if (ui.historyOpen) closeHistoryView()
    else if (ui.state?.peekUrl) window.enteng.closePeek()
    return
  }
  if (!mod) return
  if ((key === 'r' || e.code === 'KeyR') && e.altKey && !e.shiftKey) {
    e.preventDefault()
    void toggleReaderMode(() => {
      if (ui.settingsOpen) closeSettingsModal()
      if (ui.commandBarOpen) closeCommandBar()
    })
  } else if ((key === 'x' && e.shiftKey && !e.altKey) || ((key === 's' || e.code === 'KeyS') && e.altKey && !e.shiftKey)) {
    e.preventDefault()
    startAreaScreenshot()
  } else if (!e.shiftKey && !e.altKey && /^[1-8]$/.test(key)) {
    e.preventDefault()
    window.enteng.jumpFavorite(Number(key) - 1)
  } else if (!e.shiftKey && !e.altKey && key === '9') {
    e.preventDefault()
    window.enteng.jumpLastTab()
  } else if (key === 't' && !e.shiftKey) {
    e.preventDefault()
    openCommandBar()
  } else if (key === 't' && e.shiftKey) {
    e.preventDefault()
    window.enteng.reopenClosedTab()
  } else if (key === 's' && !e.shiftKey) {
    e.preventDefault()
    window.enteng.toggleSidebar()
  } else if (key === 'l' && !e.shiftKey) {
    e.preventDefault()
    focusActiveAddressBar()
  } else if (key === 'y' && !e.shiftKey) {
    e.preventDefault()
    void openHistoryView(() => {
      if (ui.settingsOpen) closeSettingsModal()
      if (ui.commandBarOpen) closeCommandBar()
    })
  } else if (key === 'j' && e.shiftKey) {
    e.preventDefault()
    toggleDownloadsDrawer()
  } else if (key === 'n' && !e.shiftKey) {
    e.preventDefault()
    window.enteng.newWindow(false)
  } else if (key === 'n' && e.shiftKey) {
    e.preventDefault()
    window.enteng.newWindow(true)
  } else if (key === ',' && !e.shiftKey) {
    e.preventDefault()
    void openSettingsModal('general', closeCommandBar)
  }
})

window.addEventListener('keyup', (e) => {
  if (e.key === 'Control' && ui.mruOpen) commitMruSwitcher()
})
window.addEventListener('blur', () => {
  if (ui.mruOpen) commitMruSwitcher()
})

window.enteng.onShortcut('shortcut:commandBar', () => openCommandBar())
window.enteng.onShortcut('shortcut:mruStep', (reverse) => stepMruSwitcher(Boolean(reverse)))
window.enteng.onShortcut('shortcut:mruCommit', () => commitMruSwitcher())
window.enteng.onShortcut('shortcut:settings', () => void openSettingsModal('general', closeCommandBar))
window.enteng.onShortcut('shortcut:history', () =>
  void openHistoryView(() => {
    if (ui.settingsOpen) closeSettingsModal()
    if (ui.commandBarOpen) closeCommandBar()
  })
)
window.enteng.onShortcut('shortcut:downloads', () => toggleDownloadsDrawer())
window.enteng.onShortcut('shortcut:screenshot', () => startAreaScreenshot())
window.enteng.onShortcut('shortcut:reader', () =>
  void toggleReaderMode(() => {
    if (ui.settingsOpen) closeSettingsModal()
    if (ui.commandBarOpen) closeCommandBar()
  })
)
window.enteng.onShortcut('shortcut:addressBar', () => focusActiveAddressBar())
window.enteng.onShortcut('shortcut:closeActiveTab', () => {
  if (ui.state?.peekUrl) {
    window.enteng.closePeek()
    return
  }
  if (ui.readerOpen) {
    closeReaderMode()
    return
  }
  if (ui.historyOpen) {
    closeHistoryView()
    return
  }
  if (ui.state?.activeTabId) window.enteng.closeTab(ui.state.activeTabId)
})
window.enteng.onShortcut('shortcut:find', () => openFindBar())
window.enteng.onShortcut('shortcut:reload', () => window.enteng.reload())
window.enteng.onShortcut('shortcut:devtools', () => window.enteng.toggleDevTools())
window.enteng.onShortcut('shortcut:toast', (msg) => {
  if (typeof msg === 'string') showToast(msg)
})
window.enteng.onShortcut('shortcut:renameFolder', (folderId) => {
  if (typeof folderId === 'string') {
    ui.renamingFolderId = folderId
    if (ui.state) render(ui.state)
  }
})
window.enteng.onShortcut('shortcut:leftEdgeHover', () => openSidebarPeek())

document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
  const name = el.getAttribute('data-icon') || 'folder'
  const size = Number(el.getAttribute('data-size')) || 15
  el.innerHTML = tablerIcon(name, size)
})

window.enteng.onState((s) => render(s))
window.enteng.onMemory((mem) => updateMemoryUI(mem))
window.enteng.onDownloadProgress((dl) => updateDownloadProgressUI(dl))
window.enteng.onBloatWarning((warn) => showBloatWarning(warn))
void window.enteng.getState().then((s) => render(s))
