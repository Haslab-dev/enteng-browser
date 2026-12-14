import { createEffect, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { TabState } from '../../shared/types'
import { $, displayHostFromUrl, faviconForURL, showToast, syncOverlays, ui } from '../state'
import { trapFocusInModal } from './a11y'
import { appState } from './store'

const [mruCandidates, setMruCandidates] = createSignal<TabState[]>([])
const [mruIndex, setMruIndex] = createSignal(0)
const [mruOpen, setMruOpen] = createSignal(false)

const [scratchpadMode, setScratchpadMode] = createSignal<'closed' | 'overlay' | 'split'>('closed')
const [scratchpadPreviewOn, setScratchpadPreviewOn] = createSignal(false)
const [scratchpadText, setScratchpadText] = createSignal('')
let scratchpadSaveTimer: ReturnType<typeof setTimeout> | null = null

/* ================= CR-21: CTRL+TAB MRU TAB SWITCHER ================= */
function buildMruCandidates (): TabState[] {
  const s = appState()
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

export function stepMruSwitcher (reverse = false): void {
  if (!ui.mruOpen) {
    const candidates = buildMruCandidates()
    if (candidates.length === 0) return
    ui.mruOpen = true
    setMruCandidates(candidates)
    setMruIndex(candidates.length > 1 ? (reverse ? candidates.length - 1 : 1) : 0)
    setMruOpen(true)
    syncOverlays()
  } else {
    const len = mruCandidates().length
    if (len > 0) setMruIndex((mruIndex() + (reverse ? -1 : 1) + len) % len)
  }
}

export function commitMruSwitcher (): void {
  if (!ui.mruOpen) return
  const chosen = mruCandidates()[mruIndex()]
  ui.mruOpen = false
  setMruOpen(false)
  setMruCandidates([])
  syncOverlays()
  if (chosen) window.enteng.selectTab(chosen.id)
}

export function cancelMruSwitcher (): void {
  if (!ui.mruOpen) return
  ui.mruOpen = false
  setMruOpen(false)
  setMruCandidates([])
  syncOverlays()
}

function MruList (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    props.hostEl.classList.toggle('hidden', !mruOpen())
  })

  return (
    <For each={mruCandidates()}>
      {(tab, idx) => {
        const iconUrl = () => tab.favicon || faviconForURL(tab.url)
        const host = () => displayHostFromUrl(tab.url)
        const badge = () => (tab.id === appState()?.activeTabId ? 'Active' : tab.sleeping ? 'zzz' : '')
        return (
          <button
            type="button"
            class={`mru-item${idx() === mruIndex() ? ' selected' : ''}`}
            onClick={() => {
              setMruIndex(idx())
              commitMruSwitcher()
            }}
          >
            <Show when={iconUrl()} fallback={<span class="tab-dot" />}>
              {(src) => <img class="tab-favicon" src={src()} alt="" />}
            </Show>
            <span class="tab-title" style={{ flex: '1' }}>
              {tab.title || host() || tab.url}
            </span>
            <span class="mru-domain">{host()}</span>
            <Show when={badge()}>{(b) => <span class="mru-badge">{b()}</span>}</Show>
          </button>
        )
      }}
    </For>
  )
}

/* ================= CR-22: BUILT-IN MARKDOWN SCRATCHPAD ================= */
type MdBlock =
  | { kind: 'ul'; items: string[] }
  | { kind: 'br' }
  | { kind: 'h1' | 'h2' | 'h3' | 'blockquote' | 'p'; text: string }

function parseMarkdownBlocks (text: string): MdBlock[] {
  const blocks: MdBlock[] = []
  let activeList: string[] | null = null
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (!activeList) {
        activeList = []
        blocks.push({ kind: 'ul', items: activeList })
      }
      activeList.push(trimmed.slice(2))
      continue
    }
    activeList = null
    if (!trimmed) blocks.push({ kind: 'br' })
    else if (trimmed.startsWith('### ')) blocks.push({ kind: 'h3', text: trimmed.slice(4) })
    else if (trimmed.startsWith('## ')) blocks.push({ kind: 'h2', text: trimmed.slice(3) })
    else if (trimmed.startsWith('# ')) blocks.push({ kind: 'h1', text: trimmed.slice(2) })
    else if (trimmed.startsWith('> ')) blocks.push({ kind: 'blockquote', text: trimmed.slice(2) })
    else blocks.push({ kind: 'p', text: raw })
  }
  return blocks
}

