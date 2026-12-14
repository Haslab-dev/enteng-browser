import { createEffect, createRoot } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import { BloatToast } from './BloatToast'
import { CrashOverlay } from './CrashOverlay'
import { memoryStats } from './store'
import { Toast } from './Toast'

export function mountSolidShell (opts: {
  crashOverlayEl: HTMLElement
  bloatToastEl: HTMLElement
  toastEl: HTMLElement
  ramTextEl: HTMLElement
  setMemSummaryEl: HTMLElement
}): void {
  opts.crashOverlayEl.innerHTML = ''
  solidRender(() => <CrashOverlay hostEl={opts.crashOverlayEl} />, opts.crashOverlayEl)

  opts.bloatToastEl.innerHTML = ''
  solidRender(() => <BloatToast hostEl={opts.bloatToastEl} />, opts.bloatToastEl)

  opts.toastEl.innerHTML = ''
  solidRender(() => <Toast hostEl={opts.toastEl} />, opts.toastEl)

  createRoot(() => {
    createEffect(() => {
      const mem = memoryStats()
      if (!mem) return
      opts.ramTextEl.textContent = `${mem.activeTabs}/${mem.activeTabs + mem.sleepingTabs} · ${mem.totalMemoryMB}M`
      opts.setMemSummaryEl.textContent = `${mem.activeTabs} active · ${mem.sleepingTabs} sleeping · ${mem.totalMemoryMB} MB total`
    })
  })
}
