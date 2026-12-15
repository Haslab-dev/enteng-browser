import { createEffect, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { DownloadStatus, HistoryEntry, ReaderArticle } from '../../shared/types'
import { $, displayHostFromUrl, faviconForURL, formatBytes, showToast, syncOverlays, ui } from '../state'
import { activateOnKey } from './a11y'
import { Icon } from './Icon'
import { appState } from './store'

const [findMatchText, setFindMatchText] = createSignal('')

export function updateFindResult (res: { activeMatchOrdinal: number; matches: number }): void {
  const q = $<HTMLInputElement>('find-input').value.trim()
  if (!q) {
    setFindMatchText('')
    return
  }
  setFindMatchText(res.matches > 0 ? `${res.activeMatchOrdinal}/${res.matches}` : '0/0')
}

const [readerArticle, setReaderArticle] = createSignal<ReaderArticle | null>(null)
const [readerTheme, setReaderTheme] = createSignal<'dark' | 'sepia' | 'light'>(
  (localStorage.getItem('enteng-reader-theme') as 'dark' | 'sepia' | 'light') || 'dark'
)
const [readerFontPx, setReaderFontPx] = createSignal<number>(
  Math.max(14, Math.min(24, Number(localStorage.getItem('enteng-reader-font') || '18') || 18))
)

const [historyEntries, setHistoryEntries] = createSignal<HistoryEntry[]>([])
const [historyMode, setHistoryMode] = createSignal<'all' | 'top'>('all')
const [clearHistoryConfirm, setClearHistoryConfirm] = createSignal(false)

const [downloadsList, setDownloadsList] = createSignal<DownloadStatus[]>([])

/* ================= FIND IN PAGE ================= */
export function openFindBar (): void {
  ui.findBarOpen = true
  $<HTMLElement>('find-bar').classList.remove('hidden')
  syncOverlays()
  const inp = $<HTMLInputElement>('find-input')
  inp.focus()
  inp.select()
}

export function closeFindBar (): void {
  ui.findBarOpen = false
  setFindMatchText('')
  $<HTMLElement>('find-bar').classList.add('hidden')
  window.enteng.stopFindInPage()
  syncOverlays()
}

/* ================= READER MODE ================= */
type ReaderBlock =
  | { kind: 'ul'; items: string[] }
  | { kind: 'el'; tag: 'p' | 'h1' | 'h2' | 'h3' | 'blockquote' | 'pre'; text: string }

function groupReaderBlocks (article: ReaderArticle): ReaderBlock[] {
  const out: ReaderBlock[] = []
  let activeUl: string[] | null = null
  for (const blk of article.blocks) {
    if (blk.tag === 'li') {
      if (!activeUl) {
        activeUl = []
        out.push({ kind: 'ul', items: activeUl })
      }
      activeUl.push(blk.text)
    } else {
      activeUl = null
      out.push({ kind: 'el', tag: blk.tag, text: blk.text })
    }
  }
  return out
}

function ReaderArticleView () {
  return (
    <Show when={readerArticle()}>
      {(art) => {
        const byline = () => [art().byline, displayHostFromUrl(art().url)].filter(Boolean).join(' · ')
        return (
          <>
            <h1>{art().title}</h1>
            <Show when={byline()}>
              <div class="reader-byline">{byline()}</div>
            </Show>
            <For each={groupReaderBlocks(art())}>
              {(b) => {
                if (b.kind === 'ul') {
                  return (
                    <ul>
                      <For each={b.items}>{(it) => <li>{it}</li>}</For>
                    </ul>
                  )
                }
                if (b.tag === 'h1') return <h1>{b.text}</h1>
                if (b.tag === 'h2') return <h2>{b.text}</h2>
                if (b.tag === 'h3') return <h3>{b.text}</h3>
                if (b.tag === 'blockquote') return <blockquote>{b.text}</blockquote>
                if (b.tag === 'pre') return <pre>{b.text}</pre>
                return <p>{b.text}</p>
              }}
            </For>
          </>
        )
      }}
    </Show>
  )
}

export function closeReaderMode (): void {
  if (!ui.readerOpen) return
  ui.readerOpen = false
  ui.readerTabId = null
  $<HTMLElement>('reader-overlay').classList.add('hidden')
  document.getElementById('btn-reader')?.classList.remove('active')
  $<HTMLElement>('empty-view').classList.toggle('hidden', Boolean(appState()?.activeTabId) || ui.historyOpen)
  syncOverlays()
}

export async function toggleReaderMode (onBeforeOpen?: () => void): Promise<void> {
  if (ui.readerOpen) {
    closeReaderMode()
    return
  }
  const activeTabId = appState()?.activeTabId
  if (!activeTabId) {
    showToast('Open an article first to use Reader Mode')
    return
  }
  const article = await window.enteng.extractReader()
  if (!article) {
    showToast('No readable article found on this page')
    return
  }
  closeHistoryView()
  onBeforeOpen?.()
  $<HTMLElement>('reader-site').textContent = article.siteName
  $<HTMLElement>('reader-mins').textContent = `${article.readingMinutes} min read`
  setReaderArticle(article)
  ui.readerOpen = true
  ui.readerTabId = activeTabId
  $<HTMLElement>('empty-view').classList.add('hidden')
  $<HTMLElement>('reader-overlay').classList.remove('hidden')
  document.getElementById('btn-reader')?.classList.add('active')
  syncOverlays()
}

/* ================= HISTORY VIEW ================= */
function dayBucketLabel (ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const startOfDay = (dt: Date) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime()
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  const formatted = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  if (diffDays === 0) return `Today — ${formatted}`
  if (diffDays === 1) return `Yesterday — ${formatted}`
  return formatted
}

export async function loadHistoryView (): Promise<void> {
  const q = $<HTMLInputElement>('history-search-input').value.trim()
  const entries = await window.enteng.searchHistory(q, 250)
  setHistoryEntries(entries)
}

function HistoryRow (props: { item: HistoryEntry; showVisits: boolean }) {
  const iconUrl = () => faviconForURL(props.item.url)
  const host = () => displayHostFromUrl(props.item.url)
  const timeText = () =>
    props.showVisits
      ? `${props.item.visitCount} visits`
      : new Date(props.item.lastVisited).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  return (
    <div
      role="button"
      tabIndex={0}
      class="history-row"
      onClick={() => {
        closeHistoryView()
        window.enteng.openTab(props.item.url)
      }}
      onKeyDown={activateOnKey(() => {
        closeHistoryView()
        window.enteng.openTab(props.item.url)
      })}
    >
      <span class="history-time">{timeText()}</span>
      <Show when={iconUrl()} fallback={<Icon name="globe" size={14} />}>
        {(src) => <img class="tab-favicon" src={src()} alt="" />}
      </Show>
      <span class="history-title" style={{ flex: '1', 'min-width': '0' }}>
        {props.item.title || host()}
      </span>
      <span class="history-domain">{host()}</span>
      <button
        class="history-del-btn"
        title="Remove from history"
        onClick={async (e) => {
          e.stopPropagation()
          await window.enteng.deleteHistory(props.item.url)
          await loadHistoryView()
        }}
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  )
}

function HistoryGroups () {
  const grouped = () => {
    const entries = historyEntries()
    if (entries.length === 0) return []
    if (historyMode() === 'top') {
      const sorted = [...entries].sort((a, b) => b.visitCount - a.visitCount).slice(0, 50)
      return [{ label: 'Most Visited Sites', items: sorted, showVisits: true }]
    }
    const groups = new Map<string, HistoryEntry[]>()
    for (const item of entries) {
      const label = dayBucketLabel(item.lastVisited)
      const list = groups.get(label) || []
      list.push(item)
      groups.set(label, list)
    }
    return Array.from(groups.entries()).map(([label, items]) => ({ label, items, showVisits: false }))
  }

  return (
    <Show
      when={historyEntries().length > 0}
      fallback={
        <div class="history-card">
          <div class="history-empty">No matching browsing history yet.</div>
        </div>
      }
    >
      <For each={grouped()}>
        {(grp) => (
          <div class="history-card">
            <div class="history-card-hdr">{grp.label}</div>
            <For each={grp.items}>{(item) => <HistoryRow item={item} showVisits={grp.showVisits} />}</For>
          </div>
        )}
      </For>
    </Show>
  )
}

export async function openHistoryView (onBeforeOpen?: () => void): Promise<void> {
  onBeforeOpen?.()
  ui.historyOpen = true
  setClearHistoryConfirm(false)
  $<HTMLElement>('history-view').classList.remove('hidden')
  $<HTMLElement>('empty-view').classList.add('hidden')
  syncOverlays()
  await loadHistoryView()
  $<HTMLInputElement>('history-search-input').focus()
}

export function closeHistoryView (): void {
  if (!ui.historyOpen) return
  ui.historyOpen = false
  $<HTMLElement>('history-view').classList.add('hidden')
  $<HTMLElement>('empty-view').classList.toggle('hidden', Boolean(appState()?.activeTabId))
  syncOverlays()
}

/* ================= DOWNLOADS DRAWER ================= */
function DownloadsList () {
  return (
    <Show
      when={downloadsList().length > 0}
      fallback={
        <div class="srow">
          <span class="sdesc">No downloads yet.</span>
        </div>
      }
    >
      <For each={downloadsList()}>
        {(dl) => {
          const pct = () => (dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0)
          const metaText = () =>
            dl.state === 'progressing'
              ? `${dl.paused ? 'Paused · ' : ''}${formatBytes(dl.receivedBytes)}${dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct()}%)` : ''}`
              : `${dl.state} · ${formatBytes(dl.receivedBytes || dl.totalBytes)}`

          return (
            <div class="dl-item" data-dl-id={dl.id}>
              <div class="dl-item-top">
                <span class="dl-item-name" title={dl.filename}>
                  {dl.filename}
                </span>
                <span class="dl-item-meta">{metaText()}</span>
              </div>
              <Show when={dl.state === 'progressing'}>
                <div class="dl-progress-track">
                  <div class="dl-progress-fill" style={{ width: `${pct()}%` }} />
                </div>
              </Show>
              <div class="dl-item-actions">
                <Show
                  when={dl.state === 'progressing'}
                  fallback={
                    <>
                      <Show when={dl.state === 'completed' && dl.savePath}>
                        <button class="pill-btn" onClick={() => window.enteng.openDownload(dl.id)}>
                          Open
                        </button>
                        <button class="pill-btn" onClick={() => window.enteng.showDownloadInFinder(dl.id)}>
                          Finder
                        </button>
                      </Show>
                      <button class="pill-btn" onClick={() => window.enteng.removeDownload(dl.id)}>
                        Remove
                      </button>
                    </>
                  }
                >
                  <button
                    class="pill-btn"
                    onClick={() => (dl.paused ? window.enteng.resumeDownload(dl.id) : window.enteng.pauseDownload(dl.id))}
                  >
                    {dl.paused ? 'Resume' : 'Pause'}
                  </button>
                  <button class="pill-btn danger" onClick={() => window.enteng.cancelDownload(dl.id)}>
                    Cancel
                  </button>
                </Show>
              </div>
            </div>
          )
        }}
      </For>
    </Show>
  )
}

export function updateDownloadProgressUI (dl: DownloadStatus): void {
  setDownloadsList((prev) => {
    const idx = prev.findIndex((x) => x.id === dl.id)
    if (idx === -1) return [dl, ...prev]
    const next = [...prev]
    next[idx] = dl
    return next
  })
  $<HTMLElement>('dl-active-dot').classList.remove('hidden')
}

export function toggleDownloadsDrawer (force?: boolean): void {
  ui.downloadsDrawerOpen = force !== undefined ? force : !ui.downloadsDrawerOpen
  $<HTMLElement>('downloads-drawer').classList.toggle('hidden', !ui.downloadsDrawerOpen)
  if (ui.downloadsDrawerOpen && appState()) {
    setDownloadsList(appState()!.downloads)
  }
  syncOverlays()
}

export function mountOverlaysSolid (onBeforeReaderOpen: () => void, onBeforeHistoryOpen: () => void): void {
  const findInputEl = $<HTMLInputElement>('find-input')
  const readerOverlayEl = $<HTMLElement>('reader-overlay')
  const readerArticleEl = $<HTMLElement>('reader-article')
  const historyGroupsEl = $<HTMLElement>('history-groups')
  const historySearchInputEl = $<HTMLInputElement>('history-search-input')
  const btnClearHistoryEl = $<HTMLButtonElement>('btn-clear-history')
  const downloadsListEl = $<HTMLElement>('downloads-list')
  const webauthnOverlayEl = $<HTMLElement>('webauthn-overlay')

  readerArticleEl.innerHTML = ''
  solidRender(() => <ReaderArticleView />, readerArticleEl)

  historyGroupsEl.innerHTML = ''
  solidRender(() => <HistoryGroups />, historyGroupsEl)

  downloadsListEl.innerHTML = ''
  solidRender(() => <DownloadsList />, downloadsListEl)

  webauthnOverlayEl.innerHTML = ''
  solidRender(() => <WebAuthnModal hostEl={webauthnOverlayEl} />, webauthnOverlayEl)

  createRoot(() => {
    createEffect(() => {
      const s = appState()
      if (s) setDownloadsList(s.downloads)
    })

    createEffect(() => {
      const theme = readerTheme()
      const px = readerFontPx()
      readerOverlayEl.classList.remove('theme-dark', 'theme-sepia', 'theme-light')
      readerOverlayEl.classList.add(`theme-${theme}`)
      readerOverlayEl.style.setProperty('--reader-font-size', `${px}px`)
      document.querySelectorAll('#reader-theme-group .seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-rtheme') === theme)
      })
    })

    createEffect(() => {
      const countEl = $<HTMLElement>('find-count')
      const txt = findMatchText()
      countEl.textContent = txt
      countEl.classList.toggle('hidden', !txt)
    })

    createEffect(() => {
      const label = btnClearHistoryEl.querySelector('span:last-child')
      if (label) {
        label.textContent = clearHistoryConfirm() ? 'Click again to clear all' : 'Clear browsing data'
      }
    })
  })

  findInputEl.oninput = () => {
    if (!findInputEl.value.trim()) setFindMatchText('')
    window.enteng.findInPage(findInputEl.value, true)
  }
  findInputEl.onkeydown = (e) => {
    if (e.key === 'Escape') closeFindBar()
    else if (e.key === 'Enter') window.enteng.findInPage(findInputEl.value, !e.shiftKey)
  }
  $('find-next').onclick = () => window.enteng.findInPage(findInputEl.value, true)
  $('find-prev').onclick = () => window.enteng.findInPage(findInputEl.value, false)
  $('find-close').onclick = () => closeFindBar()

  const readerBtn = document.getElementById('btn-reader')
  if (readerBtn) readerBtn.onclick = () => void toggleReaderMode(onBeforeReaderOpen)
  $('reader-close').onclick = () => closeReaderMode()
  document.querySelectorAll('#reader-theme-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-rtheme') as 'dark' | 'sepia' | 'light' | null
      if (!t) return
      setReaderTheme(t)
      localStorage.setItem('enteng-reader-theme', t)
    })
  })
  $('reader-font-dec').onclick = () => {
    const next = Math.max(14, readerFontPx() - 1)
    setReaderFontPx(next)
    localStorage.setItem('enteng-reader-font', String(next))
  }
  $('reader-font-inc').onclick = () => {
    const next = Math.min(24, readerFontPx() + 1)
    setReaderFontPx(next)
    localStorage.setItem('enteng-reader-font', String(next))
  }

  $('btn-history').onclick = () => void openHistoryView(onBeforeHistoryOpen)
  $('tb-history').onclick = () => void openHistoryView(onBeforeHistoryOpen)
  $('btn-close-history').onclick = () => closeHistoryView()
  $('history-close-x').onclick = () => closeHistoryView()
  historySearchInputEl.oninput = () => void loadHistoryView()
  document.querySelectorAll('.hnav-item[data-hmode]').forEach((el) => {
    el.addEventListener('click', () => {
      const mode = (el.getAttribute('data-hmode') as 'all' | 'top') || 'all'
      setHistoryMode(mode)
      document.querySelectorAll('.hnav-item[data-hmode]').forEach((b) => b.classList.toggle('active', b === el))
    })
  })
  btnClearHistoryEl.onclick = async () => {
    if (!clearHistoryConfirm()) {
      setClearHistoryConfirm(true)
      setTimeout(() => setClearHistoryConfirm(false), 3500)
      return
    }
    await window.enteng.clearHistory()
    setClearHistoryConfirm(false)
    await loadHistoryView()
    showToast('Browsing history cleared')
  }

  $('btn-downloads').onclick = () => toggleDownloadsDrawer()
  $('tb-downloads').onclick = () => toggleDownloadsDrawer()
  $('dl-drawer-close').onclick = () => toggleDownloadsDrawer(false)
  $('dl-clear-done').onclick = () => window.enteng.clearCompletedDownloads()
}

function WebAuthnModal (props: { hostEl: HTMLElement }) {
  const prompt = () => appState()?.webauthnPrompt || null

  createEffect(() => {
    const active = Boolean(prompt())
    props.hostEl.classList.toggle('hidden', !active)
    syncOverlays()
  })

  return (
    <Show when={prompt()}>
      {(p) => (
        <div class="webauthn-card">
          <div class="webauthn-hdr">
            <span class="webauthn-icon">
              <Icon name="key" size={18} />
            </span>
            <div class="webauthn-title-wrap">
              <div class="webauthn-title">
                {p().kind === 'create' ? 'Register Passkey / Security Key' : 'Verify Security Key / Passkey'}
              </div>
              <div class="webauthn-rp">{p().rpId}</div>
            </div>
          </div>
          <div class="webauthn-body">
            <div class="webauthn-status">
              <span class="webauthn-pulse" aria-hidden="true" />
              <span>Insert and touch your USB security key (FIDO2 / YubiKey)...</span>
            </div>
            <p class="webauthn-note">
              iCloud Keychain &amp; Phone QR passkeys require an Apple-entitled browser. You can open this page in your default browser if you don&apos;t have a USB security key.
            </p>
          </div>
          <div class="webauthn-actions">
            <button
              type="button"
              class="pill-btn"
              onClick={() => window.enteng.openWebAuthnExternal(p().reqId)}
            >
              Open in Default Browser
            </button>
            <button
              type="button"
              class="pill-btn primary-green"
              onClick={() => window.enteng.cancelWebAuthn(p().reqId)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </Show>
  )
}
