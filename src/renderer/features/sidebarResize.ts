// CR-002 follow-up: resizable sidebar with Dia-style favorites column tiers.
// Scheme: widest sidebar → 6 columns (small tiles) → 4 columns → narrowest = 3 columns.
import { $, ui } from '../state'

const SB_MIN = 232
const SB_MAX = 560
let dragging = false
let lastApplied = -1

export function applySidebarWidth (w: number | undefined): void {
  if (dragging) return
  const width = Math.max(SB_MIN, Math.min(SB_MAX, Math.round(w ?? 252)))
  if (width === lastApplied) return
  lastApplied = width
  const sb = $<HTMLElement>('sidebar')
  sb.style.width = `${width}px`
  sb.style.minWidth = `${width}px`
  // Column tiers: ≥380px → 6 cols, ≥300px → 4 cols, else 3 cols
  sb.dataset.cols = width >= 380 ? '6' : width >= 300 ? '4' : '3'
}

export function initSidebarResize (): void {
  const sb = $<HTMLElement>('sidebar')
  const handle = $<HTMLElement>('sb-resize')
  applySidebarWidth(ui.state?.settings.sidebarWidth)

  handle.addEventListener('mousedown', (e) => {
    e.preventDefault()
    dragging = true
    document.body.classList.add('sb-resizing')
    const onMove = (ev: MouseEvent): void => {
      if (!dragging) return
      const width = Math.max(SB_MIN, Math.min(SB_MAX, Math.round(ev.clientX)))
      lastApplied = width
      sb.style.width = `${width}px`
      sb.style.minWidth = `${width}px`
      sb.dataset.cols = width >= 380 ? '6' : width >= 300 ? '4' : '3'
      window.enteng.liveResizeSidebar(width) // live page-view relayout (no persist)
    }
    const onUp = (): void => {
      dragging = false
      document.body.classList.remove('sb-resizing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      const width = Math.max(SB_MIN, Math.min(SB_MAX, Math.round(sb.getBoundingClientRect().width)))
      window.enteng.updateSettings({ sidebarWidth: width }) // persist + final layout
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  })
}
