import { $, showToast, syncOverlays, ui } from '../state'

const boostsPopoverEl = $<HTMLElement>('boosts-popover')
const boostHostEl = $<HTMLElement>('boost-host')
const boostDarkSwitchEl = $<HTMLButtonElement>('boost-dark-switch')
const boostCssInputEl = $<HTMLTextAreaElement>('boost-css-input')

const screenshotOverlayEl = $<HTMLElement>('screenshot-overlay')
const screenshotBoxEl = $<HTMLElement>('screenshot-box')
const screenshotDimsEl = $<HTMLElement>('screenshot-dims')
const screenshotToastEl = $<HTMLElement>('screenshot-toast')
const screenshotThumbEl = $<HTMLImageElement>('screenshot-thumb')
const screenshotMetaEl = $<HTMLElement>('screenshot-meta')

let boostCssTimer: ReturnType<typeof setTimeout> | null = null
let activeBoostHost = ''
let dragStart: { x: number; y: number } | null = null
let dragCurrent: { x: number; y: number } | null = null

export function activeHostname (): string | null {
  const activeTab = ui.state?.tabs.find((t) => t.id === ui.state?.activeTabId)
  if (!activeTab?.url || (!activeTab.url.startsWith('http://') && !activeTab.url.startsWith('https://'))) return null
  try {
    return new URL(activeTab.url).hostname.toLowerCase()
  } catch {
    return null
  }
}

export function closeBoostsPopover (): void {
  if (!ui.boostsPopoverOpen) return
  ui.boostsPopoverOpen = false
  boostsPopoverEl.classList.add('hidden')
  syncOverlays()
}

export function toggleBoostsPopover (): void {
  if (ui.boostsPopoverOpen) {
    closeBoostsPopover()
    return
  }
  const host = activeHostname()
  if (!host) {
    showToast('Open a website to use Page Boosts')
    return
  }
  activeBoostHost = host
  const rule = ui.state?.siteBoosts?.[host] || {}
  boostHostEl.textContent = host
  const darkOn = Boolean(rule.darkFilter)
  boostDarkSwitchEl.classList.toggle('on', darkOn)
  boostDarkSwitchEl.setAttribute('aria-checked', String(darkOn))
  boostCssInputEl.value = rule.css || ''

  const anchor = $('btn-boost').getBoundingClientRect()
  boostsPopoverEl.style.left = `${Math.max(12, Math.min(anchor.right - 310, window.innerWidth - 322))}px`
  boostsPopoverEl.classList.remove('hidden')
  ui.boostsPopoverOpen = true
  syncOverlays()
}

function emitBoostUpdate (): void {
  if (!activeBoostHost) return
  const darkFilter = boostDarkSwitchEl.classList.contains('on')
  const css = boostCssInputEl.value
  window.enteng.updateBoost(activeBoostHost, { darkFilter, css })
}

export function closeAreaScreenshot (): void {
  if (!ui.screenshotOpen) return
  dragStart = null
  dragCurrent = null
  ui.screenshotOpen = false
  screenshotOverlayEl.classList.add('hidden')
  screenshotBoxEl.classList.add('hidden')
  syncOverlays()
}

export function hideScreenshotToast (): void {
  if (!ui.screenshotToastOpen) return
  ui.screenshotToastOpen = false
  screenshotToastEl.classList.add('hidden')
  syncOverlays()
}

export function startAreaScreenshot (): void {
  if (!ui.state?.activeTabId) {
    showToast('Open a tab first to capture screenshot')
    return
  }
  closeBoostsPopover()
  hideScreenshotToast()
  dragStart = null
  dragCurrent = null
  screenshotBoxEl.classList.add('hidden')
  screenshotDimsEl.textContent = 'Drag to select area (Esc to cancel)'
  screenshotOverlayEl.classList.remove('hidden')
  ui.screenshotOpen = true
  syncOverlays()
}

function updateSelectionBox (): void {
  if (!dragStart || !dragCurrent) return
  const x = Math.min(dragStart.x, dragCurrent.x)
  const y = Math.min(dragStart.y, dragCurrent.y)
  const w = Math.abs(dragCurrent.x - dragStart.x)
  const h = Math.abs(dragCurrent.y - dragStart.y)
  screenshotBoxEl.classList.remove('hidden')
  screenshotBoxEl.style.left = `${x}px`
  screenshotBoxEl.style.top = `${y}px`
  screenshotBoxEl.style.width = `${w}px`
  screenshotBoxEl.style.height = `${h}px`
  screenshotDimsEl.textContent = `${Math.round(w)} × ${Math.round(h)}`
}

export function bindCaptureEvents (): void {
  boostDarkSwitchEl.onclick = () => {
    const next = !boostDarkSwitchEl.classList.contains('on')
    boostDarkSwitchEl.classList.toggle('on', next)
    boostDarkSwitchEl.setAttribute('aria-checked', String(next))
    emitBoostUpdate()
  }
  boostCssInputEl.oninput = () => {
    if (boostCssTimer) clearTimeout(boostCssTimer)
    boostCssTimer = setTimeout(() => emitBoostUpdate(), 180)
  }
  $('boost-reset-btn').onclick = () => {
    boostDarkSwitchEl.classList.remove('on')
    boostDarkSwitchEl.setAttribute('aria-checked', 'false')
    boostCssInputEl.value = ''
    emitBoostUpdate()
    showToast(`Reset Boosts for ${activeBoostHost}`)
  }

  screenshotOverlayEl.onmousedown = (e) => {
    dragStart = { x: e.clientX, y: e.clientY }
    dragCurrent = { x: e.clientX, y: e.clientY }
    updateSelectionBox()
  }
  screenshotOverlayEl.onmousemove = (e) => {
    if (!dragStart) return
    dragCurrent = { x: e.clientX, y: e.clientY }
    updateSelectionBox()
  }
  screenshotOverlayEl.onmouseup = async (e) => {
    if (!dragStart) return
    dragCurrent = { x: e.clientX, y: e.clientY }
    const rect = {
      x: Math.min(dragStart.x, dragCurrent.x),
      y: Math.min(dragStart.y, dragCurrent.y),
      width: Math.abs(dragCurrent.x - dragStart.x),
      height: Math.abs(dragCurrent.y - dragStart.y)
    }
    closeAreaScreenshot()
    if (rect.width < 8 || rect.height < 8) return
    const res = await window.enteng.captureArea(rect)
    if (!res.ok || !res.dataUrl) {
      showToast('Screenshot area must overlap the active page')
      return
    }
    screenshotThumbEl.src = res.dataUrl
    screenshotMetaEl.textContent = `Copied (${res.width}×${res.height})`
    ui.screenshotToastOpen = true
    screenshotToastEl.classList.remove('hidden')
    syncOverlays()
  }

  $('screenshot-save-btn').onclick = async () => {
    const savedPath = await window.enteng.saveScreenshotPng()
    hideScreenshotToast()
    showToast(savedPath ? `Saved to Downloads` : 'Nothing to save')
  }
  $('screenshot-close-btn').onclick = () => hideScreenshotToast()
}
