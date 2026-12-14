import { createEffect, createRoot, createSignal, For, Show } from 'solid-js'
import { render as solidRender } from 'solid-js/web'
import type { ImportSourceInfo, VaultListItem } from '../../shared/types'
import { tablerIcon } from '../icons'
import { $, faviconForURL, generateStrongPassword, showToast, syncOverlays, ui } from '../state'
import type { SettingsTabKey } from '../state'
import { trapFocusInModal } from './a11y'
import { hideFavPreviewImmediate } from './Favorites'
import { Icon } from './Icon'
import { closeSidebarPeekImmediate, closeSpacePopover, hideFolderPeekImmediate } from './Sidebar'
import { appState } from './store'

const SPACE_ACCENTS: Array<{ label: string; hex: string }> = [
  { label: 'Slate', hex: '#94A3B8' },
  { label: 'Indigo', hex: '#818CF8' },
  { label: 'Emerald', hex: '#34D399' },
  { label: 'Blue', hex: '#60A5FA' },
  { label: 'Rose', hex: '#FB7185' },
  { label: 'Amber', hex: '#FBBF24' }
]

const [settingsOpen, setSettingsOpen] = createSignal(false)
const [activeTab, setActiveTab] = createSignal<SettingsTabKey>('general')
const [vaultItems, setVaultItems] = createSignal<VaultListItem[]>([])
const [importSources, setImportSources] = createSignal<ImportSourceInfo[]>([])
const [importBusyId, setImportBusyId] = createSignal<string | null>(null)

let settingsNavHistory: SettingsTabKey[] = ['general']
let settingsNavIndex = 0
let activeVaultEditId: string | null = null
let cbdScope: 'current' | 'all' = 'current'
let cbdRange: '1h' | '24h' | 'all' = 'all'
let lastPromptedOrigin = ''
let releaseSettingsTrap: (() => void) | null = null

export async function openSettingsModal (tab: SettingsTabKey = 'general', onBeforeOpen?: () => void): Promise<void> {
  onBeforeOpen?.()
  closeSidebarPeekImmediate()
  closeSpacePopover()
  hideFavPreviewImmediate()
  hideFolderPeekImmediate()
  ui.settingsOpen = true
  setSettingsOpen(true)
  switchSettingsTab(tab, true)
  releaseSettingsTrap?.()
  releaseSettingsTrap = trapFocusInModal($<HTMLElement>('settings-overlay'))
  syncOverlays()
  const sources = await window.enteng.detectImportSources()
  setImportSources(sources)
}

export function closeSettingsModal (): void {
  ui.settingsOpen = false
  setSettingsOpen(false)
  releaseSettingsTrap?.()
  releaseSettingsTrap = null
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
  setActiveTab(tab)
  $<HTMLButtonElement>('set-nav-back').disabled = settingsNavIndex <= 0
  $<HTMLButtonElement>('set-nav-fwd').disabled = settingsNavIndex >= settingsNavHistory.length - 1
  $<HTMLElement>('settings-title').textContent = titles[tab]
  document.querySelectorAll('.snav-item').forEach((el) => el.classList.toggle('active', el.getAttribute('data-tab') === tab))
  document.querySelectorAll('.stab-content').forEach((el) => el.classList.toggle('hidden', el.id !== `stab-${tab}`))
  if (tab === 'vault') void showVaultList()
}

async function showVaultList (): Promise<void> {
  $<HTMLElement>('vault-detail-view').classList.add('hidden')
  $<HTMLElement>('vault-list-view').classList.remove('hidden')
  if (appState()?.syncStatus?.vaultMode === 'e2ee-locked') {
    setVaultItems([])
    return
  }
  const items = await window.enteng.listVault($<HTMLInputElement>('vault-search').value.trim())
  setVaultItems(items)
}

