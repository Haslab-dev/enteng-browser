import { app, safeStorage } from 'electron'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { URL } from 'url'
import { registrableDomain } from '../shared/domain'
import { CredentialPromptItem, VaultDetail, VaultListItem } from '../shared/types'

interface LegacyStoredCredential {
  id: string
  origin: string
  username: string
  encryptedPassword: string
  note?: string
  updatedAt?: number
}

interface E2eeVaultRecord {
  id: string
  origin: string
  updatedAt: number
  deletedAt?: number
  cipher: string
}

export interface VaultEncEnvelope {
  version: 1
  kdf: 'scrypt'
  salt: string
  verifier: string
  items: E2eeVaultRecord[]
}

interface DecryptedVaultEntry {
  id: string
  origin: string
  username: string
  password: string
  note?: string
  updatedAt: number
  deletedAt?: number
}

const VERIFIER_PLAIN = 'enteng-e2ee-ok'

function deriveKey (masterPassword: string, saltBase64: string): Buffer {
  const salt = Buffer.from(saltBase64, 'base64')
  return crypto.scryptSync(masterPassword, salt, 32, { N: 16384, r: 8, p: 1 })
}

function aesGcmEncrypt (key: Buffer, plain: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('base64')}`
}

function aesGcmDecrypt (key: Buffer, payload: string): string {
  const [ivHex, tagHex, dataB64] = payload.split(':')
  if (!ivHex || !tagHex || !dataB64) throw new Error('Malformed ciphertext')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()])
  return dec.toString('utf8')
}

export class PasswordVault {
  private legacyPath: string
  private encPath: string
  private keyPath: string
  private legacyItems: LegacyStoredCredential[] = []
  private envelope: VaultEncEnvelope | null = null
  private e2eeKey: Buffer | null = null
  private unlockedEntries = new Map<string, DecryptedVaultEntry>()

  constructor () {
    const userData = app.getPath('userData')
    this.legacyPath = path.join(userData, 'enteng-vault.json')
    this.encPath = path.join(userData, 'vault.enc')
    this.keyPath = path.join(userData, 'enteng-vault.key')
    this.load()
  }

  getMode (): 'local' | 'e2ee-locked' | 'e2ee-unlocked' {
    if (!this.envelope) return 'local'
    return this.e2eeKey ? 'e2ee-unlocked' : 'e2ee-locked'
  }

  private load (): void {
    if (fs.existsSync(this.encPath)) {
      try {
        const raw = fs.readFileSync(this.encPath, 'utf-8')
        const parsed = JSON.parse(raw) as VaultEncEnvelope
        if (parsed && parsed.version === 1 && parsed.salt && parsed.verifier && Array.isArray(parsed.items)) {
          this.envelope = parsed
          void this.tryAutoUnlockFromSafeStorage()
          return
        }
      } catch (err) {
        console.warn('[vault] failed to load vault.enc:', err)
      }
    }
    try {
      if (!fs.existsSync(this.legacyPath)) return
      const parsed = JSON.parse(fs.readFileSync(this.legacyPath, 'utf-8')) as LegacyStoredCredential[]
      if (Array.isArray(parsed)) this.legacyItems = parsed
    } catch (err) {
      console.warn('[vault] failed to load legacy vault:', err)
    }
  }

  private async tryAutoUnlockFromSafeStorage (): Promise<void> {
    if (!this.envelope || !fs.existsSync(this.keyPath)) return
    try {
      const encoded = fs.readFileSync(this.keyPath, 'utf-8').trim()
      const buf = Buffer.from(encoded, 'base64')
      let hex: string
      let shouldReEncrypt = false
      if (await safeStorage.isAsyncEncryptionAvailable()) {
        const res = await safeStorage.decryptStringAsync(buf)
        hex = res.result
        shouldReEncrypt = res.shouldReEncrypt
      } else {
        hex = buf.toString('utf-8')
      }
      const key = Buffer.from(hex, 'hex')
      if (key.length !== 32) return
      if (aesGcmDecrypt(key, this.envelope.verifier) === VERIFIER_PLAIN) {
        this.e2eeKey = key
        this.rebuildUnlockedCache()
        if (shouldReEncrypt) void this.cacheKeyInSafeStorage(key)
      }
    } catch {
      this.e2eeKey = null
    }
  }

  private async cacheKeyInSafeStorage (key: Buffer): Promise<void> {
    try {
      const hex = key.toString('hex')
      const avail = await safeStorage.isAsyncEncryptionAvailable()
      const wrapped = avail
        ? (await safeStorage.encryptStringAsync(hex)).toString('base64')
        : Buffer.from(hex, 'utf-8').toString('base64')
      const tmp = `${this.keyPath}.tmp`
      fs.writeFileSync(tmp, wrapped, 'utf-8')
      fs.renameSync(tmp, this.keyPath)
    } catch (err) {
      console.warn('[vault] failed to cache derived key:', err)
    }
  }

  private rebuildUnlockedCache (): void {
    this.unlockedEntries.clear()
    if (!this.envelope || !this.e2eeKey) return
    for (const rec of this.envelope.items) {
      if (rec.deletedAt) continue
      try {
        const plain = JSON.parse(aesGcmDecrypt(this.e2eeKey, rec.cipher)) as {
          username: string
          password: string
          note?: string
        }
        this.unlockedEntries.set(rec.id, {
          id: rec.id,
          origin: rec.origin,
          username: plain.username || '',
          password: plain.password || '',
          note: plain.note,
          updatedAt: rec.updatedAt
        })
      } catch {
        // skip corrupted or foreign record
      }
    }
  }

  private saveLegacy (): void {
    try {
      fs.mkdirSync(path.dirname(this.legacyPath), { recursive: true })
      const tmp = `${this.legacyPath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.legacyItems, null, 2), 'utf-8')
      fs.renameSync(tmp, this.legacyPath)
    } catch (err) {
      console.warn('[vault] failed to save legacy vault:', err)
    }
  }

  private saveEnvelope (): void {
    if (!this.envelope) return
    try {
      fs.mkdirSync(path.dirname(this.encPath), { recursive: true })
      const tmp = `${this.encPath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.envelope, null, 2), 'utf-8')
      fs.renameSync(tmp, this.encPath)
    } catch (err) {
      console.warn('[vault] failed to save vault.enc:', err)
    }
  }

  private async encryptLegacy (plain: string): Promise<string> {
    const avail = await safeStorage.isAsyncEncryptionAvailable()
    return avail
      ? (await safeStorage.encryptStringAsync(plain)).toString('base64')
      : Buffer.from(plain, 'utf-8').toString('base64')
  }

  private async decryptLegacy (encoded: string): Promise<string> {
    const buf = Buffer.from(encoded, 'base64')
    if (await safeStorage.isAsyncEncryptionAvailable()) {
      const { result } = await safeStorage.decryptStringAsync(buf)
      return result
    }
    return buf.toString('utf-8')
  }

  async setupMasterPassword (masterPassword: string): Promise<{ ok: boolean; error?: string }> {
    const pw = masterPassword.trim()
    if (pw.length < 6) return { ok: false, error: 'Master Password must be at least 6 characters.' }
    if (this.envelope) {
      return { ok: await this.unlockMasterPassword(pw), error: 'Vault is already E2EE encrypted; unlocked instead.' }
    }

    const salt = crypto.randomBytes(16).toString('base64')
    const key = deriveKey(pw, salt)
    const now = Date.now()
    const records: E2eeVaultRecord[] = []

    for (const item of this.legacyItems) {
      try {
        const plainPassword = await this.decryptLegacy(item.encryptedPassword)
        records.push({
          id: item.id,
          origin: item.origin,
          updatedAt: item.updatedAt || now,
          cipher: aesGcmEncrypt(
            key,
            JSON.stringify({ username: item.username, password: plainPassword, note: item.note })
          )
        })
      } catch {
        // skip unreadable legacy entry
      }
    }

    this.envelope = {
      version: 1,
      kdf: 'scrypt',
      salt,
      verifier: aesGcmEncrypt(key, VERIFIER_PLAIN),
      items: records
    }
    this.e2eeKey = key
    await this.cacheKeyInSafeStorage(key)
    this.saveEnvelope()
    this.rebuildUnlockedCache()
    if (fs.existsSync(this.legacyPath)) {
      try {
        fs.unlinkSync(this.legacyPath)
        this.legacyItems = []
      } catch {
        // ignore
      }
    }
    return { ok: true }
  }

  async unlockMasterPassword (masterPassword: string): Promise<boolean> {
    if (!this.envelope) return false
    try {
      const key = deriveKey(masterPassword.trim(), this.envelope.salt)
      if (aesGcmDecrypt(key, this.envelope.verifier) !== VERIFIER_PLAIN) return false
      this.e2eeKey = key
      await this.cacheKeyInSafeStorage(key)
      this.rebuildUnlockedCache()
      return true
    } catch {
      return false
    }
  }

  getEnvelope (): VaultEncEnvelope | null {
    return this.envelope
  }

  mergeEnvelope (remote: VaultEncEnvelope): boolean {
    if (!remote || remote.version !== 1 || !remote.salt || !remote.verifier || !Array.isArray(remote.items)) {
      return false
    }
    if (!this.envelope) {
      this.envelope = remote
      void this.tryAutoUnlockFromSafeStorage()
      this.saveEnvelope()
      return true
    }
    if (this.envelope.salt !== remote.salt) {
      return false
    }

    const map = new Map<string, E2eeVaultRecord>()
    for (const rec of this.envelope.items) map.set(rec.id, rec)
    let changed = false
    for (const rec of remote.items) {
      const local = map.get(rec.id)
      if (!local || rec.updatedAt > local.updatedAt) {
        map.set(rec.id, rec)
        changed = true
      }
    }
    if (changed) {
      this.envelope.items = Array.from(map.values())
      this.saveEnvelope()
      if (this.e2eeKey) this.rebuildUnlockedCache()
    }
    return changed
  }

  count (): number {
    if (this.envelope) return this.e2eeKey ? this.unlockedEntries.size : 0
    return this.legacyItems.length
  }

  listAll (query = ''): VaultListItem[] {
    const q = query.trim().toLowerCase()
    if (this.envelope) {
      if (!this.e2eeKey) return []
      const arr = Array.from(this.unlockedEntries.values())
      const filtered = q ? arr.filter((i) => i.origin.toLowerCase().includes(q) || i.username.toLowerCase().includes(q)) : arr
      return filtered
        .sort((a, b) => a.origin.localeCompare(b.origin))
        .map((i) => ({ id: i.id, origin: i.origin, username: i.username, note: i.note }))
    }
    const filtered = q
      ? this.legacyItems.filter((i) => i.origin.toLowerCase().includes(q) || i.username.toLowerCase().includes(q))
      : this.legacyItems
    return [...filtered]
      .sort((a, b) => a.origin.localeCompare(b.origin))
      .map((i) => ({ id: i.id, origin: i.origin, username: i.username, note: i.note }))
  }

  async getDetail (id: string): Promise<VaultDetail | null> {
    if (this.envelope) {
      const entry = this.unlockedEntries.get(id)
      return entry
        ? { id: entry.id, origin: entry.origin, username: entry.username, password: entry.password, note: entry.note }
        : null
    }
    const found = this.legacyItems.find((i) => i.id === id)
    if (!found) return null
    try {
      return {
        id: found.id,
        origin: found.origin,
        username: found.username,
        password: await this.decryptLegacy(found.encryptedPassword),
        note: found.note
      }
    } catch {
      return null
    }
  }

  async upsertCredential (
    id: string | null,
    rawUrl: string,
    username: string,
    password: string,
    note?: string
  ): Promise<VaultListItem | null> {
    const origin = normalizeOrigin(rawUrl)
    if (!origin || !password) return null
    const cleanUser = username.trim()
    const cleanNote = note?.trim() || undefined
    const now = Date.now()

    if (this.envelope) {
      if (!this.e2eeKey) return null
      const itemId = id || `cred-${now}-${Math.random().toString(36).slice(2, 6)}`
      const cipher = aesGcmEncrypt(this.e2eeKey, JSON.stringify({ username: cleanUser, password, note: cleanNote }))
      const existingIdx = this.envelope.items.findIndex((r) => r.id === itemId)
      const rec: E2eeVaultRecord = { id: itemId, origin, updatedAt: now, cipher }
      if (existingIdx !== -1) this.envelope.items[existingIdx] = rec
      else this.envelope.items.push(rec)
      this.unlockedEntries.set(itemId, { id: itemId, origin, username: cleanUser, password, note: cleanNote, updatedAt: now })
      this.saveEnvelope()
      return { id: itemId, origin, username: cleanUser, note: cleanNote }
    }

    const encryptedPassword = await this.encryptLegacy(password)
    if (id) {
      const existing = this.legacyItems.find((i) => i.id === id)
      if (existing) {
        existing.origin = origin
        existing.username = cleanUser
        existing.encryptedPassword = encryptedPassword
        existing.note = cleanNote
        existing.updatedAt = now
        this.saveLegacy()
        return { id: existing.id, origin: existing.origin, username: existing.username, note: existing.note }
      }
    }
    const newItem: LegacyStoredCredential = {
      id: `cred-${now}-${Math.random().toString(36).slice(2, 6)}`,
      origin,
      username: cleanUser,
      encryptedPassword,
      note: cleanNote,
      updatedAt: now
    }
    this.legacyItems.push(newItem)
    this.saveLegacy()
    return { id: newItem.id, origin: newItem.origin, username: newItem.username, note: newItem.note }
  }

  deleteCredential (id: string): boolean {
    if (this.envelope) {
      const rec = this.envelope.items.find((r) => r.id === id && !r.deletedAt)
      if (!rec) return false
      rec.deletedAt = Date.now()
      rec.updatedAt = rec.deletedAt
      this.unlockedEntries.delete(id)
      this.saveEnvelope()
      return true
    }
    const idx = this.legacyItems.findIndex((i) => i.id === id)
    if (idx === -1) return false
    this.legacyItems.splice(idx, 1)
    this.saveLegacy()
    return true
  }

  async hasExactCredential (rawUrl: string, username: string, password: string): Promise<boolean> {
    const existing = await this.getCredentialsForURL(rawUrl)
    return existing.some((c) => c.username === username && c.password === password)
  }

  async hasDifferentPasswordForUser (rawUrl: string, username: string, password: string): Promise<boolean> {
    const existing = await this.getCredentialsForURL(rawUrl)
    return existing.some((c) => c.username === username && c.password !== password)
  }

  async saveCredential (rawUrl: string, username: string, password: string): Promise<boolean> {
    const origin = normalizeOrigin(rawUrl)
    if (!origin || !password) return false
    const existing = (await this.getCredentialsForURL(rawUrl)).find((c) => c.username === username)
    return Boolean(await this.upsertCredential(existing?.id || null, origin, username, password))
  }

  async importCSV (csvContent: string): Promise<number> {
    const rows = parseCSV(csvContent)
    if (rows.length < 2) return 0
    const header = rows[0].map((h) => h.trim().toLowerCase())
    const urlIdx = header.indexOf('url')
    const userIdx = header.indexOf('username')
    const passIdx = header.indexOf('password')
    if (urlIdx === -1 || userIdx === -1 || passIdx === -1) return 0
    if (this.envelope && !this.e2eeKey) return 0

    let imported = 0
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i]
      const rawUrl = (cols[urlIdx] || '').trim()
      const username = (cols[userIdx] || '').trim()
      const password = cols[passIdx] || ''
      if (!rawUrl || !password) continue
      if (await this.saveCredential(rawUrl, username, password)) imported++
    }
    return imported
  }

  async getCredentialsForURL (pageUrl: string): Promise<CredentialPromptItem[]> {
    const origin = normalizeOrigin(pageUrl)
    if (!origin) return []
    const pageHost = hostFromOrigin(origin)
    const pageReg = pageHost ? registrableDomain(pageHost) : null

    const matchesEntry = (entryOrigin: string): { match: boolean; exact: boolean; host: string } => {
      if (entryOrigin === origin) return { match: true, exact: true, host: pageHost || entryOrigin }
      const entryHost = hostFromOrigin(entryOrigin)
      if (!entryHost || !pageReg) return { match: false, exact: false, host: entryHost || entryOrigin }
      if (registrableDomain(entryHost) === pageReg) {
        return { match: true, exact: false, host: entryHost }
      }
      return { match: false, exact: false, host: entryHost }
    }

    const exactOut: CredentialPromptItem[] = []
    const domainOut: CredentialPromptItem[] = []

    if (this.envelope) {
      if (!this.e2eeKey) return []
      for (const entry of this.unlockedEntries.values()) {
        const m = matchesEntry(entry.origin)
        if (!m.match) continue
        const item: CredentialPromptItem = {
          id: entry.id,
          username: entry.username,
          password: entry.password,
          origin: m.host
        }
        if (m.exact) exactOut.push(item)
        else domainOut.push(item)
      }
      return [...exactOut, ...domainOut]
    }

    for (const item of this.legacyItems) {
      const m = matchesEntry(item.origin)
      if (!m.match) continue
      try {
        const dec: CredentialPromptItem = {
          id: item.id,
          username: item.username,
          password: await this.decryptLegacy(item.encryptedPassword),
          origin: m.host
        }
        if (m.exact) exactOut.push(dec)
        else domainOut.push(dec)
      } catch {
        // skip
      }
    }
    return [...exactOut, ...domainOut]
  }
}

function hostFromOrigin (rawOrigin: string): string {
  try {
    return new URL(rawOrigin).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function normalizeOrigin (rawUrl: string): string | null {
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
      } else field += ch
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
    } else field += ch
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}
