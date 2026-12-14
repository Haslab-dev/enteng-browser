import { createMemo, createSignal } from 'solid-js'
import { AppStateSnapshot, BloatWarning, MemoryStats, TabState } from '../../shared/types'

export const [appState, setAppState] = createSignal<AppStateSnapshot | null>(null)
export const [memoryStats, setMemoryStats] = createSignal<MemoryStats | null>(null)
export const [activeBloatWarning, setActiveBloatWarning] = createSignal<BloatWarning | null>(null)
export const [bloatWarningsByTab, setBloatWarningsByTab] = createSignal<Record<string, BloatWarning>>({})
export const [toastMessage, setToastMessage] = createSignal<string | null>(null)

let bloatShowTimer: ReturnType<typeof setTimeout> | null = null
let bloatHideTimer: ReturnType<typeof setTimeout> | null = null

export function recordBloatWarning (warn: BloatWarning): void {
  setBloatWarningsByTab((prev) => ({ ...prev, [warn.tabId]: warn }))
}

export function clearBloatWarning (tabId: string): void {
  setBloatWarningsByTab((prev) => {
    if (!(tabId in prev)) return prev
    const next = { ...prev }
    delete next[tabId]
    return next
  })
  if (activeBloatWarning()?.tabId === tabId) setActiveBloatWarning(null)
}

export function cancelHideTabBloatToast (): void {
  if (bloatHideTimer) {
    clearTimeout(bloatHideTimer)
    bloatHideTimer = null
  }
}

export function scheduleShowTabBloatToast (tabId: string): void {
  cancelHideTabBloatToast()
  if (bloatShowTimer) clearTimeout(bloatShowTimer)
  bloatShowTimer = setTimeout(() => {
    bloatShowTimer = null
    const warn = bloatWarningsByTab()[tabId]
    const tab = appState()?.tabs.find((t) => t.id === tabId)
    if (!warn || !tab || tab.sleeping) return
    setActiveBloatWarning(warn)
  }, 380)
}

export function scheduleHideTabBloatToast (): void {
  if (bloatShowTimer) {
    clearTimeout(bloatShowTimer)
    bloatShowTimer = null
  }
  cancelHideTabBloatToast()
  bloatHideTimer = setTimeout(() => {
    bloatHideTimer = null
    setActiveBloatWarning(null)
  }, 220)
}

export const activeTab = createMemo<TabState | undefined>(() => {
  const s = appState()
  if (!s?.activeTabId) return undefined
  return s.tabs.find((t) => t.id === s.activeTabId)
})

let toastTimer: ReturnType<typeof setTimeout> | null = null

export function showSolidToast (msg: string): void {
  setToastMessage(msg)
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => setToastMessage(null), 2200)
}
