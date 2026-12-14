import { createEffect } from 'solid-js'
import { activeTab, appState } from './store'

export function CrashOverlay (props: { hostEl: HTMLElement }) {
  const isCrashedOrHung = () => {
    const t = activeTab()
    return Boolean(t && (t.crashed || t.unresponsive))
  }

  createEffect(() => {
    props.hostEl.classList.toggle('hidden', !isCrashedOrHung())
  })

  const title = () => (activeTab()?.crashed ? 'This page stopped working' : 'This page is not responding')

  const desc = () => {
    const t = activeTab()
    if (!t) return ''
    const label = t.title || t.url
    return t.crashed
      ? `${label} crashed. Reload to try again.`
      : `${label} is taking too long. You can reload it now.`
  }

  const handleReload = () => {
    const tabId = appState()?.activeTabId
    if (tabId) window.enteng.reload(tabId)
  }

  const handleClose = () => {
    const tabId = appState()?.activeTabId
    if (tabId) window.enteng.closeTab(tabId)
  }

  return (
    <div class="crash-card">
      <div class="crash-icon" id="crash-icon">!</div>
      <div class="crash-title" id="crash-title">{title()}</div>
      <div class="crash-desc" id="crash-desc">{desc()}</div>
      <div class="tb-group crash-actions">
        <button id="crash-reload-btn" class="pill-btn primary-green" type="button" onClick={handleReload}>
          Reload Page
        </button>
        <button id="crash-close-btn" class="pill-btn" type="button" onClick={handleClose}>
          Close Tab
        </button>
      </div>
    </div>
  )
}
