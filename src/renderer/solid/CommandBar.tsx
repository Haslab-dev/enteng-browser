import { createEffect, createMemo, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { HistoryEntry } from '../../shared/types'
import { evaluateCommandQuery } from '../features/calculator'
import { startAreaScreenshot, toggleBoostsPopover } from './Capture'
import { toggleNotesClipboard } from './NotesClipboard'
import { closeHistoryView, openHistoryView, toggleDownloadsDrawer, toggleReaderMode } from './Overlays'
import { closeSettingsModal, openSettingsModal } from './Settings'
import { $, displayHostFromUrl, faviconForURL, showToast, syncOverlays, ui } from '../state'
import type { CommandCandidate } from '../state'
import { trapFocusInModal } from './a11y'
import { hideFavPreviewImmediate } from './Favorites'
import { Icon } from './Icon'
import { closeSidebarPeekImmediate, closeSpacePopover, hideFolderPeekImmediate } from './Sidebar'
import { appState } from './store'
import { openSavePresetModal, openScratchpad } from './WorkspaceExtra'

const [cmdQuery, setCmdQuery] = createSignal('')
const [cmdSelectedIndex, setCmdSelectedIndex] = createSignal(0)
const [historyMatches, setHistoryMatches] = createSignal<HistoryEntry[]>([])
const [searchSuggestMatches, setSearchSuggestMatches] = createSignal<string[]>([])

let suggestTimer: ReturnType<typeof setTimeout> | null = null
let suggestSeq = 0
let releaseTrap: (() => void) | null = null

export function openCommandBar (initialQuery = ''): void {
  if (ui.settingsOpen) closeSettingsModal()
  closeSidebarPeekImmediate()
  closeSpacePopover()
  hideFavPreviewImmediate()
  hideFolderPeekImmediate()
  ui.commandBarOpen = true
  setCmdSelectedIndex(0)
  setSearchSuggestMatches([])
  setCmdQuery(initialQuery)
  const cmdOverlayEl = $<HTMLElement>('cmd-overlay')
  const cmdInputEl = $<HTMLInputElement>('cmd-input')
  cmdInputEl.value = initialQuery
  cmdOverlayEl.classList.remove('hidden')
  releaseTrap?.()
  releaseTrap = trapFocusInModal(cmdOverlayEl)
  void refreshCommandHistory(initialQuery.trim())
  if (initialQuery.trim()) scheduleSearchSuggestions(initialQuery.trim())
  syncOverlays()
  cmdInputEl.focus()
}

export function closeCommandBar (): void {
  ui.commandBarOpen = false
  if (suggestTimer) {
    clearTimeout(suggestTimer)
    suggestTimer = null
  }
  $<HTMLElement>('cmd-overlay').classList.add('hidden')
  releaseTrap?.()
  releaseTrap = null
  syncOverlays()
}

async function refreshCommandHistory (q: string): Promise<void> {
  const rows = await window.enteng.searchHistory(q, 12)
  setHistoryMatches(rows)
}

function scheduleSearchSuggestions (q: string): void {
  if (suggestTimer) clearTimeout(suggestTimer)
  const clean = q.trim()
  if (!clean || clean.startsWith('>') || clean.includes('://') || evaluateCommandQuery(clean)) {
    setSearchSuggestMatches([])
    return
  }
  const seq = ++suggestSeq
  suggestTimer = setTimeout(async () => {
    const results = await window.enteng.searchSuggestions(clean)
    if (seq !== suggestSeq || !ui.commandBarOpen) return
    setSearchSuggestMatches(results)
  }, 200)
}

type RichCandidate = CommandCandidate & { iconUrl?: string | null; iconName?: string }

const commandCandidates = createMemo<RichCandidate[]>(() => {
  const s = appState()
  const raw = cmdQuery()
  const q = raw.trim()
  const hasSpace = raw.includes(' ')
  const isActionPrefix = q.startsWith('>')
  const lower = (isActionPrefix ? q.slice(1) : q).trim().toLowerCase()
  const tokens = lower.split(/\s+/).filter(Boolean)
  const matchesQuery = (text: string) => tokens.length === 0 || tokens.every((tok) => text.toLowerCase().includes(tok))
  const items: RichCandidate[] = []

  if (q && !isActionPrefix) {
    const calc = evaluateCommandQuery(q)
    if (calc) {
      items.push({
        group: 'Calculator',
        label: calc.display,
        sub: calc.detail,
        iconName: 'sparkles',
        run: () => {
          void navigator.clipboard.writeText(calc.copyValue)
          showToast(`Copied ${calc.copyValue}`)
        }
      })
    }
  }

  const pushSearchAction = () => {
    if (!q || isActionPrefix) return
    const isUrl = !q.includes(' ') && (q.includes('.') || q.startsWith('http') || q.startsWith('localhost'))
    items.push({
      group: 'Action',
      label: isUrl ? `Open ${q}` : q,
      sub: isUrl ? 'Open URL' : 'Google',
      iconName: 'search',
      run: () => {
        closeHistoryView()
        window.enteng.openTab(q)
      }
    })
  }

  // If the user typed a space (multi-word query or trailing space), put Google Search #1
  // while keeping related Tabs / Favorites / History right below it (Dia behavior).
  if (hasSpace) pushSearchAction()

  if (s && !isActionPrefix) {
    for (const t of s.tabs) {
      if (matchesQuery(`${t.title} ${t.url}`)) {
        items.push({
          group: 'Open Tabs',
          label: `${t.sleeping ? '[zzz] ' : ''}${t.title || t.url}`,
          sub: displayHostFromUrl(t.url),
          iconUrl: t.favicon || faviconForURL(t.url),
          run: () => {
            closeHistoryView()
            window.enteng.selectTab(t.id)
          }
        })
      }
    }
    for (const f of s.favorites) {
      if (matchesQuery(`${f.title} ${f.url}`)) {
        items.push({
          group: 'Favorites',
          label: f.title,
          sub: displayHostFromUrl(f.url),
          iconUrl: f.favicon || faviconForURL(f.url),
          run: () => {
            closeHistoryView()
            window.enteng.openShortcut(f.id, f.url, f.title)
          }
        })
      }
    }
    for (const h of historyMatches()) {
      if (!items.some((x) => x.sub === h.url || (x.group === 'Open Tabs' && x.label === h.title))) {
        items.push({
          group: 'History',
          label: h.title || h.url,
          sub: displayHostFromUrl(h.url) || h.url,
          iconUrl: faviconForURL(h.url),
          run: () => {
            closeHistoryView()
            window.enteng.openTab(h.url)
          }
        })
      }
    }
  }

  if (!hasSpace) pushSearchAction()

  if (!isActionPrefix) {
    for (const sug of searchSuggestMatches().slice(0, 4)) {
      if (sug.toLowerCase() !== q.toLowerCase()) {
        items.push({
          group: 'Search Suggestions',
          label: sug,
          sub: 'Search',
          iconName: 'search',
          run: () => {
            closeHistoryView()
            window.enteng.openTab(sug)
          }
        })
      }
    }
  }

  const quickActions: CommandCandidate[] = [
    ...(s && !s.isPrivate
      ? s.spaces
          .filter((sp) => sp.id !== s.activeSpaceId)
          .map((sp) => ({
            group: 'Quick Actions',
            label: `Switch Space: ${sp.name}`,
            sub: 'Space',
            run: () => window.enteng.switchSpace(sp.id)
          }))
      : []),
    {
      group: 'Quick Actions',
      label: s?.splitTabId ? 'Close Split View' : 'Toggle Split View',
      sub: 'Split',
      run: () => {
        if (s?.splitTabId) window.enteng.toggleSplit(s.splitTabId)
        else if (s?.activeTabId) {
          const other = s.tabs.find((t) => t.spaceId === s.activeSpaceId && t.id !== s.activeTabId)
          if (other) window.enteng.toggleSplit(other.id)
          else showToast('Open another tab to split')
        }
      }
    },
    {
      group: 'Quick Actions',
      label: ui.readerOpen ? 'Exit Reader Mode' : 'Toggle Reader Mode',
      sub: '⌘⌥R',
      run: () => void toggleReaderMode(closeSettingsModal)
    },
    {
      group: 'Quick Actions',
      label: 'Page Boosts (Dark Filter / CSS)',
      sub: 'Boost',
      run: () => toggleBoostsPopover()
    },
    {
      group: 'Quick Actions',
      label: 'Capture Area Screenshot',
      sub: '⌘⇧X',
      run: () => startAreaScreenshot()
    },
    {
      group: 'Quick Actions',
      label: 'Open Notes Clipboard (Copy & Paste)',
      sub: '⌘⇧K',
      run: () => toggleNotesClipboard(true)
    },
    {
      group: 'Quick Actions',
      label: 'Open Scratchpad',
      sub: 'Notes',
      run: () => void openScratchpad('overlay', () => { closeSettingsModal(); closeHistoryView() })
    },
    {
      group: 'Quick Actions',
      label: 'Open Scratchpad in Split View',
      sub: 'Split Notes',
      run: () => void openScratchpad('split')
    },
    {
      group: 'Quick Actions',
      label: 'Save Workspace Preset...',
      sub: 'Preset',
      run: () => openSavePresetModal()
    },
    ...(s?.presets || []).map((p) => ({
      group: 'Quick Actions',
      label: `Load Preset: ${p.name}`,
      sub: `${p.tabs.length} tab(s)`,
      run: () => {
        closeHistoryView()
        window.enteng.loadPreset(p.id)
      }
    })),
    { group: 'Quick Actions', label: 'Hard Reload (Bypass Cache)', sub: '⌘⇧R', run: () => window.enteng.hardReload() },
    { group: 'Quick Actions', label: 'View Page Source', sub: '⌘U', run: () => window.enteng.viewSource() },
    {
      group: 'Quick Actions',
      label: 'Clear Current Site Data (Cookies & Storage)',
      sub: 'Dev',
      run: () => {
        void window.enteng.clearOriginData().then((ok) => {
          showToast(ok ? 'Cleared site data & reloaded' : 'Open a website first')
        })
      }
    },
    {
      group: 'Quick Actions',
      label: 'Copy Current Origin',
      sub: 'Dev',
      run: () => {
        const active = s?.tabs.find((t) => t.id === s.activeTabId)
        if (!active?.url) return
        try {
          const origin = new URL(active.url).origin
          void navigator.clipboard.writeText(origin)
          showToast(`Copied ${origin}`)
        } catch {
          showToast('No valid origin')
        }
      }
    },
    { group: 'Quick Actions', label: 'Mute / Unmute Active Tab', sub: 'Audio', run: () => window.enteng.toggleMute() },
    { group: 'Quick Actions', label: 'Sleep All Idle Tabs', sub: '⌘⇧S', run: () => window.enteng.sleepAllIdle() },
    { group: 'Quick Actions', label: 'Open Downloads', sub: '⌘⇧J', run: () => toggleDownloadsDrawer(true) },
    {
      group: 'Quick Actions',
      label: 'Open Browsing History',
      sub: '⌘Y',
      run: () => void openHistoryView(() => { closeSettingsModal(); closeCommandBar() })
    },
    { group: 'Quick Actions', label: 'New Window', sub: '⌘N', run: () => window.enteng.newWindow(false) },
    { group: 'Quick Actions', label: 'New Private Window', sub: '⌘⇧N', run: () => window.enteng.newWindow(true) },
    { group: 'Quick Actions', label: 'Sync Now (Cross-Device)', sub: 'Sync', run: () => void window.enteng.syncNow() },
    { group: 'Quick Actions', label: 'Open Sync & E2EE Settings', sub: 'Sync', run: () => void openSettingsModal('sync') },
    { group: 'Quick Actions', label: 'Open Settings & Migration', sub: '⌘,', run: () => void openSettingsModal('general') }
  ]

  for (const act of quickActions) {
    if (isActionPrefix) {
      if (!lower || act.label.toLowerCase().includes(lower) || act.sub.toLowerCase().includes(lower)) items.push(act)
    } else if (lower && (act.label.toLowerCase().includes(lower) || act.sub.toLowerCase().includes(lower))) {
      items.push(act)
    }
  }
  return items.slice(0, 16)
})

function CommandResults () {
  const candidates = commandCandidates
  const showHeaders = () => {
    const q = cmdQuery().trim()
    return !q || q.startsWith('>')
  }

  return (
    <For each={candidates()}>
      {(item, idx) => {
        const showHeader = () => showHeaders() && (idx() === 0 || candidates()[idx() - 1]?.group !== item.group)
        return (
          <>
            <Show when={showHeader()}>
              <div class="cmd-section">{item.group}</div>
            </Show>
            <button
              class={`cmd-item${idx() === cmdSelectedIndex() ? ' selected' : ''}`}
              onClick={() => {
                closeCommandBar()
                item.run()
              }}
            >
              <span style={{ display: 'flex', 'align-items': 'center', gap: '9px', flex: '1', 'min-width': '0' }}>
                <Show
                  when={item.iconUrl}
                  fallback={<Icon name={item.iconName || 'globe'} size={14} />}
                >
                  {(src) => <img class="tab-favicon" src={src()} alt="" />}
                </Show>
                <span class="tab-title">{item.label}</span>
              </span>
              <span class="cmd-item-sub">{item.sub}</span>
            </button>
          </>
        )
      }}
    </For>
  )
}

export function mountCommandBarSolid (): void {
  const cmdOverlayEl = $<HTMLElement>('cmd-overlay')
  const cmdInputEl = $<HTMLInputElement>('cmd-input')
  const cmdResultsEl = $<HTMLElement>('cmd-results')

  cmdResultsEl.innerHTML = ''
  solidRender(() => <CommandResults />, cmdResultsEl)

  createRoot(() => {
    createEffect(() => {
      const raw = cmdQuery()
      const q = raw.trim()
      const isSearchPhrase = raw.includes(' ') && q && !q.startsWith('>')
      $('cmd-go-btn').textContent = isSearchPhrase ? 'Google ↵' : 'Go ↵'
    })
  })

  cmdOverlayEl.onclick = (e) => {
    if (e.target === cmdOverlayEl) closeCommandBar()
  }
  $('cmd-go-btn').onclick = () => {
    const candidates = commandCandidates()
    const chosen = candidates[cmdSelectedIndex()] || candidates[0]
    if (chosen) {
      closeCommandBar()
      chosen.run()
    }
  }
  cmdInputEl.oninput = () => {
    setCmdSelectedIndex(0)
    const val = cmdInputEl.value
    setCmdQuery(val)
    void refreshCommandHistory(val.trim())
    scheduleSearchSuggestions(val.trim())
  }
  cmdInputEl.onkeydown = (e) => {
    const candidates = commandCandidates()
    if (e.key === 'Escape') {
      closeCommandBar()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (candidates.length > 0) setCmdSelectedIndex((cmdSelectedIndex() + 1) % candidates.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (candidates.length > 0) setCmdSelectedIndex((cmdSelectedIndex() - 1 + candidates.length) % candidates.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const chosen = candidates[cmdSelectedIndex()]
      if (chosen) {
        closeCommandBar()
        chosen.run()
      }
    }
  }
}
