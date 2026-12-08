import { WebContents } from 'electron'
import { SiteBoostRule } from '../shared/types'
import { hostFromUrl } from './contentTools'

const DARK_FILTER_CSS = `
html {
  filter: invert(0.92) hue-rotate(180deg) !important;
  background: #111216 !important;
}
img, video, canvas, picture, svg, [style*="background-image"] {
  filter: invert(1) hue-rotate(180deg) !important;
}
`

const insertedKeys = new Map<number, string>()

export function buildBoostCss (rule?: SiteBoostRule): string {
  if (!rule) return ''
  const parts: string[] = []
  if (rule.darkFilter) parts.push(DARK_FILTER_CSS)
  if (rule.css && rule.css.trim()) parts.push(rule.css)
  return parts.join('\n')
}

export async function applySiteBoostToWebContents (
  wc: WebContents,
  rawUrl: string,
  siteBoosts: Record<string, SiteBoostRule>
): Promise<void> {
  if (wc.isDestroyed()) return
  const wcId = wc.id
  const prevKey = insertedKeys.get(wcId)
  if (prevKey) {
    insertedKeys.delete(wcId)
    try {
      await wc.removeInsertedCSS(prevKey)
    } catch {
      // ignore stale frame
    }
  }

  const host = hostFromUrl(rawUrl)
  if (!host) return
  const combined = buildBoostCss(siteBoosts[host])
  if (!combined.trim() || wc.isDestroyed()) return

  try {
    const key = await wc.insertCSS(combined)
    if (key) insertedKeys.set(wcId, key)
  } catch {
    // ignore restricted pages
  }
}

export function clearTrackedBoostKey (wcId: number): void {
  insertedKeys.delete(wcId)
}
