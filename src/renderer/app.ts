import { AppStateSnapshot, BloatWarning, MemoryStats } from '../shared/types'
import { tablerIcon } from './icons'
import { closeAreaScreenshot, closeBoostsPopover, mountCaptureSolid, startAreaScreenshot } from './solid/Capture'
import { closeCommandBar, mountCommandBarSolid, openCommandBar } from './solid/CommandBar'
import { mountSolidShell } from './solid/mount'
import { mountNotesClipboardSolid, toggleNotesClipboard } from './solid/NotesClipboard'
import {
  closeFindBar,
  closeHistoryView,
  closeReaderMode,
  mountOverlaysSolid,
  openFindBar,
  openHistoryView,
  toggleDownloadsDrawer,
  toggleReaderMode,
  updateDownloadProgressUI,
  updateFindResult
} from './solid/Overlays'
import { closeSettingsModal, mountSettingsSolid, openSettingsModal } from './solid/Settings'
import { closeSpacePopover, mountSidebarSolid, openSidebarPeek, triggerFolderRename } from './solid/Sidebar'
import { recordBloatWarning, setAppState, setMemoryStats } from './solid/store'
import { closeMoreMenu, closeSslPopover, focusActiveAddressBar, mountToolbarSolid } from './solid/Toolbar'
import {
  cancelMruSwitcher,
  closeSavePresetModal,
  closeScratchpad,
  commitMruSwitcher,
  mountWorkspaceExtraSolid,
  stepMruSwitcher
} from './solid/WorkspaceExtra'
import { initSidebarResize } from './features/sidebarResize'
import { $, SettingsTabKey, showToast, syncOverlays, ui } from './state'

const ramTextEl = $<HTMLElement>('ram-text')
const setMemSummaryEl = $<HTMLElement>('set-mem-summary')
const peekOverlayEl = $<HTMLElement>('peek-overlay')
const peekUrlEl = $<HTMLElement>('peek-url')
const permPopoverEl = $<HTMLElement>('perm-popover')
const crashOverlayEl = $<HTMLElement>('crash-overlay')
const permPopTitleEl = $<HTMLElement>('perm-pop-title')
const permRememberChkEl = $<HTMLInputElement>('perm-remember-chk')
const emptySearchFormEl = $<HTMLFormElement>('empty-search-form')
const emptySearchInputEl = $<HTMLInputElement>('empty-search-input')
const bloatToastEl = $<HTMLElement>('bloat-toast')
const toastEl = $<HTMLElement>('toast')

mountSolidShell({
  crashOverlayEl,
  bloatToastEl,
  toastEl,
  ramTextEl,
  setMemSummaryEl
})

function showBloatWarning (warn: BloatWarning): void {
  recordBloatWarning(warn)
}

function updateMemoryUI (mem: MemoryStats): void {
  if (ui.state) ui.state.memory = mem
  setMemoryStats(mem)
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
  setAppState(s)
  applyTheme(s)
  if (ui.readerOpen && s.activeTabId !== ui.readerTabId) {
    closeReaderMode()
  }

  const activeTab = s.tabs.find((t) => t.id === s.activeTabId)
  const splitTab = s.splitTabId && s.splitTabId !== s.activeTabId ? s.tabs.find((t) => t.id === s.splitTabId) : undefined

  $<HTMLElement>('empty-view').classList.toggle(
    'hidden',
    Boolean(s.activeTabId) || ui.historyOpen || ui.readerOpen || ui.scratchpadMode === 'overlay'
  )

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

  syncOverlays()
}

/* ================= FEATURE EVENT WIRING ================= */
mountSidebarSolid(openCommandBar)
initSidebarResize()
mountToolbarSolid()
mountCaptureSolid()
mountCommandBarSolid()
mountWorkspaceExtraSolid()
mountNotesClipboardSolid()
mountSettingsSolid(closeCommandBar)
mountOverlaysSolid(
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
peekOverlayEl.onclick = (e) => {
  if (e.target === peekOverlayEl) window.enteng.closePeek()
}
emptySearchInputEl.oninput = () => {
  const val = emptySearchInputEl.value
  if (val) {
    emptySearchInputEl.value = ''
    openCommandBar(val)
  }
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
  if (ui.moreMenuOpen && !$('more-menu-popover').contains(target) && !target?.closest('#btn-more-menu')) {
    closeMoreMenu()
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
  if (ui.notesClipboardOpen && !$('notes-clipboard-drawer').contains(target) && !target?.closest('#btn-more-menu')) {
    toggleNotesClipboard(false)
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
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && /^[1-9]$/.test(key)) {
    const sp = ui.state?.spaces[Number(key) - 1]
    if (sp && !ui.state?.isPrivate) {
      e.preventDefault()
      window.enteng.switchSpace(sp.id)
    }
    return
  }
  if (e.key === 'Escape') {
    if (ui.mruOpen) cancelMruSwitcher()
    else if (ui.presetModalOpen) closeSavePresetModal()
    else if (ui.screenshotOpen) closeAreaScreenshot()
    else if (ui.commandBarOpen) closeCommandBar()
    else if (ui.settingsOpen) closeSettingsModal()
    else if (ui.downloadsDrawerOpen) toggleDownloadsDrawer(false)
    else if (ui.notesClipboardOpen) toggleNotesClipboard(false)
    else if (ui.boostsPopoverOpen) closeBoostsPopover()
    else if (ui.moreMenuOpen) closeMoreMenu()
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
  } else if (key === 'k' && e.shiftKey) {
    e.preventDefault()
    toggleNotesClipboard()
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
window.enteng.onShortcut('shortcut:settings', (payload) => {
  const p = payload as { tab?: SettingsTabKey } | undefined
  const tab: SettingsTabKey = p?.tab === 'vault' ? 'vault' : 'general'
  void openSettingsModal(tab, closeCommandBar)
})
window.enteng.onShortcut('shortcut:history', () =>
  void openHistoryView(() => {
    if (ui.settingsOpen) closeSettingsModal()
    if (ui.commandBarOpen) closeCommandBar()
  })
)
window.enteng.onShortcut('shortcut:downloads', () => toggleDownloadsDrawer())
window.enteng.onShortcut('shortcut:notesClipboard', () => toggleNotesClipboard())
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
    triggerFolderRename(folderId)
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
window.enteng.onFindResult((res) => updateFindResult(res))
window.enteng.onTargetUrl((url) => {
  const pill = $<HTMLElement>('link-preview-pill')
  if (!url) {
    pill.classList.add('hidden')
    pill.textContent = ''
  } else {
    pill.textContent = url
    pill.classList.remove('hidden')
  }
})
void window.enteng.getState().then((s) => render(s))
