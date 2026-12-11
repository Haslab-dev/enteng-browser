import { AppStateSnapshot } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, escapeHTML, faviconForURL, generateStrongPassword, SettingsTabKey, showToast, syncOverlays, ui } from '../state'
import { closeSidebarPeekImmediate, closeSpacePopover, hideFavPreviewImmediate } from './sidebar'

const settingsOverlayEl = $<HTMLElement>('settings-overlay')
const settingsTitleEl = $<HTMLElement>('settings-title')
const setNavBackBtn = $<HTMLButtonElement>('set-nav-back')
const setNavFwdBtn = $<HTMLButtonElement>('set-nav-fwd')
const setSearchEngineEl = $<HTMLSelectElement>('set-search-engine')
const layoutOptTopbarBtn = $<HTMLButtonElement>('layout-opt-topbar')
const layoutOptSidebarBtn = $<HTMLButtonElement>('layout-opt-sidebar')
const setExtendTintBtn = $<HTMLButtonElement>('set-extend-tint')
const setThemeGroupEl = $<HTMLElement>('set-theme-group')
const setAutopipBtn = $<HTMLButtonElement>('set-autopip')
const setLittleEntengBtn = $<HTMLButtonElement>('set-little-enteng')
const setAdblockBtn = $<HTMLButtonElement>('set-adblock')
const setDefaultBrowserStatusEl = $<HTMLElement>('set-default-browser-status')
const btnSetDefaultBrowserEl = $<HTMLButtonElement>('btn-set-default-browser')
const setHistoryCountEl = $<HTMLElement>('set-history-count')
const spacesManageListEl = $<HTMLElement>('spaces-manage-list')
const routingRulesListEl = $<HTMLElement>('routing-rules-list')
const newRuleSpaceEl = $<HTMLSelectElement>('new-rule-space')
const setPermissionsListEl = $<HTMLElement>('set-permissions-list')

const importSourcesEl = $<HTMLElement>('import-sources')
const importStatusEl = $<HTMLElement>('import-status')
const vaultStatsEl = $<HTMLElement>('vault-stats')
const vaultStatusEl = $<HTMLElement>('vault-status')
const vaultSearchEl = $<HTMLInputElement>('vault-search')
const vaultListEl = $<HTMLElement>('vault-list')
const vaultListViewEl = $<HTMLElement>('vault-list-view')
const vaultDetailViewEl = $<HTMLElement>('vault-detail-view')
const vaultDetailTitleEl = $<HTMLElement>('vault-detail-title')
const vdOriginEl = $<HTMLInputElement>('vd-origin')
const vdUsernameEl = $<HTMLInputElement>('vd-username')
const vdPasswordEl = $<HTMLInputElement>('vd-password')
const vdNoteEl = $<HTMLInputElement>('vd-note')
const vdDeleteBtn = $<HTMLButtonElement>('vd-delete')
const vdTogglePassBtn = $<HTMLButtonElement>('vd-toggle-pass')

const savePassBannerEl = $<HTMLElement>('save-pass-banner')
const savePassHostEl = $<HTMLElement>('save-pass-host')
const spOriginEl = $<HTMLInputElement>('sp-origin')
const spUsernameEl = $<HTMLInputElement>('sp-username')
const spPasswordEl = $<HTMLInputElement>('sp-password')
const spTogglePassBtn = $<HTMLButtonElement>('sp-toggle-pass')
const savePassYesBtn = $<HTMLButtonElement>('save-pass-yes')

const syncFolderLabelEl = $<HTMLElement>('sync-folder-label')
const syncStatusDescEl = $<HTMLElement>('sync-status-desc')
const btnSyncClearEl = $<HTMLButtonElement>('btn-sync-clear')
const syncVaultModeEl = $<HTMLElement>('sync-vault-mode')
const syncMasterRowEl = $<HTMLElement>('sync-master-row')
const syncMasterTitleEl = $<HTMLElement>('sync-master-title')
const syncMasterPwEl = $<HTMLInputElement>('sync-master-pw')
const btnSyncMasterActionEl = $<HTMLButtonElement>('btn-sync-master-action')

const SPACE_ACCENTS: Array<{ label: string; hex: string }> = [
  { label: 'Slate', hex: '#94A3B8' },
  { label: 'Indigo', hex: '#818CF8' },
  { label: 'Emerald', hex: '#34D399' },
  { label: 'Blue', hex: '#60A5FA' },
  { label: 'Rose', hex: '#FB7185' },
  { label: 'Amber', hex: '#FBBF24' }
]

