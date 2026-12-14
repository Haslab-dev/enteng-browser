import { WebContents } from 'electron'
import { BrowserWindowController } from './browserTypes'

export function attachTabShortcutInterceptor (bm: BrowserWindowController, wc: WebContents): void {
  wc.on('before-input-event', (event, input) => {
    const key = input.key.toLowerCase()
    if (input.type === 'keyUp') {
      if (input.key === 'Control' || input.code.startsWith('Control')) {
        if (!bm.uiView.webContents.isDestroyed()) {
          bm.uiView.webContents.send('shortcut:mruCommit')
        }
      }
      return
    }
    if (input.type !== 'keyDown') return
    const mod = process.platform === 'darwin' ? input.meta : input.control

    if (key === 'escape' && bm.peekUrl) { // CR-001: direct field read — buildSnapshot() here serialized all state per keystroke
      event.preventDefault()
      bm.closePeek()
      return
    }
    if (input.control && key === 'tab') {
      event.preventDefault()
      bm.sendShortcut('shortcut:mruStep', Boolean(input.shift))
      return
    }
    if (input.control && !input.meta && !input.alt && !input.shift && /^[1-9]$/.test(key)) {
      const target = bm.services.shared.spaces[Number(key) - 1]
      if (target && !bm.isPrivate) {
        event.preventDefault()
        bm.switchSpace(target.id)
      }
      return
    }
    if (!mod) return

    const focusUI = (channel: string, payload?: unknown) => bm.sendShortcut(channel, payload)

    if (key === 't' && !input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:commandBar')
    } else if (key === 't' && input.shift && !input.alt) {
      event.preventDefault()
      bm.reopenLastClosedTab()
    } else if (key === 's' && !input.shift && !input.alt) {
      event.preventDefault()
      bm.toggleSidebar()
    } else if (key === 's' && input.shift && !input.alt) {
      event.preventDefault()
      const count = bm.sleepIdleTabs(true)
      focusUI('shortcut:toast', count > 0 ? `Slept ${count} idle tab(s)` : 'No idle tabs to sleep')
    } else if (key === 'l' && !input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:addressBar')
    } else if (key === 'w' && !input.shift && !input.alt) {
      event.preventDefault()
      if (bm.peekUrl) bm.closePeek()
      else if (bm.activeTabId) bm.closeTab(bm.activeTabId)
    } else if (key === 'f' && !input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:find')
    } else if (key === 'c' && input.shift && !input.alt) {
      event.preventDefault()
      const copied = bm.copyActiveURL()
      if (copied) focusUI('shortcut:toast', 'URL copied to clipboard')
    } else if (key === ',' && !input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:settings')
    } else if (key === 'y' && !input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:history')
    } else if (key === 'j' && input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:downloads')
    } else if (key === 'k' && input.shift && !input.alt) {
      event.preventDefault()
      focusUI('shortcut:notesClipboard')
    } else if (key === 'p' && !input.shift && !input.alt) {
      event.preventDefault()
      bm.printActiveTab()
    } else if (key === 'p' && input.shift && !input.alt) {
      event.preventDefault()
      void bm.exportActivePDF()
    } else if (key === 'n' && !input.shift && !input.alt) {
      event.preventDefault()
      void bm.services.createWindow({ isPrivate: false })
    } else if (key === 'n' && input.shift && !input.alt) {
      event.preventDefault()
      void bm.services.createWindow({ isPrivate: true })
    } else if ((key === 'r' || input.code === 'KeyR') && input.shift && !input.alt) {
      event.preventDefault()
      if (!wc.isDestroyed()) wc.reloadIgnoringCache()
    } else if ((key === 'u' || input.code === 'KeyU') && !input.shift && !input.alt) {
      event.preventDefault()
      const u = wc.getURL()
      if (u && !u.startsWith('view-source:')) bm.openTab(`view-source:${u}`, true)
    } else if ((key === 'i' || input.code === 'KeyI') && input.alt && !input.shift) {
      event.preventDefault()
      if (wc.isDevToolsOpened()) wc.closeDevTools()
      else wc.openDevTools({ mode: 'detach' })
    } else if ((key === 'r' || input.code === 'KeyR') && input.alt && !input.shift) {
      event.preventDefault()
      focusUI('shortcut:reader')
    } else if (
      (key === 'x' && input.shift && !input.alt) ||
      ((key === 's' || input.code === 'KeyS') && input.alt && !input.shift)
    ) {
      event.preventDefault()
      focusUI('shortcut:screenshot')
    } else if (!input.shift && !input.alt && /^[1-8]$/.test(key)) {
      event.preventDefault()
      bm.openFavoriteByIndex(Number(key) - 1)
    } else if (!input.shift && !input.alt && key === '9') {
      event.preventDefault()
      bm.activateLastTodayTab()
    } else if ((key === '=' || key === '+') && !input.alt) {
      event.preventDefault()
      bm.adjustZoom(0.5)
    } else if (key === '-' && !input.alt) {
      event.preventDefault()
      bm.adjustZoom(-0.5)
    } else if (key === '0' && !input.alt) {
      event.preventDefault()
      bm.adjustZoom(0, true)
    }
  })
}
