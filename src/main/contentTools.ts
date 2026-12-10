import { dialog, shell, WebContents, WebContentsView } from 'electron'
import { URL } from 'url'
import { ReaderArticle, Space, UrlRoutingRule } from '../shared/types'

export function hostFromUrl (rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return null
  }
}

// CR-001: compiled wildcard regexes are cached per pattern — matchSpaceForUrl
// runs on every navigation and previously recompiled (and double-tested) regexes.
const ruleRegexCache = new Map<string, RegExp>()

export function matchSpaceForUrl (
  rawUrl: string,
  rules: UrlRoutingRule[],
  spaces: Space[]
): Space | undefined {
  const lowerUrl = rawUrl.toLowerCase()
  const host = hostFromUrl(rawUrl) || lowerUrl
  for (const rule of rules) {
    const pat = rule.pattern.trim().toLowerCase()
    if (!pat) continue
    let matched = false
    if (pat.includes('*') || pat.includes('?')) {
      let re = ruleRegexCache.get(pat)
      if (!re) {
        const escaped = pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
        re = new RegExp(`^${escaped}$`, 'i')
        if (ruleRegexCache.size >= 512) ruleRegexCache.clear()
        ruleRegexCache.set(pat, re)
      }
      matched = re.test(lowerUrl) || re.test(host)
    } else {
      matched = lowerUrl.includes(pat) || host.includes(pat)
    }
    if (matched) {
      const targetSpace = spaces.find((s) => s.id === rule.spaceId)
      if (targetSpace) return targetSpace
    }
  }
  return undefined
}

export function shortTitleFromURL (raw: string): string {
  return hostFromUrl(raw)?.replace(/^www\./, '') || raw
}

export function isLikelyAuthPopup (url: string): boolean {
  const lower = url.toLowerCase()
  return (
    lower.includes('accounts.google.com') ||
    lower.includes('login.microsoftonline.com') ||
    lower.includes('github.com/login/oauth') ||
    lower.includes('/oauth') ||
    lower.includes('/auth/')
  )
}

/** Prompt before forwarding non-web external protocol links (mailto:, tg:, zoommtg:, etc.) to macOS. */
export async function handleExternalProtocol (rawUrl: string): Promise<boolean> {
  if (!rawUrl) return false
  if (/^(https?|file|about|blob|data):/i.test(rawUrl)) return false
  try {
    const parsed = new URL(rawUrl)
    const proto = parsed.protocol.replace(/:$/, '')
    const choice = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Open App', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: 'Open External Application?',
      message: `Enteng wants to open "${proto}://" link in an external application.`,
      detail: rawUrl.slice(0, 140)
    })
    if (choice.response === 0) {
      await shell.openExternal(rawUrl)
    }
  } catch {
    // ignore malformed protocol
  }
  return true
}

/** Request or exit HTML5 Picture-in-Picture when switching tabs with active video playback. */
export async function togglePip (view: WebContentsView): Promise<boolean> {
  if (view.webContents.isDestroyed()) return false
  const url = view.webContents.getURL()
  if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) return false

  const script = `(async () => {
    if (document.pictureInPictureElement) {
      try { await document.exitPictureInPicture(); return true; } catch { return false; }
    }
    if (!document.pictureInPictureEnabled) return false;
    const collectVideos = (doc) => {
      const list = Array.from(doc.querySelectorAll('video'));
      for (const frame of Array.from(doc.querySelectorAll('iframe'))) {
        try {
          if (frame.contentDocument) list.push(...collectVideos(frame.contentDocument));
        } catch {}
      }
      return list;
    };
    const vids = collectVideos(document).filter((v) =>
      !v.paused && !v.ended && v.readyState >= 2 && v.videoWidth > 0
    );
    if (vids.length === 0) return false;
    vids.sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight);
    try { await vids[0].requestPictureInPicture(); return true; } catch { return false; }
  })()`

  try {
    return Boolean(await view.webContents.executeJavaScript(script, true))
  } catch {
    return false
  }
}

