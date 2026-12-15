export interface Space {
  id: string
  name: string
  accent: string
  partition: string
  updatedAt?: number
}

export interface ShortcutItem {
  id: string
  title: string
  url: string
  badge: string
  favicon?: string
  updatedAt?: number
}

export interface BookmarkFolder {
  id: string
  name: string
  spaceId: string
  expanded: boolean
  icon?: string
  color?: string
  items: ShortcutItem[]
  updatedAt?: number
}

export interface TabState {
  id: string
  spaceId: string
  sourceId?: string
  title: string
  url: string
  favicon?: string
  pinned?: boolean
  pinnedUrl?: string
  sleeping: boolean
  loading: boolean
  audible: boolean
  muted: boolean
  capturingMedia?: boolean
  canGoBack: boolean
  canGoForward: boolean
  scrollY: number
  lastActive: number
  protectedReason?: string
  /** CR-2026.12-PLATFORM-01 WS-02: renderer process exited unexpectedly */
  crashed?: boolean
  /** CR-2026.12-PLATFORM-01 WS-02: renderer is alive but not responding */
  unresponsive?: boolean
  zoomPercent?: number
}

export interface HistoryEntry {
  url: string
  title: string
  visitCount: number
  lastVisited: number
}

export interface BrowserSettings {
  sidebarVisible: boolean
  sidebarWidth: number
  tabLayout?: 'sidebar' | 'topbar'
  extendTint?: boolean
  autoSleepMinutes: number
  maxActiveTabs?: number
  archiveHours: number
  adblockEnabled: boolean
  autoPipEnabled?: boolean
  searchEngineUrl: string
  syncFolderPath?: string
  openExternalInLittleEnteng?: boolean
  bloatThresholdMB?: number
  /** CR-2026.12-PLATFORM-01 WS-01: 'system' follows macOS appearance */
  themeMode?: 'system' | 'light' | 'dark'
  newWindowSpaceId?: string
}

export interface UrlRoutingRule {
  id: string
  pattern: string
  spaceId: string
  updatedAt?: number
}

export interface SiteBoostRule {
  darkFilter?: boolean
  css?: string
}

export interface WorkspacePresetTab {
  title: string
  url: string
  sourceId?: string
  pinned?: boolean
}

export interface WorkspacePreset {
  id: string
  spaceId: string
  name: string
  tabs: WorkspacePresetTab[]
  splitPair?: [number, number]
  updatedAt?: number
}

export interface BloatWarning {
  tabId: string
  title: string
  memoryMB: number
  cpuPercent: number
  reason: 'memory' | 'cpu'
}

export interface DownloadStatus {
  id: string
  filename: string
  url?: string
  savePath?: string
  receivedBytes: number
  totalBytes: number
  startedAt: number
  paused?: boolean
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
}

export type PermissionDecision = 'allow' | 'block'

export interface PendingPermissionPrompt {
  id: string
  origin: string
  host: string
  permission: string
  label: string
}

export interface ClearBrowsingDataOptions {
  scope: 'current' | 'all'
  range: '1h' | '24h' | 'all'
  history: boolean
  cache: boolean
  cookies: boolean
}

export interface ReaderBlock {
  tag: 'h2' | 'h3' | 'p' | 'blockquote' | 'pre' | 'li'
  text: string
}

export interface ReaderArticle {
  title: string
  byline: string
  siteName: string
  url: string
  readingMinutes: number
  blocks: ReaderBlock[]
}

export interface MemoryStats {
  activeTabs: number
  sleepingTabs: number
  totalMemoryMB: number
}

export interface ImportSourceInfo {
  id: string
  name: string
  basePath: string
  hasSidebar: boolean
  hasBookmarks: boolean
  hasHistory: boolean
  hasPreferences: boolean
}

export interface ImportResult {
  spacesImported: number
  foldersImported: number
  bookmarksImported: number
  historyImported: number
  searchEngineUpdated: boolean
}

export interface CredentialPromptItem {
  id: string
  username: string
  password: string
  origin?: string
}

/**
 * Result of a vault lookup for the focused page.
 * `state` tells the preload whether autofill is usable, so it can surface an
 * "unlock" hint instead of silently showing nothing.
 */
export type AutofillState = 'ready' | 'empty' | 'locked'

export interface AutofillLookupResult {
  state: AutofillState
  credentials: CredentialPromptItem[]
}

export interface VaultListItem {
  id: string
  origin: string
  username: string
  note?: string
}

export interface VaultDetail extends VaultListItem {
  password: string
}

export interface SyncStatus {
  syncFolderPath: string
  deviceId: string
  lastSyncAt: number | null
  lastError: string | null
  vaultMode: 'local' | 'e2ee-locked' | 'e2ee-unlocked'
}

export interface PendingCredentialPrompt {
  origin: string
  host: string
  username: string
  password: string
  isUpdate?: boolean
}

export interface NoteClipItem {
  id: string
  kind?: 'note' | 'account'
  title: string
  content: string
  username?: string
  password?: string
  tag?: string
  updatedAt: number
}

export interface WebAuthnPromptState {
  reqId: string
  tabId: string
  kind: 'get' | 'create'
  rpId: string
  origin: string
}

export interface AppStateSnapshot {
  windowId?: string
  isPrivate?: boolean
  isDefaultBrowser?: boolean
  /** CR-2026.12-PLATFORM-01 WS-01: concrete theme after resolving themeMode */
  resolvedTheme?: 'light' | 'dark'
  spaces: Space[]
  activeSpaceId: string
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  tabs: TabState[]
  mruTabIds?: string[]
  activeTabId: string | null
  splitTabId: string | null
  peekUrl: string | null
  miniPlayerTab: TabState | null
  settings: BrowserSettings
  routingRules?: UrlRoutingRule[]
  siteBoosts?: Record<string, SiteBoostRule>
  presets?: WorkspacePreset[]
  memory: MemoryStats
  downloads: DownloadStatus[]
  permissions: Record<string, Record<string, PermissionDecision>>
  pendingPermission: PendingPermissionPrompt | null
  webauthnPrompt?: WebAuthnPromptState | null
  syncStatus?: SyncStatus
  historyCount: number
  vaultCount: number
  pendingSaveCredential: PendingCredentialPrompt | null
  notesClipboard?: NoteClipItem[]
}
