import { createEffect } from 'solid-js'
import { syncOverlays, ui } from '../state'
import { activeBloatWarning, setActiveBloatWarning, showSolidToast } from './store'

export function BloatToast (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const warn = activeBloatWarning()
    ui.bloatToastOpen = Boolean(warn)
    props.hostEl.classList.toggle('hidden', !warn)
    syncOverlays()
  })

  const msg = () => {
    const warn = activeBloatWarning()
    if (!warn) return ''
    return warn.reason === 'cpu'
      ? `"${warn.title}" is sustaining ${warn.cpuPercent}% CPU (${warn.memoryMB} MB RAM)`
      : `"${warn.title}" is using ${warn.memoryMB} MB RAM`
  }

  const handleSleep = () => {
    const warn = activeBloatWarning()
    if (!warn) return
    const tabId = warn.tabId
    setActiveBloatWarning(null)
    if (ui.state?.activeTabId === tabId) {
      showSolidToast('Switch away from active tab before sleeping')
      return
    }
    window.enteng.sleepTab(tabId)
    showSolidToast('Tab slept to free RAM')
  }

  const handleReload = () => {
    const warn = activeBloatWarning()
    if (!warn) return
    const tabId = warn.tabId
    setActiveBloatWarning(null)
    window.enteng.reload(tabId)
  }

  const handleIgnore = () => {
    const warn = activeBloatWarning()
    if (!warn) return
    window.enteng.ignoreBloatTab(warn.tabId)
    setActiveBloatWarning(null)
  }

  return (
    <>
      <div class="bloat-toast-msg" id="bloat-toast-msg">{msg()}</div>
      <div class="bloat-toast-actions">
        <button id="bloat-sleep-btn" class="pill-btn primary-green" type="button" onClick={handleSleep}>
          Sleep Tab
        </button>
        <button id="bloat-reload-btn" class="pill-btn" type="button" onClick={handleReload}>
          Reload
        </button>
        <button id="bloat-ignore-btn" class="pill-btn" type="button" onClick={handleIgnore}>
          Ignore
        </button>
      </div>
    </>
  )
}
