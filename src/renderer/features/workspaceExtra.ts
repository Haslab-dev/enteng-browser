import { TabState } from '../../shared/types'
import { $, displayHostFromUrl, escapeHTML, faviconForURL, showToast, syncOverlays, ui } from '../state'

const mruSwitcherEl = $<HTMLElement>('mru-switcher')
const mruListEl = $<HTMLElement>('mru-list')

const scratchpadPaneEl = $<HTMLElement>('scratchpad-pane')
const scratchpadEditorEl = $<HTMLTextAreaElement>('scratchpad-editor')
const scratchpadPreviewEl = $<HTMLElement>('scratchpad-preview')
const scratchpadPreviewBtn = $<HTMLButtonElement>('scratchpad-preview-btn')
const scratchpadSplitBtn = $<HTMLButtonElement>('scratchpad-split-btn')

const presetOverlayEl = $<HTMLElement>('preset-overlay')
const presetNameInputEl = $<HTMLInputElement>('preset-name-input')

let mruCandidates: TabState[] = []
let mruIndex = 0
let scratchpadPreviewOn = false
let scratchpadSaveTimer: ReturnType<typeof setTimeout> | null = null

/* ================= CR-21: CTRL+TAB MRU TAB SWITCHER ================= */
function buildMruCandidates (): TabState[] {
  const s = ui.state
  if (!s) return []
  const spaceTabs = s.tabs.filter((t) => t.spaceId === s.activeSpaceId)
  const byId = new Map(spaceTabs.map((t) => [t.id, t]))
  const ordered: TabState[] = []
  for (const id of s.mruTabIds || []) {
    const tab = byId.get(id)
    if (tab) ordered.push(tab)
  }
  for (const tab of spaceTabs) {
    if (!ordered.some((o) => o.id === tab.id)) ordered.push(tab)
  }
  return ordered.slice(0, 6)
}

function renderMruList (): void {
  mruListEl.innerHTML = ''
  const activeId = ui.state?.activeTabId
  mruCandidates.forEach((tab, idx) => {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = `mru-item${idx === mruIndex ? ' selected' : ''}`
    const iconUrl = tab.favicon || faviconForURL(tab.url)
    const host = displayHostFromUrl(tab.url)
    const badge = tab.id === activeId ? 'Active' : tab.sleeping ? 'zzz' : ''
    row.innerHTML = `
      ${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : '<span class="tab-dot"></span>'}
      <span class="tab-title" style="flex:1">${escapeHTML(tab.title || host || tab.url)}</span>
      <span class="mru-domain">${escapeHTML(host)}</span>
      ${badge ? `<span class="mru-badge">${escapeHTML(badge)}</span>` : ''}
    `
    row.onclick = () => {
      mruIndex = idx
      commitMruSwitcher()
    }
    mruListEl.appendChild(row)
  })
}

export function stepMruSwitcher (reverse = false): void {
  if (!ui.mruOpen) {
    mruCandidates = buildMruCandidates()
    if (mruCandidates.length === 0) return
    ui.mruOpen = true
    mruIndex = mruCandidates.length > 1 ? (reverse ? mruCandidates.length - 1 : 1) : 0
    mruSwitcherEl.classList.remove('hidden')
    syncOverlays()
  } else if (mruCandidates.length > 0) {
    mruIndex = (mruIndex + (reverse ? -1 : 1) + mruCandidates.length) % mruCandidates.length
  }
  renderMruList()
}

export function commitMruSwitcher (): void {
  if (!ui.mruOpen) return
  const chosen = mruCandidates[mruIndex]
  ui.mruOpen = false
  mruCandidates = []
  mruSwitcherEl.classList.add('hidden')
  syncOverlays()
  if (chosen) window.enteng.selectTab(chosen.id)
}

export function cancelMruSwitcher (): void {
  if (!ui.mruOpen) return
  ui.mruOpen = false
  mruCandidates = []
  mruSwitcherEl.classList.add('hidden')
  syncOverlays()
}

