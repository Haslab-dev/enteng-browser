export interface Space {
  id: string
  name: string
  accent: string
  partition: string
}

export interface ShortcutItem {
  id: string
  title: string
  url: string
  badge: string
  favicon?: string
}

export interface BookmarkFolder {
  id: string
  name: string
  spaceId: string
  expanded: boolean
  icon?: string
  color?: string
  items: ShortcutItem[]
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
  autoSleepMinutes: number
  archiveHours: number
  adblockEnabled: boolean
  searchEngineUrl: string
}

export interface DownloadStatus {
  id: string
  filename: string
  savePath?: string
  receivedBytes: number
  totalBytes: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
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

export interface PendingCredentialPrompt {
  origin: string
  host: string
  username: string
  password: string
}

export interface AppStateSnapshot {
  spaces: Space[]
  activeSpaceId: string
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  tabs: TabState[]
  activeTabId: string | null
  splitTabId: string | null
  peekUrl: string | null
  miniPlayerTab: TabState | null
  settings: BrowserSettings
  memory: MemoryStats
  downloads: DownloadStatus[]
  historyCount: number
  vaultCount: number
  pendingSaveCredential: PendingCredentialPrompt | null
}
