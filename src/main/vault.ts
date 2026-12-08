import { app, safeStorage } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import { CredentialPromptItem, VaultDetail, VaultListItem } from '../shared/types'

interface StoredCredential {
  id: string
  origin: string
  username: string
  encryptedPassword: string
  note?: string
}

export class PasswordVault {
  private filePath: string
  private items: StoredCredential[] = []

  constructor () {
    this.filePath = path.join(app.getPath('userData'), 'enteng-vault.json')
    this.load()
  }

  private load (): void {
    try {
      if (!fs.existsSync(this.filePath)) return
      const raw = fs.readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as StoredCredential[]
      if (Array.isArray(parsed)) {
        this.items = parsed
      }
    } catch (err) {
      console.warn('[vault] failed to load:', err)
    }
  }

  private save (): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.items, null, 2), 'utf-8')
      fs.renameSync(tmp, this.filePath)
    } catch (err) {
      console.warn('[vault] failed to save:', err)
    }
  }

  private encrypt (plain: string): string {
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(plain).toString('base64')
      : Buffer.from(plain, 'utf-8').toString('base64')
  }

  private decrypt (encoded: string): string {
    const buf = Buffer.from(encoded, 'base64')
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf-8')
  }

  count (): number {
    return this.items.length
  }

  listAll (query = ''): VaultListItem[] {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? this.items.filter((i) => i.origin.toLowerCase().includes(q) || i.username.toLowerCase().includes(q))
      : this.items
    return [...filtered]
      .sort((a, b) => a.origin.localeCompare(b.origin))
      .map((i) => ({
        id: i.id,
        origin: i.origin,
        username: i.username,
        note: i.note
      }))
  }

  getDetail (id: string): VaultDetail | null {
    const found = this.items.find((i) => i.id === id)
    if (!found) return null
    try {
      return {
        id: found.id,
        origin: found.origin,
        username: found.username,
        password: this.decrypt(found.encryptedPassword),
        note: found.note
      }
    } catch {
      return null
    }
  }

  upsertCredential (id: string | null, rawUrl: string, username: string, password: string, note?: string): VaultListItem | null {
    const origin = normalizeOrigin(rawUrl)
    if (!origin || !password) return null
    const encryptedPassword = this.encrypt(password)

    if (id) {
      const existing = this.items.find((i) => i.id === id)
      if (existing) {
        existing.origin = origin
        existing.username = username.trim()
        existing.encryptedPassword = encryptedPassword
        existing.note = note?.trim() || undefined
        this.save()
        return { id: existing.id, origin: existing.origin, username: existing.username, note: existing.note }
      }
    }

    const newItem: StoredCredential = {
      id: `cred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      origin,
      username: username.trim(),
      encryptedPassword,
      note: note?.trim() || undefined
    }
    this.items.push(newItem)
    this.save()
    return { id: newItem.id, origin: newItem.origin, username: newItem.username, note: newItem.note }
  }

  deleteCredential (id: string): boolean {
    const idx = this.items.findIndex((i) => i.id === id)
    if (idx === -1) return false
    this.items.splice(idx, 1)
    this.save()
    return true
  }

  hasExactCredential (rawUrl: string, username: string, password: string): boolean {
    const existing = this.getCredentialsForURL(rawUrl)
    return existing.some((c) => c.username === username && c.password === password)
  }

  saveCredential (rawUrl: string, username: string, password: string): boolean {
    const origin = normalizeOrigin(rawUrl)
    if (!origin || !password) return false
    const encryptedPassword = this.encrypt(password)

    const existing = this.items.find((x) => x.origin === origin && x.username === username)
    if (existing) {
      existing.encryptedPassword = encryptedPassword
    } else {
      this.items.push({
        id: `cred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        origin,
        username,
        encryptedPassword
      })
    }
    this.save()
    return true
  }

  importCSV (csvContent: string): number {
    const rows = parseCSV(csvContent)
    if (rows.length < 2) return 0

    const header = rows[0].map((h) => h.trim().toLowerCase())
    const urlIdx = header.indexOf('url')
    const userIdx = header.indexOf('username')
    const passIdx = header.indexOf('password')
    if (urlIdx === -1 || userIdx === -1 || passIdx === -1) {
      return 0
    }

    let imported = 0

    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i]
      const rawUrl = (cols[urlIdx] || '').trim()
      const username = (cols[userIdx] || '').trim()
      const password = cols[passIdx] || ''
      if (!rawUrl || !password) continue

      const origin = normalizeOrigin(rawUrl)
      if (!origin) continue

      const encryptedPassword = this.encrypt(password)
      const existing = this.items.find((x) => x.origin === origin && x.username === username)
      if (existing) {
        existing.encryptedPassword = encryptedPassword
      } else {
        this.items.push({
          id: `cred-${Date.now()}-${imported}`,
          origin,
          username,
          encryptedPassword
        })
      }
      imported++
    }

    if (imported > 0) {
      this.save()
    }
    return imported
  }

  getCredentialsForURL (pageUrl: string): CredentialPromptItem[] {
    const origin = normalizeOrigin(pageUrl)
    if (!origin) return []

    const out: CredentialPromptItem[] = []
    for (const item of this.items) {
      if (item.origin !== origin) continue
      try {
        out.push({ id: item.id, username: item.username, password: this.decrypt(item.encryptedPassword) })
      } catch {
        // skip
      }
    }
    return out
  }
}

function normalizeOrigin (rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`)
    return u.origin.toLowerCase()
  } catch {
    return null
  }
}

function parseCSV (text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.some((c) => c.length > 0)) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}
