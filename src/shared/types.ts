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
}

export interface BookmarkFolder {
  id: string
  name: string
  spaceId: string
  expanded: boolean
  items: ShortcutItem[]
}

export interface TabState {
  id: string
  spaceId: string
  title: string
  url: string
  favicon?: string
  pinned?: boolean
  sleeping: boolean
  loading: boolean
  audible: boolean
  muted: boolean
  canGoBack: boolean
  canGoForward: boolean
  scrollY: number
  lastActive: number
  protectedReason?: string
}

export interface BrowserSettings {
  sidebarVisible: boolean
  sidebarWidth: number
  autoSleepMinutes: number
  adblockEnabled: boolean
}

export interface DownloadStatus {
  id: string
  filename: string
  receivedBytes: number
  totalBytes: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
}

export interface MemoryStats {
  activeTabs: number
  sleepingTabs: number
  totalMemoryMB: number
}

export interface AppStateSnapshot {
  spaces: Space[]
  activeSpaceId: string
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  tabs: TabState[]
  activeTabId: string | null
  settings: BrowserSettings
  memory: MemoryStats
  downloads: DownloadStatus[]
}