async function openVaultDetail (id: string | null): Promise<void> {
  $<HTMLElement>('vault-status').textContent = ''
  const vdPassEl = $<HTMLInputElement>('vd-password')
  const vdToggleBtn = $<HTMLButtonElement>('vd-toggle-pass')
  vdPassEl.type = 'password'
  vdToggleBtn.innerHTML = tablerIcon('eye', 14)

  if (!id) {
    activeVaultEditId = null
    $<HTMLElement>('vault-detail-title').textContent = 'Add Password'
    $<HTMLInputElement>('vd-origin').value = ''
    $<HTMLInputElement>('vd-username').value = ''
    vdPassEl.value = ''
    $<HTMLInputElement>('vd-note').value = ''
    $<HTMLButtonElement>('vd-delete').classList.add('hidden')
  } else {
    const detail = await window.enteng.getVaultDetail(id)
    if (!detail) return
    activeVaultEditId = detail.id
    $<HTMLElement>('vault-detail-title').textContent = detail.origin.replace(/^https?:\/\//, '')
    $<HTMLInputElement>('vd-origin').value = detail.origin
    $<HTMLInputElement>('vd-username').value = detail.username
    vdPassEl.value = detail.password
    $<HTMLInputElement>('vd-note').value = detail.note || ''
    $<HTMLButtonElement>('vd-delete').classList.remove('hidden')
  }

  $<HTMLElement>('vault-list-view').classList.add('hidden')
  $<HTMLElement>('vault-detail-view').classList.remove('hidden')
}

function VaultListView () {
  const isLocked = () => appState()?.syncStatus?.vaultMode === 'e2ee-locked'
  return (
    <Show
      when={!isLocked()}
      fallback={
        <div class="srow">
          <span class="sdesc">Vault is locked (vault.enc). Unlock with your Master Password in Settings → Sync.</span>
        </div>
      }
    >
      <Show
        when={vaultItems().length > 0}
        fallback={
          <div class="srow">
            <span class="sdesc">No saved passwords yet. Click Add or Import CSV.</span>
          </div>
        }
      >
        <For each={vaultItems()}>
          {(item) => {
            const iconUrl = () => faviconForURL(item.origin)
            return (
              <button class="vault-row" onClick={() => void openVaultDetail(item.id)}>
                <Show when={iconUrl()} fallback={<Icon name="key" size={15} />}>
                  {(src) => <img class="tab-favicon" src={src()} alt="" />}
                </Show>
                <div style={{ flex: '1', 'min-width': '0' }}>
                  <div class="tab-title">{item.origin.replace(/^https?:\/\//, '')}</div>
                  <div class="sdesc">{item.username || '(no username)'}</div>
                </div>
                <Icon name="chevron-right" size={14} />
              </button>
            )
          }}
        </For>
      </Show>
    </Show>
  )
}

function ImportSourcesList () {
  return (
    <Show
      when={importSources().length > 0}
      fallback={
        <div class="srow">
          <span class="sdesc">No Arc, Dia, or Chrome profiles detected.</span>
        </div>
      }
    >
      <For each={importSources()}>
        {(src) => {
          const flags = () =>
            [
              src.hasSidebar ? 'Spaces' : '',
              src.hasBookmarks ? 'Bookmarks' : '',
              src.hasHistory ? 'History' : '',
              src.hasPreferences ? 'Prefs' : ''
            ]
              .filter(Boolean)
              .join(' · ')
          const [done, setDone] = createSignal(false)
          return (
            <div class="srow">
              <div>
                <div class="slabel">{src.name}</div>
                <div class="sdesc">{flags()}</div>
              </div>
              <button
                class="pill-btn"
                disabled={importBusyId() === src.id}
                onClick={async () => {
                  setImportBusyId(src.id)
                  const res = await window.enteng.runImport(src.id)
                  setImportBusyId(null)
                  setDone(true)
                  $<HTMLElement>('import-status').textContent =
                    `Imported ${res.spacesImported} spaces, ${res.foldersImported} folders, ${res.bookmarksImported} bookmarks, ${res.historyImported} history items.`
                }}
              >
                {importBusyId() === src.id ? 'Importing...' : done() ? 'Done' : 'Import All'}
              </button>
            </div>
          )
        }}
      </For>
    </Show>
  )
}

function SpacesManageList () {
  return (
    <For each={appState()?.spaces ?? []}>
      {(sp) => {
        const isActive = () => sp.id === appState()?.activeSpaceId
        return (
          <div class="srow">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
              <span class="dot" style={{ background: sp.accent }} />
              <div>
                <div class="slabel">{sp.name}</div>
                <div class="sdesc">{sp.partition}</div>
              </div>
            </div>
            <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
              <Show when={!appState()?.isPrivate}>
                <div class="space-swatches">
                  <For each={SPACE_ACCENTS}>
                    {(opt) => (
                      <button
                        type="button"
                        class={`space-swatch${sp.accent.toLowerCase() === opt.hex.toLowerCase() ? ' active' : ''}`}
                        style={{ background: opt.hex }}
                        title={`${opt.label} Tint`}
                        onClick={() => window.enteng.setSpaceAccent(sp.id, opt.hex)}
                      />
                    )}
                  </For>
                </div>
              </Show>
              <button
                class={`pill-btn${isActive() ? ' primary-green' : ''}`}
                disabled={isActive()}
                onClick={() => window.enteng.switchSpace(sp.id)}
              >
                {isActive() ? 'Active' : 'Switch'}
              </button>
              <Show when={!appState()?.isPrivate && (appState()?.spaces.length ?? 0) > 1}>
                <button
                  class="pill-btn danger"
                  onClick={() => {
                    window.enteng.deleteSpace(sp.id)
                    showToast(`Removed ${sp.name} Space`)
                  }}
                >
                  Remove
                </button>
              </Show>
            </div>
          </div>
        )
      }}
    </For>
  )
}

function RoutingRulesList () {
  const rules = () => appState()?.routingRules || []
  return (
    <Show
      when={rules().length > 0}
      fallback={
        <div class="srow">
          <span class="sdesc">No URL routing rules configured.</span>
        </div>
      }
    >
      <For each={rules()}>
        {(rule) => {
          const targetName = () => appState()?.spaces.find((sp) => sp.id === rule.spaceId)?.name || rule.spaceId
          return (
            <div class="srow">
              <div>
                <div class="slabel">
                  <code>{rule.pattern}</code>
                </div>
                <div class="sdesc">Routes to {targetName()} Space</div>
              </div>
              <button class="pill-btn" onClick={() => window.enteng.removeRoutingRule(rule.id)}>
                Remove
              </button>
            </div>
          )
        }}
      </For>
    </Show>
  )
}

function PermissionsList () {
  const entries = () => {
    const perms = appState()?.permissions || {}
    const out: Array<{ origin: string; permKey: string; decision: 'allow' | 'block' }> = []
    for (const origin of Object.keys(perms).sort()) {
      for (const [permKey, decision] of Object.entries(perms[origin])) {
        out.push({ origin, permKey, decision })
      }
    }
    return out
  }

  return (
    <Show
      when={entries().length > 0}
      fallback={
        <div class="srow">
          <span class="sdesc">No custom site permissions saved yet. Sensitive requests prompt before allowing.</span>
        </div>
      }
    >
      <For each={entries()}>
        {(row) => (
          <div class="srow">
            <div>
              <div class="slabel">{row.origin.replace(/^https?:\/\//, '')}</div>
              <div class="sdesc">
                {row.permKey} · {row.decision}
              </div>
            </div>
            <button class="pill-btn" onClick={() => window.enteng.revokePermission(row.origin, row.permKey)}>
              Revoke
            </button>
          </div>
        )}
      </For>
    </Show>
  )
}

export function mountSettingsSolid (onBeforeOpen: () => void): void {
  const settingsOverlayEl = $<HTMLElement>('settings-overlay')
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
  const newWinSpaceEl = $<HTMLSelectElement>('set-new-win-space')
  const setPermissionsListEl = $<HTMLElement>('set-permissions-list')
  const importSourcesEl = $<HTMLElement>('import-sources')
  const importStatusEl = $<HTMLElement>('import-status')
  const vaultStatsEl = $<HTMLElement>('vault-stats')
  const vaultStatusEl = $<HTMLElement>('vault-status')
  const vaultSearchEl = $<HTMLInputElement>('vault-search')
  const vaultListEl = $<HTMLElement>('vault-list')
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

  vaultListEl.innerHTML = ''
  solidRender(() => <VaultListView />, vaultListEl)

  importSourcesEl.innerHTML = ''
  solidRender(() => <ImportSourcesList />, importSourcesEl)

  spacesManageListEl.innerHTML = ''
  solidRender(() => <SpacesManageList />, spacesManageListEl)

  routingRulesListEl.innerHTML = ''
  solidRender(() => <RoutingRulesList />, routingRulesListEl)

  setPermissionsListEl.innerHTML = ''
  solidRender(() => <PermissionsList />, setPermissionsListEl)

  newRuleSpaceEl.innerHTML = ''
  solidRender(
    () => (
      <For each={appState()?.spaces ?? []}>
        {(sp) => <option value={sp.id}>{sp.name}</option>}
      </For>
    ),
    newRuleSpaceEl
  )

  newWinSpaceEl.innerHTML = ''
  solidRender(
    () => (
      <>
        <option value="">Last Active Space</option>
        <For each={appState()?.spaces ?? []}>
          {(sp) => <option value={sp.id}>{sp.name}</option>}
        </For>
      </>
    ),
    newWinSpaceEl
  )

  createRoot(() => {
    createEffect(() => {
      settingsOverlayEl.classList.toggle('hidden', !settingsOpen())
    })

    createEffect(() => {
      const s = appState()
      if (!s) return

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

      if (!settingsOpen()) return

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
      newWinSpaceEl.value = s.settings.newWindowSpaceId || ''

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
      const activeCap = s.settings.maxActiveTabs ?? 3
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

      if (activeTab() === 'vault' && $<HTMLElement>('vault-detail-view').classList.contains('hidden')) {
        void showVaultList()
      }
    })
  })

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
  $('set-nav-back').onclick = () => {
    if (settingsNavIndex > 0) switchSettingsTab(settingsNavHistory[--settingsNavIndex], false)
  }
  $('set-nav-fwd').onclick = () => {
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
  setExtendTintBtn.onclick = () => window.enteng.updateSettings({ extendTint: !(appState()?.settings.extendTint !== false) })
  setAutopipBtn.onclick = () => window.enteng.updateSettings({ autoPipEnabled: !(appState()?.settings.autoPipEnabled !== false) })
  setLittleEntengBtn.onclick = () =>
    window.enteng.updateSettings({ openExternalInLittleEnteng: !(appState()?.settings.openExternalInLittleEnteng !== false) })
  newWinSpaceEl.onchange = () => {
    window.enteng.updateSettings({ newWindowSpaceId: newWinSpaceEl.value || undefined })
    showToast('Default new window Space updated')
  }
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

  savePassYesBtn.onclick = () => {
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
    const mode = appState()?.syncStatus?.vaultMode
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