/* ================= CR-22: BUILT-IN MARKDOWN SCRATCHPAD ================= */
function renderMarkdownSafe (text: string): void {
  scratchpadPreviewEl.innerHTML = ''
  const lines = text.split('\n')
  let activeList: HTMLUListElement | null = null

  for (const raw of lines) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (!activeList) {
        activeList = document.createElement('ul')
        scratchpadPreviewEl.appendChild(activeList)
      }
      const li = document.createElement('li')
      li.textContent = trimmed.slice(2)
      activeList.appendChild(li)
      continue
    }
    activeList = null
    if (!trimmed) {
      scratchpadPreviewEl.appendChild(document.createElement('br'))
      continue
    }
    if (trimmed.startsWith('### ')) {
      const h3 = document.createElement('h3')
      h3.textContent = trimmed.slice(4)
      scratchpadPreviewEl.appendChild(h3)
    } else if (trimmed.startsWith('## ')) {
      const h2 = document.createElement('h2')
      h2.textContent = trimmed.slice(3)
      scratchpadPreviewEl.appendChild(h2)
    } else if (trimmed.startsWith('# ')) {
      const h1 = document.createElement('h1')
      h1.textContent = trimmed.slice(2)
      scratchpadPreviewEl.appendChild(h1)
    } else if (trimmed.startsWith('> ')) {
      const bq = document.createElement('blockquote')
      bq.textContent = trimmed.slice(2)
      scratchpadPreviewEl.appendChild(bq)
    } else {
      const p = document.createElement('p')
      p.textContent = raw
      scratchpadPreviewEl.appendChild(p)
    }
  }
}

export async function openScratchpad (mode: 'overlay' | 'split', onBeforeOverlay?: () => void): Promise<void> {
  if (mode === 'overlay') onBeforeOverlay?.()
  const content = await window.enteng.readScratchpad()
  scratchpadEditorEl.value = content
  if (scratchpadPreviewOn) renderMarkdownSafe(content)

  ui.scratchpadMode = mode
  scratchpadPaneEl.classList.remove('hidden', 'overlay-mode', 'split-mode')
  scratchpadPaneEl.classList.add(mode === 'split' ? 'split-mode' : 'overlay-mode')
  scratchpadSplitBtn.textContent = mode === 'split' ? 'Full' : 'Split'
  window.enteng.setScratchpadSplit(mode === 'split')
  syncOverlays()
  if (!scratchpadPreviewOn) scratchpadEditorEl.focus()
}

export function closeScratchpad (): void {
  if (ui.scratchpadMode === 'closed') return
  ui.scratchpadMode = 'closed'
  scratchpadPaneEl.classList.add('hidden')
  scratchpadPaneEl.classList.remove('overlay-mode', 'split-mode')
  window.enteng.setScratchpadSplit(false)
  syncOverlays()
}

/* ================= CR-23: WORKSPACE PRESET SAVE MODAL ================= */
export function openSavePresetModal (): void {
  if (!ui.state || ui.state.tabs.filter((t) => t.spaceId === ui.state?.activeSpaceId).length === 0) {
    showToast('Open at least one tab to save a Workspace Preset')
    return
  }
  ui.presetModalOpen = true
  presetNameInputEl.value = ''
  presetOverlayEl.classList.remove('hidden')
  syncOverlays()
  presetNameInputEl.focus()
}

export function closeSavePresetModal (): void {
  if (!ui.presetModalOpen) return
  ui.presetModalOpen = false
  presetOverlayEl.classList.add('hidden')
  syncOverlays()
}

export function bindWorkspaceExtraEvents (): void {
  scratchpadEditorEl.oninput = () => {
    if (scratchpadSaveTimer) clearTimeout(scratchpadSaveTimer)
    const val = scratchpadEditorEl.value
    scratchpadSaveTimer = setTimeout(() => void window.enteng.writeScratchpad(val), 280)
  }
  scratchpadPreviewBtn.onclick = () => {
    scratchpadPreviewOn = !scratchpadPreviewOn
    scratchpadPreviewBtn.classList.toggle('active', scratchpadPreviewOn)
    scratchpadEditorEl.classList.toggle('hidden', scratchpadPreviewOn)
    scratchpadPreviewEl.classList.toggle('hidden', !scratchpadPreviewOn)
    if (scratchpadPreviewOn) renderMarkdownSafe(scratchpadEditorEl.value)
  }
  scratchpadSplitBtn.onclick = () => {
    const next = ui.scratchpadMode === 'split' ? 'overlay' : 'split'
    void openScratchpad(next)
  }
  $('scratchpad-close-btn').onclick = () => closeScratchpad()

  presetOverlayEl.onclick = (e) => {
    if (e.target === presetOverlayEl) closeSavePresetModal()
  }
  $('preset-cancel-btn').onclick = () => closeSavePresetModal()
  $('preset-save-form').onsubmit = (e) => {
    e.preventDefault()
    const name = presetNameInputEl.value.trim()
    if (!name) return
    window.enteng.savePreset(name)
    closeSavePresetModal()
    showToast(`Saved preset "${name}"`)
  }
}
