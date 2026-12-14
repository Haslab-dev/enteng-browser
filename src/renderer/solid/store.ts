import { createMemo, createSignal } from 'solid-js'
import { AppStateSnapshot, BloatWarning, MemoryStats, TabState } from '../../shared/types'

export const [appState, setAppState] = createSignal<AppStateSnapshot | null>(null)
export const [memoryStats, setMemoryStats] = createSignal<MemoryStats | null>(null)
export const [activeBloatWarning, setActiveBloatWarning] = createSignal<BloatWarning | null>(null)
export const [toastMessage, setToastMessage] = createSignal<string | null>(null)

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