let settingsNavHistory: SettingsTabKey[] = ['general']
let settingsNavIndex = 0
let activeVaultEditId: string | null = null
let cbdScope: 'current' | 'all' = 'current'
let cbdRange: '1h' | '24h' | 'all' = 'all'
let lastPromptedOrigin = ''

export async function openSettingsModal (tab: SettingsTabKey = 'general', onBeforeOpen?: () => void): Promise<void> {
  onBeforeOpen?.()
  closeSidebarPeekImmediate()
  closeSpacePopover()
  hideFavPreviewImmediate()
  ui.settingsOpen = true
  settingsOverlayEl.classList.remove('hidden')
  switchSettingsTab(tab, true)
  syncOverlays()
  await loadImportSources()
}

export function closeSettingsModal (): void {
  ui.settingsOpen = false
  settingsOverlayEl.classList.add('hidden')
  syncOverlays()
}

function switchSettingsTab (tab: SettingsTabKey, pushHistory = true): void {
  const titles: Record<SettingsTabKey, string> = {
    general: 'General',
    tabs: 'Tabs',
    privacy: 'Privacy',
    spaces: 'Spaces',
    vault: 'Password Vault',
    sync: 'Sync & E2EE',
    migration: 'Migration & Import',
    shortcuts: 'Keyboard Shortcuts'
  }
  if (pushHistory && settingsNavHistory[settingsNavIndex] !== tab) {
    settingsNavHistory = settingsNavHistory.slice(0, settingsNavIndex + 1)
    settingsNavHistory.push(tab)
    settingsNavIndex = settingsNavHistory.length - 1
  }
  setNavBackBtn.disabled = settingsNavIndex <= 0
  setNavFwdBtn.disabled = settingsNavIndex >= settingsNavHistory.length - 1
  settingsTitleEl.textContent = titles[tab]
  document.querySelectorAll('.snav-item').forEach((el) => el.classList.toggle('active', el.getAttribute('data-tab') === tab))
  document.querySelectorAll('.stab-content').forEach((el) => el.classList.toggle('hidden', el.id !== `stab-${tab}`))
  if (tab === 'vault') void showVaultList()
}

async function showVaultList (): Promise<void> {
  vaultDetailViewEl.classList.add('hidden')
  vaultListViewEl.classList.remove('hidden')
  if (ui.state?.syncStatus?.vaultMode === 'e2ee-locked') {
    vaultListEl.innerHTML =
      '<div class="srow"><span class="sdesc">Vault is locked (vault.enc). Unlock with your Master Password in Settings → Sync.</span></div>'
    return
  }
  const items = await window.enteng.listVault(vaultSearchEl.value.trim())
  vaultListEl.innerHTML = ''
  if (items.length === 0) {
    vaultListEl.innerHTML = '<div class="srow"><span class="sdesc">No saved passwords yet. Click Add or Import CSV.</span></div>'
    return
  }
  for (const item of items) {
    const row = document.createElement('button')
    row.className = 'vault-row'
    const iconUrl = faviconForURL(item.origin)
    row.innerHTML = `
      ${iconUrl ? `<img class="tab-favicon" src="${iconUrl}" alt="" />` : tablerIcon('key', 15)}
      <div style="flex:1;min-width:0">
        <div class="tab-title">${escapeHTML(item.origin.replace(/^https?:\/\//, ''))}</div>
        <div class="sdesc">${escapeHTML(item.username || '(no username)')}</div>
      </div>
      ${tablerIcon('chevron-right', 14)}
    `
    row.onclick = () => void openVaultDetail(item.id)
    vaultListEl.appendChild(row)
  }
}

