import { DownloadStatus, HistoryEntry, ReaderArticle } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, displayHostFromUrl, escapeHTML, faviconForURL, formatBytes, showToast, syncOverlays, ui } from '../state'

const findBarEl = $<HTMLElement>('find-bar')
const findInputEl = $<HTMLInputElement>('find-input')

const historyViewEl = $<HTMLElement>('history-view')
const historySearchInputEl = $<HTMLInputElement>('history-search-input')
const historyGroupsEl = $<HTMLElement>('history-groups')
const btnClearHistoryEl = $<HTMLButtonElement>('btn-clear-history')

const btnReaderEl = $<HTMLButtonElement>('btn-reader')
const readerOverlayEl = $<HTMLElement>('reader-overlay')
const readerSiteEl = $<HTMLElement>('reader-site')
const readerMinsEl = $<HTMLElement>('reader-mins')
const readerArticleEl = $<HTMLElement>('reader-article')

const dlActiveDotEl = $<HTMLElement>('dl-active-dot')
const downloadsDrawerEl = $<HTMLElement>('downloads-drawer')
const downloadsListEl = $<HTMLElement>('downloads-list')

let historyMode: 'all' | 'top' = 'all'
let clearHistoryConfirm = false
let readerTheme: 'dark' | 'sepia' | 'light' =
  (localStorage.getItem('enteng-reader-theme') as 'dark' | 'sepia' | 'light') || 'dark'
let readerFontPx = Math.max(14, Math.min(24, Number(localStorage.getItem('enteng-reader-font') || '18') || 18))

/* ================= FIND IN PAGE ================= */
export function openFindBar (): void {
  ui.findBarOpen = true
  findBarEl.classList.remove('hidden')
  syncOverlays()
  findInputEl.focus()
  findInputEl.select()
}

export function closeFindBar (): void {
  ui.findBarOpen = false
  findBarEl.classList.add('hidden')
  window.enteng.stopFindInPage()
  syncOverlays()
}

/* ================= READER MODE ================= */
function applyReaderPrefs (): void {
  readerOverlayEl.classList.remove('theme-dark', 'theme-sepia', 'theme-light')
  readerOverlayEl.classList.add(`theme-${readerTheme}`)
  readerOverlayEl.style.setProperty('--reader-font-size', `${readerFontPx}px`)
  document.querySelectorAll('#reader-theme-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-rtheme') === readerTheme)
  })
}

function renderReaderArticle (article: ReaderArticle): void {
  readerSiteEl.textContent = article.siteName
  readerMinsEl.textContent = `${article.readingMinutes} min read`
  readerArticleEl.innerHTML = ''

  const h1 = document.createElement('h1')
  h1.textContent = article.title
  readerArticleEl.appendChild(h1)

  const bylineParts = [article.byline, displayHostFromUrl(article.url)].filter(Boolean)
  if (bylineParts.length > 0) {
    const meta = document.createElement('div')
    meta.className = 'reader-byline'
    meta.textContent = bylineParts.join(' · ')
    readerArticleEl.appendChild(meta)
  }

  let activeUl: HTMLUListElement | null = null
  for (const blk of article.blocks) {
    if (blk.tag === 'li') {
      if (!activeUl) {
        activeUl = document.createElement('ul')
        readerArticleEl.appendChild(activeUl)
      }
      const li = document.createElement('li')
      li.textContent = blk.text
      activeUl.appendChild(li)
      continue
    }
    activeUl = null
    const el = document.createElement(blk.tag)
    el.textContent = blk.text
    readerArticleEl.appendChild(el)
  }
}

export function closeReaderMode (): void {
  if (!ui.readerOpen) return
  ui.readerOpen = false
  ui.readerTabId = null
  readerOverlayEl.classList.add('hidden')
  btnReaderEl.classList.remove('active')
  $<HTMLElement>('empty-view').classList.toggle('hidden', Boolean(ui.state?.activeTabId) || ui.historyOpen)
  syncOverlays()
}

