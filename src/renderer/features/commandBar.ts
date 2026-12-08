import { HistoryEntry } from '../../shared/types'
import { $, CommandCandidate, displayHostFromUrl, escapeHTML, showToast, syncOverlays, ui } from '../state'
import { evaluateCommandQuery } from './calculator'
import { startAreaScreenshot, toggleBoostsPopover } from './capture'
import { closeHistoryView, openHistoryView, toggleDownloadsDrawer, toggleReaderMode } from './overlays'
import { openSettingsModal, closeSettingsModal } from './settings'
import { closeSidebarPeekImmediate, closeSpacePopover, hideFavPreviewImmediate } from './sidebar'
import { openSavePresetModal, openScratchpad } from './workspaceExtra'

const cmdOverlayEl = $<HTMLElement>('cmd-overlay')
const cmdInputEl = $<HTMLInputElement>('cmd-input')
const cmdResultsEl = $<HTMLElement>('cmd-results')

let cmdSelectedIndex = 0
let historyMatches: HistoryEntry[] = []
let searchSuggestMatches: string[] = []
let suggestTimer: ReturnType<typeof setTimeout> | null = null
let suggestSeq = 0

export function openCommandBar (): void {
  if (ui.settingsOpen) closeSettingsModal()
  closeSidebarPeekImmediate()
  closeSpacePopover()
  hideFavPreviewImmediate()
  ui.commandBarOpen = true
  cmdSelectedIndex = 0
  searchSuggestMatches = []
  cmdOverlayEl.classList.remove('hidden')
  cmdInputEl.value = ''
  void refreshCommandHistory('')
  syncOverlays()
  cmdInputEl.focus()
}

export function closeCommandBar (): void {
  ui.commandBarOpen = false
  if (suggestTimer) {
    clearTimeout(suggestTimer)
    suggestTimer = null
  }
  cmdOverlayEl.classList.add('hidden')
  syncOverlays()
}

async function refreshCommandHistory (q: string): Promise<void> {
  historyMatches = await window.enteng.searchHistory(q, 12)
  renderCommandResults()
}

function scheduleSearchSuggestions (q: string): void {
  if (suggestTimer) clearTimeout(suggestTimer)
  const clean = q.trim()
  if (!clean || clean.startsWith('>') || clean.includes('://') || evaluateCommandQuery(clean)) {
    searchSuggestMatches = []
    renderCommandResults()
    return
  }
  const seq = ++suggestSeq
  suggestTimer = setTimeout(async () => {
    const results = await window.enteng.searchSuggestions(clean)
    if (seq !== suggestSeq || !ui.commandBarOpen) return
    searchSuggestMatches = results
    renderCommandResults()
  }, 200)
}

function getCommandCandidates (): CommandCandidate[] {
  const s = ui.state
  const q = cmdInputEl.value.trim()
  const isActionPrefix = q.startsWith('>')
  const lower = (isActionPrefix ? q.slice(1) : q).trim().toLowerCase()
  const items: CommandCandidate[] = []

  if (q && !isActionPrefix) {
    const calc = evaluateCommandQuery(q)
    if (calc) {
      items.push({
        group: 'Calculator',
        label: calc.display,
        sub: calc.detail,
        run: () => {
          void navigator.clipboard.writeText(calc.copyValue)
          showToast(`Copied ${calc.copyValue}`)
        }
      })
    }
    const isUrl = !q.includes(' ') && (q.includes('.') || q.startsWith('http') || q.startsWith('localhost'))
    items.push({
      group: 'Action',
      label: isUrl ? `Open ${q}` : `Search "${q}"`,
      sub: 'Enter',
      run: () => {
        closeHistoryView()
        window.enteng.openTab(q)
      }
    })
  }

  if (!isActionPrefix && searchSuggestMatches.length > 0) {
    for (const sug of searchSuggestMatches) {
      if (sug.toLowerCase() !== q.toLowerCase()) {
        items.push({
          group: 'Search Suggestions',
          label: sug,
          sub: 'Search',
          run: () => {
            closeHistoryView()
            window.enteng.openTab(sug)
          }
        })
      }
    }
  }

  if (s && !isActionPrefix) {
    for (const t of s.tabs) {
      if (!lower || t.title.toLowerCase().includes(lower) || t.url.toLowerCase().includes(lower)) {
        items.push({
          group: 'Open Tabs',
          label: `${t.sleeping ? '[zzz] ' : ''}${t.title || t.url}`,
          sub: displayHostFromUrl(t.url),
          run: () => {
            closeHistoryView()
            window.enteng.selectTab(t.id)
          }
        })
      }
    }
    for (const f of s.favorites) {
      if (!lower || f.title.toLowerCase().includes(lower) || f.url.toLowerCase().includes(lower)) {
        items.push({
          group: 'Favorites',
          label: f.title,
          sub: displayHostFromUrl(f.url),
          run: () => {
            closeHistoryView()
            window.enteng.openShortcut(f.id, f.url, f.title)
          }
        })
      }
    }
    for (const h of historyMatches) {
      if (!items.some((x) => x.sub === h.url)) {
        items.push({
          group: 'History',
          label: h.title || h.url,
          sub: h.url,
          run: () => {
            closeHistoryView()
            window.enteng.openTab(h.url)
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
    ...((s?.presets || []).map((p) => ({
      group: 'Quick Actions',
      label: `Load Preset: ${p.name}`,
      sub: `${p.tabs.length} tab(s)`,
      run: () => {
        closeHistoryView()
        window.enteng.loadPreset(p.id)
      }
    }))),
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
}

function renderCommandResults (): void {
  const candidates = getCommandCandidates()
  if (cmdSelectedIndex >= candidates.length) cmdSelectedIndex = 0
  cmdResultsEl.innerHTML = ''

  let lastGroup = ''
  candidates.forEach((item, idx) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group
      const hdr = document.createElement('div')
      hdr.className = 'cmd-section'
      hdr.textContent = lastGroup
      cmdResultsEl.appendChild(hdr)
    }
    const btn = document.createElement('button')
    btn.className = `cmd-item${idx === cmdSelectedIndex ? ' selected' : ''}`
    btn.innerHTML = `<span>${escapeHTML(item.label)}</span><span class="cmd-item-sub">${escapeHTML(item.sub)}</span>`
    btn.onclick = () => {
      closeCommandBar()
      item.run()
    }
    cmdResultsEl.appendChild(btn)
  })
}

export function bindCommandBarEvents (): void {
  cmdOverlayEl.onclick = (e) => {
    if (e.target === cmdOverlayEl) closeCommandBar()
  }
  cmdInputEl.oninput = () => {
    cmdSelectedIndex = 0
    const val = cmdInputEl.value.trim()
    void refreshCommandHistory(val)
    scheduleSearchSuggestions(val)
  }
  cmdInputEl.onkeydown = (e) => {
    const candidates = getCommandCandidates()
    if (e.key === 'Escape') {
      closeCommandBar()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (candidates.length > 0) {
        cmdSelectedIndex = (cmdSelectedIndex + 1) % candidates.length
        renderCommandResults()
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (candidates.length > 0) {
        cmdSelectedIndex = (cmdSelectedIndex - 1 + candidates.length) % candidates.length
        renderCommandResults()
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const chosen = candidates[cmdSelectedIndex]
      if (chosen) {
        closeCommandBar()
        chosen.run()
      }
    }
  }
}