async function openVaultDetail (id: string | null): Promise<void> {
  vaultStatusEl.textContent = ''
  vdPasswordEl.type = 'password'
  vdTogglePassBtn.innerHTML = tablerIcon('eye', 14)

  if (!id) {
    activeVaultEditId = null
    vaultDetailTitleEl.textContent = 'Add Password'
    vdOriginEl.value = ''
    vdUsernameEl.value = ''
    vdPasswordEl.value = ''
    vdNoteEl.value = ''
    vdDeleteBtn.classList.add('hidden')
  } else {
    const detail = await window.enteng.getVaultDetail(id)
    if (!detail) return
    activeVaultEditId = detail.id
    vaultDetailTitleEl.textContent = detail.origin.replace(/^https?:\/\//, '')
    vdOriginEl.value = detail.origin
    vdUsernameEl.value = detail.username
    vdPasswordEl.value = detail.password
    vdNoteEl.value = detail.note || ''
    vdDeleteBtn.classList.remove('hidden')
  }

  vaultListViewEl.classList.add('hidden')
  vaultDetailViewEl.classList.remove('hidden')
}

async function loadImportSources (): Promise<void> {
  const sources = await window.enteng.detectImportSources()
  importSourcesEl.innerHTML = ''
  if (sources.length === 0) {
    importSourcesEl.innerHTML = '<div class="srow"><span class="sdesc">No Arc, Dia, or Chrome profiles detected.</span></div>'
    return
  }
  for (const src of sources) {
    const row = document.createElement('div')
    row.className = 'srow'
    const flags = [
      src.hasSidebar ? 'Spaces' : '',
      src.hasBookmarks ? 'Bookmarks' : '',
      src.hasHistory ? 'History' : '',
      src.hasPreferences ? 'Prefs' : ''
    ]
      .filter(Boolean)
      .join(' · ')
    row.innerHTML = `<div><div class="slabel">${escapeHTML(src.name)}</div><div class="sdesc">${escapeHTML(flags)}</div></div>`
    const btn = document.createElement('button')
    btn.className = 'pill-btn'
    btn.textContent = 'Import All'
    btn.onclick = async () => {
      btn.disabled = true
      btn.textContent = 'Importing...'
      const res = await window.enteng.runImport(src.id)
      btn.textContent = 'Done'
      importStatusEl.textContent = `Imported ${res.spacesImported} spaces, ${res.foldersImported} folders, ${res.bookmarksImported} bookmarks, ${res.historyImported} history items.`
    }
    row.appendChild(btn)
    importSourcesEl.appendChild(row)
  }
}

function renderPermissionsSettings (perms: Record<string, Record<string, 'allow' | 'block'>>): void {
  setPermissionsListEl.innerHTML = ''
  const origins = Object.keys(perms).sort()
  if (origins.length === 0) {
    setPermissionsListEl.innerHTML = '<div class="srow"><span class="sdesc">No custom site permissions saved yet. Sensitive requests prompt before allowing.</span></div>'
    return
  }
  for (const origin of origins) {
    for (const [permKey, decision] of Object.entries(perms[origin])) {
      const row = document.createElement('div')
      row.className = 'srow'
      row.innerHTML = `
        <div>
          <div class="slabel">${escapeHTML(origin.replace(/^https?:\/\//, ''))}</div>
          <div class="sdesc">${escapeHTML(permKey)} · ${escapeHTML(decision)}</div>
        </div>
      `
      const revBtn = document.createElement('button')
      revBtn.className = 'pill-btn'
      revBtn.textContent = 'Revoke'
      revBtn.onclick = () => window.enteng.revokePermission(origin, permKey)
      row.appendChild(revBtn)
      setPermissionsListEl.appendChild(row)
    }
  }
}

export function renderSettingsState (s: AppStateSnapshot): void {
  if (!ui.settingsOpen) return // CR-001: four full list rebuilds per push even while hidden — gate on visibility
  const isTopbarMode = s.settings.tabLayout === 'topbar'
  const extendTint = s.settings.extendTint !== false
  const autoPip = s.settings.autoPipEnabled !== false

  setHistoryCountEl.textContent = `${s.historyCount} saved URLs stored locally`
  const modeLabel =
    s.syncStatus?.vaultMode === 'e2ee-unlocked'
      ? 'E2EE Unlocked'
      : s.syncStatus?.vaultMode === 'e2ee-locked'
        ? 'E2EE Locked'
        : 'macOS Keychain'
  vaultStatsEl.textContent = `${s.vaultCount} saved credential(s) · ${modeLabel}`
  setSearchEngineEl.value = s.settings.searchEngineUrl || 'https://www.google.com/search?q='
  layoutOptTopbarBtn.classList.toggle('active', isTopbarMode)
  layoutOptSidebarBtn.classList.toggle('active', !isTopbarMode)

  // CR-2026.12-PLATFORM-01 WS-01: reflect the persisted appearance preference
  const themeMode = s.settings.themeMode ?? 'system'
  setThemeGroupEl.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-theme-mode') === themeMode)
  })

  setExtendTintBtn.classList.toggle('on', extendTint)
  setExtendTintBtn.setAttribute('aria-checked', String(extendTint))
  setAutopipBtn.classList.toggle('on', autoPip)
  setAutopipBtn.setAttribute('aria-checked', String(autoPip))
  const littleOn = s.settings.openExternalInLittleEnteng !== false
  setLittleEntengBtn.classList.toggle('on', littleOn)
  setLittleEntengBtn.setAttribute('aria-checked', String(littleOn))

  const isDefault = Boolean(s.isDefaultBrowser)
  setDefaultBrowserStatusEl.textContent = isDefault
    ? 'Enteng is currently your default browser for http/https links'
    : 'Enteng is not set as your default browser'
  btnSetDefaultBrowserEl.textContent = isDefault ? 'Default' : 'Set as Default'
  btnSetDefaultBrowserEl.disabled = isDefault

  setAdblockBtn.classList.toggle('on', s.settings.adblockEnabled)
  setAdblockBtn.setAttribute('aria-checked', String(s.settings.adblockEnabled))

  document.querySelectorAll('#set-autosleep-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.getAttribute('data-mins')) === s.settings.autoSleepMinutes)
  })
  const activeCap = s.settings.maxActiveTabs ?? 5
  document.querySelectorAll('#set-maxactive-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.getAttribute('data-cap')) === activeCap)
  })
  document.querySelectorAll('#set-archive-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.getAttribute('data-hours')) === s.settings.archiveHours)
  })
  const bloatMb = s.settings.bloatThresholdMB ?? 650
  document.querySelectorAll('#set-bloat-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.getAttribute('data-mb')) === bloatMb)
  })

  spacesManageListEl.innerHTML = ''
  newRuleSpaceEl.innerHTML = ''
  for (const sp of s.spaces) {
    const opt = document.createElement('option')
    opt.value = sp.id
    opt.textContent = sp.name
    newRuleSpaceEl.appendChild(opt)
  }
  for (const sp of s.spaces) {
    const row = document.createElement('div')
    row.className = 'srow'
    row.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px">
        <span class="dot" style="background:${escapeHTML(sp.accent)}"></span>
        <div>
          <div class="slabel">${escapeHTML(sp.name)}</div>
          <div class="sdesc">${escapeHTML(sp.partition)}</div>
        </div>
      </div>
    `
    const right = document.createElement('div')
    right.style.cssText = 'display:flex;align-items:center;gap:10px;'
    if (!s.isPrivate) {
      const swatches = document.createElement('div')
      swatches.className = 'space-swatches'
      for (const opt of SPACE_ACCENTS) {
        const dotBtn = document.createElement('button')
        dotBtn.type = 'button'
        dotBtn.className = `space-swatch${sp.accent.toLowerCase() === opt.hex.toLowerCase() ? ' active' : ''}`
        dotBtn.style.background = opt.hex
        dotBtn.title = `${opt.label} Tint`
        dotBtn.onclick = () => window.enteng.setSpaceAccent(sp.id, opt.hex)
        swatches.appendChild(dotBtn)
      }
      right.appendChild(swatches)
    }
    const switchBtn = document.createElement('button')
    switchBtn.className = `pill-btn${sp.id === s.activeSpaceId ? ' primary-green' : ''}`
    switchBtn.textContent = sp.id === s.activeSpaceId ? 'Active' : 'Switch'
    switchBtn.disabled = sp.id === s.activeSpaceId
    switchBtn.onclick = () => window.enteng.switchSpace(sp.id)
    right.appendChild(switchBtn)
    row.appendChild(right)
    spacesManageListEl.appendChild(row)
  }

  routingRulesListEl.innerHTML = ''
  const rules = s.routingRules || []
  if (rules.length === 0) {
    routingRulesListEl.innerHTML = '<div class="srow"><span class="sdesc">No URL routing rules configured.</span></div>'
  } else {
    for (const rule of rules) {
      const targetSp = s.spaces.find((sp) => sp.id === rule.spaceId)
      const rRow = document.createElement('div')
      rRow.className = 'srow'
      rRow.innerHTML = `
        <div>
          <div class="slabel"><code>${escapeHTML(rule.pattern)}</code></div>
          <div class="sdesc">Routes to ${escapeHTML(targetSp?.name || rule.spaceId)} Space</div>
        </div>
      `
      const delBtn = document.createElement('button')
      delBtn.className = 'pill-btn'
      delBtn.textContent = 'Remove'
      delBtn.onclick = () => window.enteng.removeRoutingRule(rule.id)
      rRow.appendChild(delBtn)
      routingRulesListEl.appendChild(rRow)
    }
  }

  renderPermissionsSettings(s.permissions || {})

  if (s.syncStatus) {
    const sync = s.syncStatus
    syncFolderLabelEl.textContent = sync.syncFolderPath || 'Not configured (local-only)'
    btnSyncClearEl.classList.toggle('hidden', !sync.syncFolderPath)
    const timePart = sync.lastSyncAt ? `Last sync: ${new Date(sync.lastSyncAt).toLocaleTimeString()}` : 'Not synced yet'
    syncStatusDescEl.textContent = sync.lastError
      ? `Device ${sync.deviceId} · Error: ${sync.lastError}`
      : `Device ${sync.deviceId} · ${timePart}`

    if (sync.vaultMode === 'local') {
      syncVaultModeEl.textContent = 'Local macOS Keychain only (enable Master Password for cross-device E2EE)'
      syncMasterRowEl.classList.remove('hidden')
      syncMasterTitleEl.textContent = 'Enable Master Password (E2EE)'
      btnSyncMasterActionEl.textContent = 'Enable E2EE'
    } else if (sync.vaultMode === 'e2ee-locked') {
      syncVaultModeEl.textContent = 'E2EE Vault (vault.enc) is locked — enter Master Password to unlock'
      syncMasterRowEl.classList.remove('hidden')
      syncMasterTitleEl.textContent = 'Unlock Synced Vault'
      btnSyncMasterActionEl.textContent = 'Unlock'
    } else {
      syncVaultModeEl.textContent = 'E2EE Vault Unlocked (scrypt + AES-256-GCM · vault.enc ready to sync)'
      syncMasterRowEl.classList.add('hidden')
    }
  }

  if (s.pendingSaveCredential) {
    const key = `${s.pendingSaveCredential.origin}|${s.pendingSaveCredential.username}`
    if (savePassBannerEl.classList.contains('hidden') || lastPromptedOrigin !== key) {
      lastPromptedOrigin = key
      savePassHostEl.textContent = s.pendingSaveCredential.isUpdate
        ? `Update password for ${s.pendingSaveCredential.host}?`
        : `Save password for ${s.pendingSaveCredential.host}?`
      savePassYesBtn.textContent = s.pendingSaveCredential.isUpdate ? 'Update' : 'Save'
      spOriginEl.value = s.pendingSaveCredential.origin
      spUsernameEl.value = s.pendingSaveCredential.username
      spPasswordEl.value = s.pendingSaveCredential.password
      spPasswordEl.type = 'password'
      spTogglePassBtn.innerHTML = tablerIcon('eye', 14)
    }
    savePassBannerEl.classList.remove('hidden')
  } else {
    lastPromptedOrigin = ''
    savePassBannerEl.classList.add('hidden')
  }
}

export function bindSettingsEvents (onBeforeOpen: () => void): void {
  $('btn-settings').onclick = () => void openSettingsModal('general', onBeforeOpen)
  $('tb-settings').onclick = () => void openSettingsModal('general', onBeforeOpen)
  $('settings-close').onclick = () => closeSettingsModal()
  settingsOverlayEl.onclick = (e) => {
    if (e.target === settingsOverlayEl) closeSettingsModal()
  }

  document.querySelectorAll('.snav-item').forEach((el) => {
    el.addEventListener('click', () => {
      const tab = el.getAttribute('data-tab') as SettingsTabKey | null
      if (tab) switchSettingsTab(tab, true)
    })
  })
  setNavBackBtn.onclick = () => {
    if (settingsNavIndex > 0) switchSettingsTab(settingsNavHistory[--settingsNavIndex], false)
  }
  setNavFwdBtn.onclick = () => {
    if (settingsNavIndex < settingsNavHistory.length - 1) switchSettingsTab(settingsNavHistory[++settingsNavIndex], false)
  }

  setSearchEngineEl.onchange = () => {
    window.enteng.updateSettings({ searchEngineUrl: setSearchEngineEl.value })
    showToast('Search engine updated')
  }
  $('set-sleep-now').onclick = () => {
    window.enteng.sleepAllIdle()
    showToast('Slept idle tabs')
  }
  layoutOptTopbarBtn.onclick = () => window.enteng.updateSettings({ tabLayout: 'topbar' })
  layoutOptSidebarBtn.onclick = () => window.enteng.updateSettings({ tabLayout: 'sidebar' })
  setThemeGroupEl.querySelectorAll('.seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-theme-mode')
      if (mode === 'system' || mode === 'light' || mode === 'dark') {
        window.enteng.updateSettings({ themeMode: mode })
      }
    })
  )
  setExtendTintBtn.onclick = () => window.enteng.updateSettings({ extendTint: !(ui.state?.settings.extendTint !== false) })
  setAutopipBtn.onclick = () => window.enteng.updateSettings({ autoPipEnabled: !(ui.state?.settings.autoPipEnabled !== false) })
  setLittleEntengBtn.onclick = () =>
    window.enteng.updateSettings({ openExternalInLittleEnteng: !(ui.state?.settings.openExternalInLittleEnteng !== false) })
  btnSetDefaultBrowserEl.onclick = async () => {
    const ok = await window.enteng.setDefaultBrowser()
    showToast(ok ? 'Enteng set as default browser' : 'Could not register default handler (requires packaged macOS app)')
  }

  document.querySelectorAll('#set-autosleep-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => window.enteng.setAutoSleepMinutes(Number(btn.getAttribute('data-mins'))))
  )
  document.querySelectorAll('#set-maxactive-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => window.enteng.updateSettings({ maxActiveTabs: Number(btn.getAttribute('data-cap')) }))
  )
  document.querySelectorAll('#set-archive-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => window.enteng.updateSettings({ archiveHours: Number(btn.getAttribute('data-hours')) }))
  )
  document.querySelectorAll('#set-bloat-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => window.enteng.updateSettings({ bloatThresholdMB: Number(btn.getAttribute('data-mb')) }))
  )
  setAdblockBtn.onclick = () => window.enteng.toggleAdblock()

  document.querySelectorAll('#cbd-scope-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      cbdScope = (btn.getAttribute('data-cbd-scope') as 'current' | 'all') || 'current'
      document.querySelectorAll('#cbd-scope-group .seg-btn').forEach((b) => b.classList.toggle('active', b === btn))
    })
  )
  document.querySelectorAll('#cbd-range-group .seg-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      cbdRange = (btn.getAttribute('data-cbd-range') as '1h' | '24h' | 'all') || 'all'
      document.querySelectorAll('#cbd-range-group .seg-btn').forEach((b) => b.classList.toggle('active', b === btn))
    })
  )
  $('btn-cbd-run').onclick = async () => {
    const history = $<HTMLInputElement>('cbd-history').checked
    const cache = $<HTMLInputElement>('cbd-cache').checked
    const cookies = $<HTMLInputElement>('cbd-cookies').checked
    if (!history && !cache && !cookies) {
      showToast('Select at least one data type')
      return
    }
    await window.enteng.clearBrowsingData({ scope: cbdScope, range: cbdRange, history, cache, cookies })
    showToast('Selected browsing data cleared')
  }
  $('set-clear-history').onclick = async () => {
    await window.enteng.clearHistory()
    showToast('Local history cleared')
  }
  $('set-clear-cache').onclick = async () => {
    await window.enteng.clearCacheAndSleep()
    showToast('Cache cleared & idle tabs slept')
  }

  $('new-space-btn').onclick = () => {
    const inp = $<HTMLInputElement>('new-space-input')
    if (inp.value.trim()) {
      window.enteng.createSpace(inp.value.trim())
      inp.value = ''
      showToast('Space created')
    }
  }
  $('new-rule-btn').onclick = () => {
    const patEl = $<HTMLInputElement>('new-rule-pattern')
    const pat = patEl.value.trim()
    if (pat && newRuleSpaceEl.value) {
      window.enteng.addRoutingRule(pat, newRuleSpaceEl.value)
      patEl.value = ''
      showToast('Routing rule added')
    }
  }
  $('new-folder-btn').onclick = () => {
    const inp = $<HTMLInputElement>('new-folder-input')
    if (inp.value.trim()) {
      window.enteng.createFolder(inp.value.trim())
      inp.value = ''
      showToast('Folder created')
    }
  }
  $('btn-import-html').onclick = async () => {
    const res = await window.enteng.importBookmarksHTML()
    if (res.foldersImported > 0 || res.bookmarksImported > 0) {
      importStatusEl.textContent = `Imported ${res.foldersImported} new folder(s) and ${res.bookmarksImported} bookmark(s) from HTML.`
    }
  }
  $('btn-import-csv').onclick = async () => {
    const res = await window.enteng.importVaultCSV()
    if (res.imported > 0) {
      vaultStatusEl.textContent = `Imported ${res.imported} credential(s) into Keychain Vault.`
      void showVaultList()
    }
  }

  vaultSearchEl.oninput = () => void showVaultList()
  $('btn-vault-add').onclick = () => void openVaultDetail(null)
  $('vault-back').onclick = () => void showVaultList()
  vdTogglePassBtn.onclick = () => {
    const show = vdPasswordEl.type === 'password'
    vdPasswordEl.type = show ? 'text' : 'password'
    vdTogglePassBtn.innerHTML = tablerIcon(show ? 'eye-off' : 'eye', 14)
  }
  $('vd-generate').onclick = () => {
    vdPasswordEl.value = generateStrongPassword(18)
    vdPasswordEl.type = 'text'
    vdTogglePassBtn.innerHTML = tablerIcon('eye-off', 14)
    showToast('Strong password generated')
  }
  $('vd-copy-user').onclick = () => {
    if (vdUsernameEl.value) {
      void navigator.clipboard.writeText(vdUsernameEl.value)
      showToast('Username copied')
    }
  }
  $('vd-copy-pass').onclick = () => {
    if (vdPasswordEl.value) {
      void navigator.clipboard.writeText(vdPasswordEl.value)
      showToast('Password copied')
    }
  }
  $('vd-save').onclick = async () => {
    if (!vdOriginEl.value.trim() || !vdPasswordEl.value) return
    await window.enteng.saveVaultItem({
      id: activeVaultEditId,
      origin: vdOriginEl.value.trim(),
      username: vdUsernameEl.value.trim(),
      password: vdPasswordEl.value,
      note: vdNoteEl.value.trim()
    })
    vaultStatusEl.textContent = 'Password saved to Keychain Vault.'
    void showVaultList()
  }
  vdDeleteBtn.onclick = async () => {
    if (!activeVaultEditId) return
    await window.enteng.deleteVaultItem(activeVaultEditId)
    vaultStatusEl.textContent = 'Password deleted.'
    void showVaultList()
  }

  $('save-pass-yes').onclick = () => {
    window.enteng.confirmSavePassword({
      origin: spOriginEl.value.trim(),
      username: spUsernameEl.value.trim(),
      password: spPasswordEl.value
    })
    showToast('Password saved to Keychain Vault')
  }
  $('save-pass-no').onclick = () => window.enteng.dismissSavePassword()
  $('save-pass-skip').onclick = () => window.enteng.dismissSavePassword()
  $('save-pass-never').onclick = () => {
    window.enteng.neverSavePassword(spOriginEl.value.trim())
    showToast('Added site to never-save list')
  }
  spTogglePassBtn.onclick = () => {
    const show = spPasswordEl.type === 'password'
    spPasswordEl.type = show ? 'text' : 'password'
    spTogglePassBtn.innerHTML = tablerIcon(show ? 'eye-off' : 'eye', 14)
  }

  $('btn-sync-pick').onclick = async () => {
    const res = await window.enteng.pickSyncFolder()
    if (res.path) {
      showToast(res.ok ? 'Sync folder connected & synced' : `Folder set (${res.error || 'offline'})`)
    }
  }
  btnSyncClearEl.onclick = async () => {
    await window.enteng.clearSyncFolder()
    showToast('Sync folder disconnected')
  }
  $('btn-sync-now').onclick = async () => {
    const res = await window.enteng.syncNow()
    showToast(res.ok ? 'Sync completed' : res.error || 'Sync failed')
  }
  btnSyncMasterActionEl.onclick = async () => {
    const pw = syncMasterPwEl.value
    if (!pw) return
    const mode = ui.state?.syncStatus?.vaultMode
    if (mode === 'e2ee-locked') {
      const ok = await window.enteng.unlockMasterPassword(pw)
      if (ok) {
        syncMasterPwEl.value = ''
        showToast('E2EE Vault unlocked')
      } else {
        showToast('Incorrect Master Password')
      }
    } else {
      const res = await window.enteng.setupMasterPassword(pw)
      if (res.ok) {
        syncMasterPwEl.value = ''
        showToast('E2EE Vault enabled (vault.enc)')
      } else {
        showToast(res.error || 'Failed to enable E2EE')
      }
    }
  }
}
