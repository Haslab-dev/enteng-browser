import { createEffect, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { NoteClipItem } from '../../shared/types'
import { $, showToast, syncOverlays, ui } from '../state'
import { Icon } from './Icon'
import { appState } from './store'

const [drawerOpen, setDrawerOpen] = createSignal(false)
const [query, setQuery] = createSignal('')
const [editingId, setEditingId] = createSignal<string | null>(null)
const [draftTitle, setDraftTitle] = createSignal('')
const [draftContent, setDraftContent] = createSignal('')

export function toggleNotesClipboard (force?: boolean): void {
  const next = force !== undefined ? force : !ui.notesClipboardOpen
  ui.notesClipboardOpen = next
  setDrawerOpen(next)
  syncOverlays()
  if (next) {
    setTimeout(() => document.getElementById('nc-search')?.focus(), 0)
  }
}

function NotesClipboardDrawer (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    props.hostEl.classList.toggle('hidden', !drawerOpen())
  })

  const filtered = () => {
    const q = query().trim().toLowerCase()
    const items = appState()?.notesClipboard || []
    if (!q) return items
    return items.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.tag && n.tag.toLowerCase().includes(q))
    )
  }

  const resetForm = () => {
    setEditingId(null)
    setDraftTitle('')
    setDraftContent('')
  }

  const handleSave = (e: Event) => {
    e.preventDefault()
    if (!draftContent().trim()) return
    window.enteng.saveNoteClip({
      id: editingId(),
      title: draftTitle().trim(),
      content: draftContent()
    })
    showToast(editingId() ? 'Note updated' : 'Note saved')
    resetForm()
  }

  const startEdit = (item: NoteClipItem) => {
    setEditingId(item.id)
    setDraftTitle(item.title)
    setDraftContent(item.content)
  }

  return (
    <>
      <div class="dl-drawer-hdr">
        <strong>Notes Clipboard</strong>
        <div class="tb-group">
          <Show when={editingId()}>
            <button class="pill-btn" type="button" onClick={resetForm}>
              Cancel Edit
            </button>
          </Show>
          <button
            class="icon-btn"
            type="button"
            aria-label="Close Notes Clipboard"
            onClick={() => toggleNotesClipboard(false)}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      </div>

      <form class="nc-form" onSubmit={handleSave}>
        <input
          type="text"
          class="nc-input"
          placeholder="Label (e.g. QA Admin Email, Staging Token)..."
          aria-label="Note label"
          value={draftTitle()}
          onInput={(e) => setDraftTitle(e.currentTarget.value)}
        />
        <textarea
          class="nc-textarea"
          rows={2}
          placeholder="Text to copy & paste..."
          aria-label="Note content"
          spellcheck={false}
          value={draftContent()}
          onInput={(e) => setDraftContent(e.currentTarget.value)}
        />
        <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '6px' }}>
          <button class="pill-btn primary-green" type="submit">
            {editingId() ? 'Update Note' : '+ Save Clip'}
          </button>
        </div>
      </form>

      <input
        id="nc-search"
        type="text"
        class="nc-input"
        placeholder="Search saved notes..."
        aria-label="Search saved notes"
        value={query()}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />

      <div class="downloads-list nc-list">
        <Show
          when={filtered().length > 0}
          fallback={
            <div class="srow">
              <span class="sdesc">No saved notes yet. Add test accounts or snippets above.</span>
            </div>
          }
        >
          <For each={filtered()}>
            {(item) => (
              <div class="dl-item nc-item">
                <div class="dl-item-top">
                  <span class="dl-item-name">{item.title}</span>
                </div>
                <div class="nc-preview">{item.content}</div>
                <div class="dl-item-actions">
                  <button
                    class="pill-btn primary-green"
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(item.content)
                      showToast(`Copied "${item.title}"`)
                    }}
                  >
                    Copy
                  </button>
                  <button
                    class="pill-btn"
                    type="button"
                    title="Copy & paste directly into focused input on page"
                    onClick={() => {
                      toggleNotesClipboard(false)
                      window.enteng.pasteTextToActiveTab(item.content)
                      showToast(`Pasted "${item.title}"`)
                    }}
                  >
                    Paste
                  </button>
                  <button class="pill-btn" type="button" onClick={() => startEdit(item)}>
                    Edit
                  </button>
                  <button
                    class="pill-btn danger"
                    type="button"
                    onClick={() => {
                      window.enteng.deleteNoteClip(item.id)
                      if (editingId() === item.id) resetForm()
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </For>
        </Show>
      </div>
    </>
  )
}

export function mountNotesClipboardSolid (): void {
  const el = $<HTMLElement>('notes-clipboard-drawer')
  el.innerHTML = ''
  solidRender(() => <NotesClipboardDrawer hostEl={el} />, el)
}
