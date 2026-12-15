import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { NoteClipItem } from '../../shared/types'
import { $, showToast, syncOverlays, ui } from '../state'
import { Icon } from './Icon'
import { appState } from './store'

const [drawerOpen, setDrawerOpen] = createSignal(false)
const [query, setQuery] = createSignal('')
const [kindFilter, setKindFilter] = createSignal<'all' | 'account' | 'note'>('all')
const [formOpen, setFormOpen] = createSignal(false)
const [draftKind, setDraftKind] = createSignal<'account' | 'note'>('account')
const [editingId, setEditingId] = createSignal<string | null>(null)
const [draftTitle, setDraftTitle] = createSignal('')
const [draftTag, setDraftTag] = createSignal('')
const [draftUsername, setDraftUsername] = createSignal('')
const [draftPassword, setDraftPassword] = createSignal('')
const [draftContent, setDraftContent] = createSignal('')
const [showDraftPass, setShowDraftPass] = createSignal(false)
const [revealedIds, setRevealedIds] = createSignal<Record<string, boolean>>({})
const [copiedKey, setCopiedKey] = createSignal<string | null>(null)

let copiedTimer: ReturnType<typeof setTimeout> | null = null

function markCopied (key: string): void {
  setCopiedKey(key)
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => setCopiedKey(null), 1200)
}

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

  const allItems = () => appState()?.notesClipboard || []

  const counts = createMemo(() => {
    let accounts = 0
    let notes = 0
    for (const item of allItems()) {
      if (item.kind === 'account') accounts++
      else notes++
    }
    return { all: allItems().length, accounts, notes }
  })

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase()
    const filter = kindFilter()
    return allItems().filter((n) => {
      const itemKind = n.kind === 'account' ? 'account' : 'note'
      if (filter !== 'all' && itemKind !== filter) return false
      if (!q) return true
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.username && n.username.toLowerCase().includes(q)) ||
        (n.tag && n.tag.toLowerCase().includes(q))
      )
    })
  })

  const resetForm = (keepOpen = false) => {
    setEditingId(null)
    setDraftTitle('')
    setDraftTag('')
    setDraftUsername('')
    setDraftPassword('')
    setDraftContent('')
    setShowDraftPass(false)
    if (!keepOpen) setFormOpen(false)
  }

  const openNewForm = (kind: 'account' | 'note') => {
    resetForm(true)
    setDraftKind(kind)
    setFormOpen(true)
    setTimeout(() => document.getElementById('nc-title-input')?.focus(), 0)
  }

  const startEdit = (item: NoteClipItem) => {
    setEditingId(item.id)
    setDraftKind(item.kind === 'account' ? 'account' : 'note')
    setDraftTitle(item.title)
    setDraftTag(item.tag || '')
    setDraftUsername(item.username || '')
    setDraftPassword(item.password || '')
    setDraftContent(item.content || '')
    setShowDraftPass(false)
    setFormOpen(true)
    setTimeout(() => document.getElementById('nc-title-input')?.focus(), 0)
  }

  const handleSave = (e: Event) => {
    e.preventDefault()
    const kind = draftKind()
    if (kind === 'account') {
      if (!draftUsername().trim() && !draftPassword() && !draftContent().trim()) return
    } else if (!draftContent().trim()) {
      return
    }
    window.enteng.saveNoteClip({
      id: editingId(),
      kind,
      title: draftTitle().trim(),
      tag: draftTag().trim() || undefined,
      username: kind === 'account' ? draftUsername().trim() : undefined,
      password: kind === 'account' ? draftPassword() : undefined,
      content: draftContent()
    })
    showToast(editingId() ? 'Clip updated' : 'Clip saved')
    resetForm(false)
  }

  const copyValue = (key: string, value: string, label: string) => {
    void navigator.clipboard.writeText(value)
    markCopied(key)
    showToast(`Copied ${label}`)
  }

  const pasteValue = (value: string, label: string) => {
    toggleNotesClipboard(false)
    window.enteng.pasteTextToActiveTab(value)
    showToast(`Pasted ${label}`)
  }

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <>
      <div class="nc-header">
        <div class="nc-header-title">
          <strong>Notes &amp; Test Clips</strong>
          <span class="nc-kbd">⌘⇧N</span>
        </div>
        <div class="nc-header-actions">
          <button
            class="nc-add-btn"
            type="button"
            title="Add test account (email/user + password)"
            onClick={() => openNewForm('account')}
          >
            <Icon name="plus" size={12} />
            Account
          </button>
          <button
            class="nc-add-btn"
            type="button"
            title="Add quick note or snippet"
            onClick={() => openNewForm('note')}
          >
            <Icon name="plus" size={12} />
            Note
          </button>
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

      <Show when={formOpen() || allItems().length === 0}>
        <form class="nc-form" onSubmit={handleSave}>
          <div class="nc-form-top">
            <div class="nc-mode-tabs" role="tablist" aria-label="Clip type">
              <button
                type="button"
                role="tab"
                aria-selected={draftKind() === 'account'}
                class={`nc-mode-tab${draftKind() === 'account' ? ' active' : ''}`}
                onClick={() => setDraftKind('account')}
              >
                <Icon name="key" size={12} />
                Test Account
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={draftKind() === 'note'}
                class={`nc-mode-tab${draftKind() === 'note' ? ' active' : ''}`}
                onClick={() => setDraftKind('note')}
              >
                <Icon name="file-text" size={12} />
                Note / Snippet
              </button>
            </div>
            <Show when={allItems().length > 0}>
              <button class="nc-link-btn" type="button" onClick={() => resetForm(false)}>
                Cancel
              </button>
            </Show>
          </div>

          <div class="nc-row-2">
            <input
              id="nc-title-input"
              type="text"
              class="nc-input"
              placeholder={draftKind() === 'account' ? 'Label (e.g. QA Admin)' : 'Label (e.g. Payload JSON)'}
              aria-label="Label"
              value={draftTitle()}
              onInput={(e) => setDraftTitle(e.currentTarget.value)}
            />
            <input
              type="text"
              class="nc-input nc-tag-input"
              placeholder="Tag (QA, Staging)"
              aria-label="Tag"
              value={draftTag()}
              onInput={(e) => setDraftTag(e.currentTarget.value)}
            />
          </div>

          <Show when={draftKind() === 'account'}>
            <input
              type="text"
              class="nc-input nc-mono"
              placeholder="Email or username (e.g. qa.admin@company.id)"
              aria-label="Email or username"
              spellcheck={false}
              value={draftUsername()}
              onInput={(e) => setDraftUsername(e.currentTarget.value)}
            />
            <div class="nc-pass-wrap">
              <input
                type={showDraftPass() ? 'text' : 'password'}
                class="nc-input nc-mono"
                placeholder="Password"
                aria-label="Password"
                spellcheck={false}
                value={draftPassword()}
                onInput={(e) => setDraftPassword(e.currentTarget.value)}
              />
              <button
                type="button"
                class="nc-eye-btn"
                aria-label={showDraftPass() ? 'Hide password' : 'Show password'}
                onClick={() => setShowDraftPass((v) => !v)}
              >
                <Icon name={showDraftPass() ? 'eye-off' : 'eye'} size={13} />
              </button>
            </div>
          </Show>

          <textarea
            class="nc-textarea"
            rows={draftKind() === 'account' ? 1 : 3}
            placeholder={
              draftKind() === 'account'
                ? 'Optional note (role, OTP, tenant...)'
                : 'Paste text, JSON, SQL, or test snippet...'
            }
            aria-label="Note content"
            spellcheck={false}
            value={draftContent()}
            onInput={(e) => setDraftContent(e.currentTarget.value)}
          />

          <div class="nc-form-footer">
            <button class="pill-btn primary-green" type="submit">
              {editingId() ? 'Save Changes' : draftKind() === 'account' ? 'Save Account' : 'Save Note'}
            </button>
          </div>
        </form>
      </Show>

      <div class="nc-toolbar">
        <div class="nc-search-wrap">
          <Icon name="search" size={13} />
          <input
            id="nc-search"
            type="text"
            class="nc-search-input"
            placeholder="Search accounts, emails, notes..."
            aria-label="Search saved clips"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <Show when={query()}>
            <button
              type="button"
              class="nc-clear-btn"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <Icon name="x" size={11} />
            </button>
          </Show>
        </div>

        <div class="nc-filters" role="tablist" aria-label="Filter clips">
          <button
            type="button"
            class={`nc-filter-chip${kindFilter() === 'all' ? ' active' : ''}`}
            onClick={() => setKindFilter('all')}
          >
            All ({counts().all})
          </button>
          <button
            type="button"
            class={`nc-filter-chip${kindFilter() === 'account' ? ' active' : ''}`}
            onClick={() => setKindFilter('account')}
          >
            Accounts ({counts().accounts})
          </button>
          <button
            type="button"
            class={`nc-filter-chip${kindFilter() === 'note' ? ' active' : ''}`}
            onClick={() => setKindFilter('note')}
          >
            Notes ({counts().notes})
          </button>
        </div>
      </div>

      <div class="downloads-list nc-list">
        <Show
          when={filtered().length > 0}
          fallback={
            <div class="nc-empty">
              {allItems().length === 0
                ? 'Save QA test accounts or snippets above for 1-click copy & paste.'
                : 'No matching accounts or notes.'}
            </div>
          }
        >
          <For each={filtered()}>
            {(item) => {
              const isAccount = () => item.kind === 'account'
              const isRevealed = () => Boolean(revealedIds()[item.id])
              return (
                <div class="nc-card">
                  <div class="nc-card-hdr">
                    <div class="nc-card-title-wrap">
                      <span class="nc-card-kind-icon" title={isAccount() ? 'Test Account' : 'Note'}>
                        <Icon name={isAccount() ? 'key' : 'file-text'} size={12} />
                      </span>
                      <span class="nc-card-title">{item.title}</span>
                      <Show when={item.tag}>
                        <span class="nc-card-tag">{item.tag}</span>
                      </Show>
                    </div>
                    <div class="nc-card-hdr-actions">
                      <button
                        class="nc-mini-icon-btn"
                        type="button"
                        title="Edit"
                        aria-label={`Edit ${item.title}`}
                        onClick={() => startEdit(item)}
                      >
                        <Icon name="sliders" size={12} />
                      </button>
                      <button
                        class="nc-mini-icon-btn danger"
                        type="button"
                        title="Delete"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => {
                          window.enteng.deleteNoteClip(item.id)
                          if (editingId() === item.id) resetForm(false)
                        }}
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  </div>

                  <Show when={isAccount()}>
                    <div class="nc-cred-rows">
                      <Show when={item.username}>
                        {(user) => {
                          const key = `${item.id}:user`
                          return (
                            <div class="nc-cred-row">
                              <span class="nc-cred-label">User</span>
                              <span class="nc-cred-val" title={user()}>{user()}</span>
                              <div class="nc-cred-btns">
                                <button
                                  type="button"
                                  class={`nc-act-btn${copiedKey() === key ? ' copied' : ''}`}
                                  title="Copy email/username"
                                  onClick={() => copyValue(key, user(), 'username')}
                                >
                                  <Icon name={copiedKey() === key ? 'check' : 'copy'} size={11} />
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  class="nc-act-btn primary"
                                  title="Paste directly into active page input"
                                  onClick={() => pasteValue(user(), 'username')}
                                >
                                  Paste
                                </button>
                              </div>
                            </div>
                          )
                        }}
                      </Show>

                      <Show when={item.password}>
                        {(pass) => {
                          const key = `${item.id}:pass`
                          return (
                            <div class="nc-cred-row">
                              <span class="nc-cred-label">Pass</span>
                              <span class="nc-cred-val">
                                {isRevealed() ? pass() : '••••••••••'}
                              </span>
                              <div class="nc-cred-btns">
                                <button
                                  type="button"
                                  class="nc-mini-icon-btn"
                                  title={isRevealed() ? 'Hide password' : 'Reveal password'}
                                  aria-label={isRevealed() ? 'Hide password' : 'Reveal password'}
                                  onClick={() => toggleReveal(item.id)}
                                >
                                  <Icon name={isRevealed() ? 'eye-off' : 'eye'} size={11} />
                                </button>
                                <button
                                  type="button"
                                  class={`nc-act-btn${copiedKey() === key ? ' copied' : ''}`}
                                  title="Copy password"
                                  onClick={() => copyValue(key, pass(), 'password')}
                                >
                                  <Icon name={copiedKey() === key ? 'check' : 'copy'} size={11} />
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  class="nc-act-btn primary"
                                  title="Paste directly into active page input"
                                  onClick={() => pasteValue(pass(), 'password')}
                                >
                                  Paste
                                </button>
                              </div>
                            </div>
                          )
                        }}
                      </Show>
                    </div>
                  </Show>

                  <Show when={item.content.trim()}>
                    <div class="nc-note-body">
                      <div class="nc-preview">{item.content}</div>
                      <div class="nc-note-actions">
                        <button
                          type="button"
                          class={`nc-act-btn${copiedKey() === `${item.id}:note` ? ' copied' : ''}`}
                          onClick={() => copyValue(`${item.id}:note`, item.content, item.title)}
                        >
                          <Icon name={copiedKey() === `${item.id}:note` ? 'check' : 'copy'} size={11} />
                          Copy
                        </button>
                        <button
                          type="button"
                          class="nc-act-btn primary"
                          title="Paste directly into focused input on page"
                          onClick={() => pasteValue(item.content, item.title)}
                        >
                          Paste
                        </button>
                      </div>
                    </div>
                  </Show>
                </div>
              )
            }}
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