function ScratchpadPreview (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    props.hostEl.classList.toggle('hidden', !scratchpadPreviewOn())
  })

  return (
    <For each={parseMarkdownBlocks(scratchpadText())}>
      {(b) => {
        if (b.kind === 'ul') {
          return (
            <ul>
              <For each={b.items}>{(it) => <li>{it}</li>}</For>
            </ul>
          )
        }
        if (b.kind === 'br') return <br />
        if (b.kind === 'h1') return <h1>{b.text}</h1>
        if (b.kind === 'h2') return <h2>{b.text}</h2>
        if (b.kind === 'h3') return <h3>{b.text}</h3>
        if (b.kind === 'blockquote') return <blockquote>{b.text}</blockquote>
        return <p>{b.text}</p>
      }}
    </For>
  )
}

export async function openScratchpad (mode: 'overlay' | 'split', onBeforeOverlay?: () => void): Promise<void> {
  if (mode === 'overlay') onBeforeOverlay?.()
  const content = await window.enteng.readScratchpad()
  setScratchpadText(content)
  $<HTMLTextAreaElement>('scratchpad-editor').value = content
  ui.scratchpadMode = mode
  setScratchpadMode(mode)
  window.enteng.setScratchpadSplit(mode === 'split')
  syncOverlays()
  if (!scratchpadPreviewOn()) $<HTMLTextAreaElement>('scratchpad-editor').focus()
}

export function closeScratchpad (): void {
  if (ui.scratchpadMode === 'closed') return
  ui.scratchpadMode = 'closed'
  setScratchpadMode('closed')
  window.enteng.setScratchpadSplit(false)
  syncOverlays()
}

/* ================= CR-23: WORKSPACE PRESET SAVE MODAL ================= */
let releasePresetTrap: (() => void) | null = null

export function openSavePresetModal (): void {
  const s = appState()
  if (!s || s.tabs.filter((t) => t.spaceId === s.activeSpaceId).length === 0) {
    showToast('Open at least one tab to save a Workspace Preset')
    return
  }
  ui.presetModalOpen = true
  const inp = $<HTMLInputElement>('preset-name-input')
  const overlay = $<HTMLElement>('preset-overlay')
  inp.value = ''
  overlay.classList.remove('hidden')
  releasePresetTrap?.()
  releasePresetTrap = trapFocusInModal(overlay)
  syncOverlays()
  inp.focus()
}

export function closeSavePresetModal (): void {
  if (!ui.presetModalOpen) return
  ui.presetModalOpen = false
  $<HTMLElement>('preset-overlay').classList.add('hidden')
  releasePresetTrap?.()
  releasePresetTrap = null
  syncOverlays()
}

export function mountWorkspaceExtraSolid (): void {
  const mruSwitcherEl = $<HTMLElement>('mru-switcher')
  const mruListEl = $<HTMLElement>('mru-list')
  const scratchpadPaneEl = $<HTMLElement>('scratchpad-pane')
  const scratchpadEditorEl = $<HTMLTextAreaElement>('scratchpad-editor')
  const scratchpadPreviewEl = $<HTMLElement>('scratchpad-preview')
  const scratchpadPreviewBtn = $<HTMLButtonElement>('scratchpad-preview-btn')
  const scratchpadSplitBtn = $<HTMLButtonElement>('scratchpad-split-btn')
  const presetOverlayEl = $<HTMLElement>('preset-overlay')
  const presetNameInputEl = $<HTMLInputElement>('preset-name-input')

  mruListEl.innerHTML = ''
  solidRender(() => <MruList hostEl={mruSwitcherEl} />, mruListEl)

  scratchpadPreviewEl.innerHTML = ''
  solidRender(() => <ScratchpadPreview hostEl={scratchpadPreviewEl} />, scratchpadPreviewEl)

  // Sync scratchpad pane classes & buttons reactively
  scratchpadEditorEl.oninput = () => {
    if (scratchpadSaveTimer) clearTimeout(scratchpadSaveTimer)
    const val = scratchpadEditorEl.value
    setScratchpadText(val)
    scratchpadSaveTimer = setTimeout(() => void window.enteng.writeScratchpad(val), 280)
  }
  scratchpadPreviewBtn.onclick = () => {
    const next = !scratchpadPreviewOn()
    setScratchpadPreviewOn(next)
    scratchpadPreviewBtn.classList.toggle('active', next)
    scratchpadEditorEl.classList.toggle('hidden', next)
  }
  scratchpadSplitBtn.onclick = () => {
    const next = scratchpadMode() === 'split' ? 'overlay' : 'split'
    void openScratchpad(next)
  }
  $('scratchpad-close-btn').onclick = () => closeScratchpad()

  // Reactively toggle scratchpad pane visibility/mode
  createRoot(() => {
    createEffect(() => {
      const mode = scratchpadMode()
      scratchpadPaneEl.classList.toggle('hidden', mode === 'closed')
      scratchpadPaneEl.classList.toggle('overlay-mode', mode === 'overlay')
      scratchpadPaneEl.classList.toggle('split-mode', mode === 'split')
      scratchpadSplitBtn.textContent = mode === 'split' ? 'Full' : 'Split'
    })
  })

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
