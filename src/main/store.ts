import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { BookmarkFolder, BrowserSettings, ShortcutItem, Space, TabState } from '../shared/types'

export interface PersistedData {
  spaces: Space[]
  activeSpaceId: string
  favorites: ShortcutItem[]
  folders: BookmarkFolder[]
  tabs: TabState[]
  activeTabId: string | null
  settings: BrowserSettings
  zoomLevels?: Record<string, number>
}

const DEFAULT_DATA: PersistedData = {
  spaces: [
    { id: 'work', name: 'Work', accent: '#34D399', partition: 'persist:space-work' },
    { id: 'personal', name: 'Personal', accent: '#60A5FA', partition: 'persist:space-personal' },
    { id: 'research', name: 'Research', accent: '#F472B6', partition: 'persist:space-research' }
  ],
  activeSpaceId: 'work',
  favorites: [
    { id: 'fav-gh', title: 'GitHub', url: 'https://github.com', badge: 'GH' },
    { id: 'fav-meet', title: 'Meet', url: 'https://meet.google.com', badge: 'MT' },
    { id: 'fav-teams', title: 'Teams', url: 'https://teams.microsoft.com', badge: 'TM' },
    { id: 'fav-mail', title: 'Gmail', url: 'https://mail.google.com', badge: 'M' },
    { id: 'fav-gpt', title: 'ChatGPT', url: 'https://chatgpt.com', badge: 'AI' },
    { id: 'fav-gem', title: 'Gemini', url: 'https://gemini.google.com', badge: 'GM' }
  ],
  folders: [
    {
      id: 'fld-dev',
      name: 'Dev & Git',
      spaceId: 'work',
      expanded: true,
      items: [
        { id: 'bm-gh', title: 'GitHub', url: 'https://github.com', badge: 'GH' },
        { id: 'bm-gl', title: 'GitLab', url: 'https://gitlab.com', badge: 'GL' }
      ]
    },
    {
      id: 'fld-work',
      name: 'Workspace',
      spaceId: 'work',
      expanded: false,
      items: [
        { id: 'bm-drive', title: 'Google Drive', url: 'https://drive.google.com', badge: 'DR' },
        { id: 'bm-docs', title: 'Google Docs', url: 'https://docs.google.com', badge: 'DC' }
      ]
    }
  ],
  tabs: [],
  activeTabId: null,
  settings: {
    sidebarVisible: true,
    sidebarWidth: 248,
    autoSleepMinutes: 3,
    archiveHours: 24,
    adblockEnabled: true,
    searchEngineUrl: 'https://www.google.com/search?q='
  }
}

export class StateStore {
  private filePath: string
  private saveTimer: NodeJS.Timeout | null = null

  constructor () {
    this.filePath = path.join(app.getPath('userData'), 'enteng-state.json')
  }

  load (): PersistedData {
    try {
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(DEFAULT_DATA)
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<PersistedData>

      const spaces = Array.isArray(parsed.spaces) && parsed.spaces.length > 0
        ? parsed.spaces
        : structuredClone(DEFAULT_DATA.spaces)

      const tabs: TabState[] = Array.isArray(parsed.tabs)
        ? parsed.tabs.map((t) => ({
            ...t,
            // Restore all tabs in sleeping state; active tab will be woken explicitly
            sleeping: true,
            loading: false,
            audible: false,
            canGoBack: false,
            canGoForward: false,
            protectedReason: undefined
          }))
        : []

      return {
        spaces,
        activeSpaceId: parsed.activeSpaceId || spaces[0].id,
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : structuredClone(DEFAULT_DATA.favorites),
        folders: Array.isArray(parsed.folders) ? parsed.folders : structuredClone(DEFAULT_DATA.folders),
        tabs,
        activeTabId: parsed.activeTabId || null,
        settings: {
          ...DEFAULT_DATA.settings,
          ...(parsed.settings || {})
        },
        zoomLevels: parsed.zoomLevels && typeof parsed.zoomLevels === 'object' ? parsed.zoomLevels : {}
      }
    } catch (err) {
      console.warn('[store] failed to load state, using defaults:', err)
      return structuredClone(DEFAULT_DATA)
    }
  }

  scheduleSave (data: PersistedData): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
    }
    this.saveTimer = setTimeout(() => {
      this.saveNow(data)
    }, 350)
  }

  saveNow (data: PersistedData): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    try {
      const dir = path.dirname(this.filePath)
      fs.mkdirSync(dir, { recursive: true })
      const tmpPath = `${this.filePath}.tmp`
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
      fs.renameSync(tmpPath, this.filePath)
    } catch (err) {
      console.warn('[store] failed to save state:', err)
    }
  }
}