export async function tryAutoPip (view: WebContentsView, enter: boolean, enabled: boolean): Promise<void> {
  if (!enabled || view.webContents.isDestroyed()) return
  const url = view.webContents.getURL()
  if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) return

  const script = enter
    ? `(async () => {
        if (!document.pictureInPictureEnabled || document.pictureInPictureElement) return false;
        const vids = Array.from(document.querySelectorAll('video')).filter((v) =>
          !v.paused && !v.ended && v.readyState >= 2 && v.videoWidth > 0
        );
        if (vids.length === 0) return false;
        vids.sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight);
        for (const v of vids) {
          try {
            v.disablePictureInPicture = false;
            await v.requestPictureInPicture();
            return true;
          } catch {}
        }
        return false;
      })()`
    : `(async () => {
        if (!document.pictureInPictureElement) return false;
        try { await document.exitPictureInPicture(); return true; } catch { return false; }
      })()`

  const frames = view.webContents.mainFrame?.framesInSubtree || [view.webContents.mainFrame]
  for (const frame of frames) {
    if (!frame) continue
    try {
      const ok = await frame.executeJavaScript(script, true)
      if (ok) return
    } catch {
      // ignore frame errors
    }
  }
}

/** Extract clean, structured article text blocks from a live page for Reader Mode. */
export async function extractReaderFromWebContents (wc: WebContents): Promise<ReaderArticle | null> {
  if (wc.isDestroyed()) return null
  const url = wc.getURL()
  if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) return null

  const script = `(() => {
    try {
      const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
      const meta = (sel) => clean(document.querySelector(sel)?.getAttribute('content') || '');
      const h1 = clean(document.querySelector('article h1, main h1, h1')?.textContent || '');
      const title = h1 || meta('meta[property="og:title"]') || clean(document.title);
      const byline = clean(
        document.querySelector('[rel="author"], [itemprop="author"], .author-name, .byline')?.textContent ||
        meta('meta[name="author"]')
      ).slice(0, 120);
      const siteName = meta('meta[property="og:site_name"]') || location.hostname.replace(/^www\\./, '');

      const ignoreSel = 'nav, header, footer, aside, form, script, style, noscript, [role="navigation"], [role="banner"], [role="complementary"], .sidebar, .comments, .related';
      const scoreNode = (el) => {
        const ps = el.querySelectorAll('p');
        let len = 0;
        for (const p of ps) {
          if (p.closest(ignoreSel)) continue;
          const t = clean(p.textContent);
          if (t.length >= 40) len += t.length;
        }
        return len + ps.length * 25;
      };

      let root = document.querySelector('article') || document.querySelector('main') || document.querySelector('[role="main"]');
      if (!root || scoreNode(root) < 250) {
        let best = root;
        let bestScore = root ? scoreNode(root) : 0;
        for (const cand of document.querySelectorAll('article, main, section, div')) {
          if (cand.closest(ignoreSel)) continue;
          const sc = scoreNode(cand);
          if (sc > bestScore) { bestScore = sc; best = cand; }
        }
        root = best || document.body;
      }
      if (!root) return null;

      const blocks = [];
      let totalChars = 0;
      let lastText = '';
      const items = root.querySelectorAll('h2, h3, h4, p, blockquote, pre, li');
      for (const el of items) {
        if (el.closest(ignoreSel)) continue;
        if (el.tagName === 'LI' && el.closest('nav')) continue;
        const tagRaw = el.tagName.toLowerCase();
        const text = tagRaw === 'pre' ? (el.textContent || '').trim() : clean(el.textContent);
        if (!text || text === title) continue;
        if ((tagRaw === 'p' || tagRaw === 'li') && text.length < 25) continue;
        if (text === lastText) continue;
        lastText = text;
        const tag = tagRaw === 'h4' ? 'h3' : tagRaw;
        blocks.push({ tag, text });
        totalChars += text.length;
        if (blocks.length >= 450) break;
      }
      if (blocks.length < 2 || totalChars < 180) return null;
      const words = blocks.reduce((sum, b) => sum + b.text.split(/\\s+/).length, 0);
      return {
        title: title || siteName,
        byline,
        siteName,
        url: location.href,
        readingMinutes: Math.max(1, Math.round(words / 220)),
        blocks
      };
    } catch {
      return null;
    }
  })()`

  try {
    return (await wc.executeJavaScript(script, false)) as ReaderArticle | null
  } catch {
    return null
  }
}