export async function toggleReaderMode (onBeforeOpen?: () => void): Promise<void> {
  if (ui.readerOpen) {
    closeReaderMode()
    return
  }
  if (!ui.state?.activeTabId) {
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
  applyReaderPrefs()
  renderReaderArticle(article)
  ui.readerOpen = true
  ui.readerTabId = ui.state.activeTabId
  $<HTMLElement>('empty-view').classList.add('hidden')
  readerOverlayEl.classList.remove('hidden')
  btnReaderEl.classList.add('active')
  syncOverlays()
}

/* ================= HISTORY VIEW ================= */
function resetClearHistoryBtn (): void {
  clearHistoryConfirm = false
  const label = btnClearHistoryEl.querySelector('span:last-child')
  if (label) label.textContent = 'Clear browsing data'
}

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

function createHistoryRow (item: HistoryEntry, showVisits: boolean): HTMLElement {
  const row = document.createElement('div')
  row.className = 'history-row'
  const iconUrl = faviconForURL(item.url)
  const host = displayHostFromUrl(item.url)
  const timeText = showVisits
    ? `${item.visitCount} visits`
    : new Date(item.lastVisited).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  row.innerHTML = `
    <span class="history-time">${escapeHTML(timeText)}</span>
    ${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : tablerIcon('globe', 14)}
    <span class="history-title" style="flex:1;min-width:0">${escapeHTML(item.title || host)}</span>
    <span class="history-domain">${escapeHTML(host)}</span>
  `
  const delBtn = document.createElement('button')
  delBtn.className = 'history-del-btn'
  delBtn.title = 'Remove from history'
  delBtn.innerHTML = tablerIcon('x', 13)
  delBtn.onclick = async (e) => {
    e.stopPropagation()
    await window.enteng.deleteHistory(item.url)
    await loadHistoryView()
  }
  row.appendChild(delBtn)
  row.onclick = () => {
    closeHistoryView()
    window.enteng.openTab(item.url)
  }
  return row
}

export async function loadHistoryView (): Promise<void> {
  const entries = await window.enteng.searchHistory(historySearchInputEl.value.trim(), 250)
  historyGroupsEl.innerHTML = ''
  if (entries.length === 0) {
    historyGroupsEl.innerHTML = '<div class="history-card"><div class="history-empty">No matching browsing history yet.</div></div>'
    return
  }

  if (historyMode === 'top') {
    const sorted = [...entries].sort((a, b) => b.visitCount - a.visitCount).slice(0, 50)
    const card = document.createElement('div')
    card.className = 'history-card'
    card.innerHTML = '<div class="history-card-hdr">Most Visited Sites</div>'
    for (const item of sorted) card.appendChild(createHistoryRow(item, true))
    historyGroupsEl.appendChild(card)
    return
  }

  const groups = new Map<string, HistoryEntry[]>()
  for (const item of entries) {
    const label = dayBucketLabel(item.lastVisited)
    const list = groups.get(label) || []
    list.push(item)
    groups.set(label, list)
  }
  for (const [label, items] of groups.entries()) {
    const card = document.createElement('div')
    card.className = 'history-card'
    const hdr = document.createElement('div')
    hdr.className = 'history-card-hdr'
    hdr.textContent = label
    card.appendChild(hdr)
    for (const item of items) card.appendChild(createHistoryRow(item, false))
    historyGroupsEl.appendChild(card)
  }
}

export async function openHistoryView (onBeforeOpen?: () => void): Promise<void> {
  onBeforeOpen?.()
  ui.historyOpen = true
  clearHistoryConfirm = false
  resetClearHistoryBtn()
  historyViewEl.classList.remove('hidden')
  $<HTMLElement>('empty-view').classList.add('hidden')
  syncOverlays()
  await loadHistoryView()
  historySearchInputEl.focus()
}

export function closeHistoryView (): void {
  if (!ui.historyOpen) return
  ui.historyOpen = false
  historyViewEl.classList.add('hidden')
  $<HTMLElement>('empty-view').classList.toggle('hidden', Boolean(ui.state?.activeTabId))
  syncOverlays()
}

/* ================= DOWNLOADS DRAWER ================= */
export function renderDownloadsDrawer (list: DownloadStatus[]): void {
  downloadsListEl.innerHTML = ''
  if (list.length === 0) {
    downloadsListEl.innerHTML = '<div class="srow"><span class="sdesc">No downloads yet.</span></div>'
    return
  }
  for (const dl of list) {
    const pct = dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0
    const item = document.createElement('div')
    item.className = 'dl-item'
    item.setAttribute('data-dl-id', dl.id)
    const metaText =
      dl.state === 'progressing'
        ? `${dl.paused ? 'Paused · ' : ''}${formatBytes(dl.receivedBytes)}${dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct}%)` : ''}`
        : `${dl.state} · ${formatBytes(dl.receivedBytes || dl.totalBytes)}`

    item.innerHTML = `
      <div class="dl-item-top">
        <span class="dl-item-name" title="${escapeHTML(dl.filename)}">${escapeHTML(dl.filename)}</span>
        <span class="dl-item-meta" data-dl-meta>${escapeHTML(metaText)}</span>
      </div>
      ${
        dl.state === 'progressing'
          ? `<div class="dl-progress-track"><div class="dl-progress-fill" data-dl-fill style="width:${pct}%"></div></div>`
          : ''
      }
    `
    const actions = document.createElement('div')
    actions.className = 'dl-item-actions'

    if (dl.state === 'progressing') {
      const pauseBtn = document.createElement('button')
      pauseBtn.className = 'pill-btn'
      pauseBtn.textContent = dl.paused ? 'Resume' : 'Pause'
      pauseBtn.onclick = () => (dl.paused ? window.enteng.resumeDownload(dl.id) : window.enteng.pauseDownload(dl.id))
      const cancelBtn = document.createElement('button')
      cancelBtn.className = 'pill-btn danger'
      cancelBtn.textContent = 'Cancel'
      cancelBtn.onclick = () => window.enteng.cancelDownload(dl.id)
      actions.append(pauseBtn, cancelBtn)
    } else {
      if (dl.state === 'completed' && dl.savePath) {
        const openBtn = document.createElement('button')
        openBtn.className = 'pill-btn'
        openBtn.textContent = 'Open'
        openBtn.onclick = () => window.enteng.openDownload(dl.id)
        const finderBtn = document.createElement('button')
        finderBtn.className = 'pill-btn'
        finderBtn.textContent = 'Finder'
        finderBtn.onclick = () => window.enteng.showDownloadInFinder(dl.id)
        actions.append(openBtn, finderBtn)
      }
      const remBtn = document.createElement('button')
      remBtn.className = 'pill-btn'
      remBtn.textContent = 'Remove'
      remBtn.onclick = () => window.enteng.removeDownload(dl.id)
      actions.appendChild(remBtn)
    }
    item.appendChild(actions)
    downloadsListEl.appendChild(item)
  }
}

export function updateDownloadProgressUI (dl: DownloadStatus): void {
  if (ui.state) {
    const idx = ui.state.downloads.findIndex((x) => x.id === dl.id)
    if (idx !== -1) ui.state.downloads[idx] = dl
    else ui.state.downloads.unshift(dl)
  }
  dlActiveDotEl.classList.remove('hidden')
  if (!ui.downloadsDrawerOpen) return
  const row = downloadsListEl.querySelector<HTMLElement>(`[data-dl-id="${CSS.escape(dl.id)}"]`)
  if (!row) {
    if (ui.state) renderDownloadsDrawer(ui.state.downloads)
    return
  }
  const pct = dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0
  const metaEl = row.querySelector<HTMLElement>('[data-dl-meta]')
  const fillEl = row.querySelector<HTMLElement>('[data-dl-fill]')
  if (metaEl) {
    metaEl.textContent = `${dl.paused ? 'Paused · ' : ''}${formatBytes(dl.receivedBytes)}${dl.totalBytes > 0 ? ` / ${formatBytes(dl.totalBytes)} (${pct}%)` : ''}`
  }
  if (fillEl) fillEl.style.width = `${pct}%`
}

export function toggleDownloadsDrawer (force?: boolean): void {
  ui.downloadsDrawerOpen = force !== undefined ? force : !ui.downloadsDrawerOpen
  downloadsDrawerEl.classList.toggle('hidden', !ui.downloadsDrawerOpen)
  if (ui.downloadsDrawerOpen && ui.state) renderDownloadsDrawer(ui.state.downloads)
  syncOverlays()
}

export function bindOverlayEvents (onBeforeReaderOpen: () => void, onBeforeHistoryOpen: () => void): void {
  findInputEl.oninput = () => window.enteng.findInPage(findInputEl.value, true)
  findInputEl.onkeydown = (e) => {
    if (e.key === 'Escape') closeFindBar()
    else if (e.key === 'Enter') window.enteng.findInPage(findInputEl.value, !e.shiftKey)
  }
  $('find-next').onclick = () => window.enteng.findInPage(findInputEl.value, true)
  $('find-prev').onclick = () => window.enteng.findInPage(findInputEl.value, false)
  $('find-close').onclick = () => closeFindBar()

  btnReaderEl.onclick = () => void toggleReaderMode(onBeforeReaderOpen)
  $('reader-close').onclick = () => closeReaderMode()
  document.querySelectorAll('#reader-theme-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-rtheme') as 'dark' | 'sepia' | 'light' | null
      if (!t) return
      readerTheme = t
      localStorage.setItem('enteng-reader-theme', t)
      applyReaderPrefs()
    })
  })
  $('reader-font-dec').onclick = () => {
    readerFontPx = Math.max(14, readerFontPx - 1)
    localStorage.setItem('enteng-reader-font', String(readerFontPx))
    applyReaderPrefs()
  }
  $('reader-font-inc').onclick = () => {
    readerFontPx = Math.min(24, readerFontPx + 1)
    localStorage.setItem('enteng-reader-font', String(readerFontPx))
    applyReaderPrefs()
  }

  $('btn-history').onclick = () => void openHistoryView(onBeforeHistoryOpen)
  $('tb-history').onclick = () => void openHistoryView(onBeforeHistoryOpen)
  $('btn-close-history').onclick = () => closeHistoryView()
  $('history-close-x').onclick = () => closeHistoryView()
  historySearchInputEl.oninput = () => void loadHistoryView()
  document.querySelectorAll('.hnav-item[data-hmode]').forEach((el) => {
    el.addEventListener('click', () => {
      historyMode = (el.getAttribute('data-hmode') as 'all' | 'top') || 'all'
      document.querySelectorAll('.hnav-item[data-hmode]').forEach((b) => b.classList.toggle('active', b === el))
      void loadHistoryView()
    })
  })
  btnClearHistoryEl.onclick = async () => {
    if (!clearHistoryConfirm) {
      clearHistoryConfirm = true
      const label = btnClearHistoryEl.querySelector('span:last-child')
      if (label) label.textContent = 'Click again to clear all'
      setTimeout(() => {
        if (clearHistoryConfirm) resetClearHistoryBtn()
      }, 3500)
      return
    }
    await window.enteng.clearHistory()
    resetClearHistoryBtn()
    await loadHistoryView()
    showToast('Browsing history cleared')
  }

  $('btn-downloads').onclick = () => toggleDownloadsDrawer()
  $('tb-downloads').onclick = () => toggleDownloadsDrawer()
  $('dl-drawer-close').onclick = () => toggleDownloadsDrawer(false)
  $('dl-clear-done').onclick = () => window.enteng.clearCompletedDownloads()
}
