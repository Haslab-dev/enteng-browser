import { createEffect, createRoot, createSignal } from 'solid-js'
import { $, showToast, syncOverlays, ui } from '../state'
import { activeTab, appState } from './store'

const [boostsOpen, setBoostsOpen] = createSignal(false)
const [activeBoostHost, setActiveBoostHost] = createSignal('')
const [screenshotOpen, setScreenshotOpen] = createSignal(false)
const [screenshotToastOpen, setScreenshotToastOpen] = createSignal(false)

let boostCssTimer: ReturnType<typeof setTimeout> | null = null
let dragStart: { x: number; y: number } | null = null
let dragCurrent: { x: number; y: number } | null = null

export function activeHostname (): string | null {
  const tab = activeTab()
  if (!tab?.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) return null
  try {
    return new URL(tab.url).hostname.toLowerCase()
  } catch {
    return null
  }
}

export function closeBoostsPopover (): void {
  if (!ui.boostsPopoverOpen && !boostsOpen()) return
  ui.boostsPopoverOpen = false
  setBoostsOpen(false)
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
  setActiveBoostHost(host)
  const rule = appState()?.siteBoosts?.[host] || {}
  const boostDarkSwitchEl = $<HTMLButtonElement>('boost-dark-switch')
  const boostCssInputEl = $<HTMLTextAreaElement>('boost-css-input')
  const boostsPopoverEl = $<HTMLElement>('boosts-popover')

  $<HTMLElement>('boost-host').textContent = host
  const darkOn = Boolean(rule.darkFilter)
  boostDarkSwitchEl.classList.toggle('on', darkOn)
  boostDarkSwitchEl.setAttribute('aria-checked', String(darkOn))
  boostCssInputEl.value = rule.css || ''

  const btnBoost = document.getElementById('btn-boost')
  const btnMore = document.getElementById('btn-more-menu')
  const boostRect = btnBoost?.getBoundingClientRect()
  const anchor = boostRect && boostRect.width > 0 ? boostRect : btnMore?.getBoundingClientRect()
  const rightEdge = anchor ? anchor.right : window.innerWidth - 12
  boostsPopoverEl.style.left = `${Math.max(12, Math.min(rightEdge - 310, window.innerWidth - 322))}px`
  ui.boostsPopoverOpen = true
  setBoostsOpen(true)
  syncOverlays()
}

function emitBoostUpdate (): void {
  const host = activeBoostHost()
  if (!host) return
  const darkFilter = $<HTMLButtonElement>('boost-dark-switch').classList.contains('on')
  const css = $<HTMLTextAreaElement>('boost-css-input').value
  window.enteng.updateBoost(host, { darkFilter, css })
}

export function closeAreaScreenshot (): void {
  if (!ui.screenshotOpen && !screenshotOpen()) return
  dragStart = null
  dragCurrent = null
  ui.screenshotOpen = false
  setScreenshotOpen(false)
  $<HTMLElement>('screenshot-box').classList.add('hidden')
  syncOverlays()
}

export function hideScreenshotToast (): void {
  if (!ui.screenshotToastOpen && !screenshotToastOpen()) return
  ui.screenshotToastOpen = false
  setScreenshotToastOpen(false)
  syncOverlays()
}

export function startAreaScreenshot (): void {
  if (!appState()?.activeTabId) {
    showToast('Open a tab first to capture screenshot')
    return
  }
  closeBoostsPopover()
  hideScreenshotToast()
  dragStart = null
  dragCurrent = null
  $<HTMLElement>('screenshot-box').classList.add('hidden')
  $<HTMLElement>('screenshot-dims').textContent = 'Drag to select area (Esc to cancel)'
  ui.screenshotOpen = true
  setScreenshotOpen(true)
  syncOverlays()
}

function updateSelectionBox (): void {
  if (!dragStart || !dragCurrent) return
  const screenshotBoxEl = $<HTMLElement>('screenshot-box')
  const screenshotDimsEl = $<HTMLElement>('screenshot-dims')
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

export function mountCaptureSolid (): void {
  const boostsPopoverEl = $<HTMLElement>('boosts-popover')
  const boostDarkSwitchEl = $<HTMLButtonElement>('boost-dark-switch')
  const boostCssInputEl = $<HTMLTextAreaElement>('boost-css-input')
  const screenshotOverlayEl = $<HTMLElement>('screenshot-overlay')
  const screenshotToastEl = $<HTMLElement>('screenshot-toast')
  const screenshotThumbEl = $<HTMLImageElement>('screenshot-thumb')
  const screenshotMetaEl = $<HTMLElement>('screenshot-meta')

  // Reactively toggle visibility of capture overlays
  createRoot(() => {
    createEffect(() => boostsPopoverEl.classList.toggle('hidden', !boostsOpen()))
    createEffect(() => screenshotOverlayEl.classList.toggle('hidden', !screenshotOpen()))
    createEffect(() => screenshotToastEl.classList.toggle('hidden', !screenshotToastOpen()))
  })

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
    showToast(`Reset Boosts for ${activeBoostHost()}`)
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
    setScreenshotToastOpen(true)
    syncOverlays()
  }

  $('screenshot-save-btn').onclick = async () => {
    const savedPath = await window.enteng.saveScreenshotPng()
    hideScreenshotToast()
    showToast(savedPath ? 'Saved to Downloads' : 'Nothing to save')
  }
  $('screenshot-close-btn').onclick = () => hideScreenshotToast()
}
