import { ipcRenderer, webFrame } from 'electron'
import { AutofillState, CredentialPromptItem } from '../shared/types'

// Subframes share this preload (nodeIntegrationInSubFrames). Tab-level features
// below are top-frame only; password autofill runs in every frame.
const IS_TOP_FRAME = window.top === window

// 0. Main-world browser identity alignment (consistent Sec-CH-UA / userAgentData / Google Sign-In compatibility)
try {
  const host = window.location.hostname.toLowerCase()
  const isGoogleAuth = host === 'accounts.google.com' || host === 'accounts.youtube.com'
  const fullVer = process.versions.chrome || '136.0.0.0'
  const majorVer = fullVer.split('.')[0] || '136'
  const firefoxAuthUA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0'

  const shim = isGoogleAuth
    ? `(() => {
      try {
        Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ${JSON.stringify(firefoxAuthUA)}, configurable: true });
        Object.defineProperty(Navigator.prototype, 'appVersion', { get: () => '5.0 (Macintosh)', configurable: true });
        Object.defineProperty(Navigator.prototype, 'vendor', { get: () => '', configurable: true });
        Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined, configurable: true });
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        try { delete window.chrome; } catch {}
        Object.defineProperty(window, 'chrome', { get: () => undefined, configurable: true });
      } catch {}
    })();`
    : `(() => {
      try {
        const brands = [
          { brand: 'Chromium', version: ${JSON.stringify(majorVer)} },
          { brand: 'Google Chrome', version: ${JSON.stringify(majorVer)} },
          { brand: 'Not_A Brand', version: '24' }
        ];
        const fullVersionList = [
          { brand: 'Chromium', version: ${JSON.stringify(fullVer)} },
          { brand: 'Google Chrome', version: ${JSON.stringify(fullVer)} },
          { brand: 'Not_A Brand', version: '24.0.0.0' }
        ];
        const uaData = {
          brands,
          mobile: false,
          platform: 'macOS',
          getHighEntropyValues: async (hints) => {
            const res = { brands, mobile: false, platform: 'macOS' };
            if (Array.isArray(hints)) {
              if (hints.includes('architecture')) res.architecture = 'arm';
              if (hints.includes('bitness')) res.bitness = '64';
              if (hints.includes('fullVersionList')) res.fullVersionList = fullVersionList;
              if (hints.includes('model')) res.model = '';
              if (hints.includes('platformVersion')) res.platformVersion = '15.0.0';
              if (hints.includes('uaFullVersion')) res.uaFullVersion = ${JSON.stringify(fullVer)};
              if (hints.includes('wow64')) res.wow64 = false;
            }
            return res;
          },
          toJSON: () => ({ brands, mobile: false, platform: 'macOS' })
        };
        Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => uaData, configurable: true });
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        if (!window.chrome) window.chrome = {};
        if (!window.chrome.runtime) {
          window.chrome.runtime = { OnInstalledReason: {}, OnRestartRequiredReason: {}, PlatformArch: {}, PlatformOs: {}, RequestUpdateCheckStatus: {} };
        }
        if (!window.chrome.app) window.chrome.app = { isInstalled: false };
        if (!window.chrome.csi) window.chrome.csi = () => ({});
        if (!window.chrome.loadTimes) window.chrome.loadTimes = () => ({});
      } catch {}
    })();`
  void webFrame.executeJavaScript(shim)
} catch {
  // ignore in restricted frames
}

// 0b. Left-edge hover detection so collapsed sidebar auto-opens smoothly
let lastEdgePing = 0
if (IS_TOP_FRAME) window.addEventListener(
  'mousemove',
  (e) => {
    if (e.clientX <= 8) {
      const now = Date.now()
      if (now - lastEdgePing > 120) {
        lastEdgePing = now
        ipcRenderer.send('tab:leftEdgeHover')
      }
    }
  },
  { passive: true }
)

// 1. Scroll position tracking for seamless sleep/wake restore
let lastSent = 0
let scrollTimer: ReturnType<typeof setTimeout> | null = null

if (IS_TOP_FRAME) window.addEventListener(
  'scroll',
  () => {
    const now = Date.now()
    if (now - lastSent > 500) {
      lastSent = now
      ipcRenderer.send('tab:scrollY', window.scrollY)
      return
    }
    if (!scrollTimer) {
      scrollTimer = setTimeout(() => {
        scrollTimer = null
        lastSent = Date.now()
        ipcRenderer.send('tab:scrollY', window.scrollY)
      }, 500)
    }
  },
  { passive: true }
)

// 2. Peek (Shift+Click) & Little Enteng (Shift+Alt+Click)
if (IS_TOP_FRAME) document.addEventListener(
  'click',
  (e) => {
    if (!e.shiftKey) return
    const target = e.target as HTMLElement | null
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null
    if (anchor && anchor.href && /^https?:\/\//i.test(anchor.href)) {
      e.preventDefault()
      e.stopPropagation()
      ipcRenderer.send(e.altKey ? 'tab:littleEnteng' : 'tab:peek', anchor.href)
    }
  },
  true
)

// 3. Detect active mic/camera capture so Auto-Sleep protects the tab
if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
  const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await origGetUserMedia(constraints)
    ipcRenderer.send('tab:mediaCapture', true)
    for (const track of stream.getTracks()) {
      track.addEventListener('ended', () => {
        if (stream.getTracks().every((t) => t.readyState === 'ended')) {
          ipcRenderer.send('tab:mediaCapture', false)
        }
      })
    }
    return stream
  }
}

document.addEventListener(
  'leavepictureinpicture',
  () => {
    if (document.hidden) ipcRenderer.send('tab:activate-self')
  },
  true
)

// 4. Lightweight Password Autofill dropdown from Enteng Vault
//
// Sites hide credential fields in many ways: shadow roots (retargets `e.target`
// to the host), same-origin iframes (separate document, no preload until now),
// localized labels (`surel`, `sandi`, `kata sandi`), and `type="text"` password
// fields that flip to `password` on focus. All of those are handled here.

const USER_FIELD_RE = /user|email|login|account|identifier|identity|identitas|username|e-?mail|surel|akun|pengguna|nik|nip|phone|telp|hp|mobile|inapas|\bid\b/i
const PASS_FIELD_RE = /pass|pwd|sandi|secret|kata.?sandi|password|\bpin\b/i
const SIGNUP_FIELD_RE = /register|signup|sign.?up|create|new.?pass|confirm|retype|ulangi/i
const FILL_USER_SELECTOR =
  'input[type="email"], input[autocomplete="username"], input[name*="user" i], input[name*="email" i], input[type="text"]'

let autofillBox: HTMLDivElement | null = null
let removeAutofillTimer: ReturnType<typeof setTimeout> | null = null
let activeField: HTMLInputElement | null = null
let autofillState: AutofillState | null = null
let fetchSeq = 0

function cancelRemoveAutofillTimer () {
  if (removeAutofillTimer !== null) {
    clearTimeout(removeAutofillTimer)
    removeAutofillTimer = null
  }
}

function removeAutofillBox () {
  cancelRemoveAutofillTimer()
  if (autofillBox) {
    autofillBox.remove()
    autofillBox = null
  }
  activeField = null
}

// Deep query that pierces open shadow roots inside this document.
function deepQuerySelectorAll (selector: string): HTMLElement[] {
  const out: HTMLElement[] = []
  const walk = (root: Document | ShadowRoot) => {
    Array.from(root.querySelectorAll(selector)).forEach((el) => out.push(el as HTMLElement))
    Array.from(root.querySelectorAll('*')).forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot)
    })
  }
  walk(document)
  return out
}

function findUserField (): HTMLInputElement | null {
  for (const el of deepQuerySelectorAll(FILL_USER_SELECTOR)) {
    const input = el as HTMLInputElement
    if (input.type !== 'password' && !input.disabled && !input.readOnly) return input
  }
  return null
}

function findPassFields (): HTMLInputElement[] {
  const out: HTMLInputElement[] = []
  for (const el of deepQuerySelectorAll('input')) {
    const input = el as HTMLInputElement
    if (input.type === 'password' && !input.disabled && !input.readOnly) out.push(input)
  }
  return out
}

function setReactSafeValue (input: HTMLInputElement, val: string) {
  const proto = Object.getPrototypeOf(input) as object
  const setter =
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set ??
    Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(input, val)
  else input.value = val
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified' }))
}

function generateStrongPassword (length = 18): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_'
  const buf = new Uint32Array(length)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < length; i++) out += chars[buf[i] % chars.length]
  return out
}

// Classify a focused element. Resolves shadow retargeting via composedPath so
// `<my-input>` hosts still yield the real inner <input>.
function classifyField (event: Event | null): HTMLInputElement | null {
  if (!event) return null
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  const candidate = (path[0] ?? event.target) as HTMLElement | null
  if (!candidate || candidate.tagName !== 'INPUT') return null
  const input = candidate as HTMLInputElement
  if (input.disabled || input.readOnly) return null
  return input
}

function fieldHint (input: HTMLInputElement): string {
  const labelByFor = input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`)?.textContent : ''
  const parentLabel = input.closest('label')?.textContent || ''
  return [input.name, input.id, input.placeholder, input.getAttribute('aria-label'), labelByFor, parentLabel]
    .filter(Boolean)
    .join(' ')
}

function isPassLikeField (input: HTMLInputElement): boolean {
  if (input.type === 'password') return true
  // Password fields commonly start as type="text" and switch on focus.
  return input.autocomplete === 'current-password' || PASS_FIELD_RE.test(fieldHint(input))
}

function isUserLikeField (input: HTMLInputElement): boolean {
  if (input.type === 'email' || input.type === 'tel') return true
  if (input.autocomplete === 'username') return true
  if (input.type && input.type !== 'text') return false
  const hint = fieldHint(input)
  if (USER_FIELD_RE.test(hint)) return true
  // Fallback: a text input inside a form/page that has a password field (and isn't search/captcha/otp)
  if (/search|cari|captcha|otp|kode/i.test(hint)) return false
  const form = input.closest('form')
  const passFields = form
    ? Array.from(form.querySelectorAll<HTMLInputElement>('input[type="password"]'))
    : findPassFields()
  return passFields.length > 0 && !isPassLikeField(input)
}

function styleButton (btn: HTMLButtonElement, accent = '#eceef4') {
  btn.type = 'button'
  btn.style.cssText = `
    display: block; width: 100%; text-align: left;
    background: transparent; color: ${accent}; border: none;
    padding: 7px 10px; border-radius: 6px; cursor: pointer;
    font: inherit; line-height: 1.3;
  `
  btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(255,255,255,0.08)' })
  btn.addEventListener('mouseleave', () => { btn.style.background = 'transparent' })
}

function fillCredential (input: HTMLInputElement, cred: CredentialPromptItem) {
  const userField = findUserField()
  if (userField && cred.username) setReactSafeValue(userField, cred.username)
  // Prefer the password field in the same form so multi-form pages stay correct.
  const form = input.closest('form')
  const scopedPass = form ? Array.from(form.querySelectorAll<HTMLInputElement>('input[type="password"]')) : []
  const passFields = scopedPass.length > 0 ? scopedPass : findPassFields()
  if (passFields.length > 0) {
    for (const pf of passFields) setReactSafeValue(pf, cred.password)
  } else if (input.type === 'password') {
    setReactSafeValue(input, cred.password)
  }
  // Some flows need focus to validate; keep focus on the password field.
  const target = passFields[0] ?? input
  target.focus()
}

function buildAutofillBox (input: HTMLInputElement, creds: CredentialPromptItem[], showGenerator: boolean) {
  removeAutofillBox()
  const rect = input.getBoundingClientRect()
  const top = Math.min(window.innerHeight - 16, rect.bottom + 4)
  const maxHeight = Math.max(60, window.innerHeight - top - 12)

  const box = document.createElement('div')
  box.setAttribute('data-enteng-autofill', '1')
  box.style.cssText = `
    position: fixed;
    left: ${Math.max(8, Math.min(rect.left, window.innerWidth - 264))}px;
    top: ${top}px;
    z-index: 2147483647;
    max-height: ${maxHeight}px;
    overflow-y: auto;
    background: #1e2028;
    color: #eceef4;
    border: 1px solid rgba(255,255,255,0.16);
    border-radius: 8px;
    box-shadow: 0 10px 28px rgba(0,0,0,0.45);
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 12px;
    padding: 4px;
    min-width: 240px;
    box-sizing: border-box;
  `

  // mousedown (not click) so the field never loses focus before we fill it.
  box.addEventListener('mousedown', (ev) => ev.preventDefault())

  for (const c of creds) {
    const btn = document.createElement('button')
    styleButton(btn)
    btn.style.display = 'flex'
    btn.style.alignItems = 'center'
    btn.style.justifyContent = 'space-between'
    btn.style.gap = '10px'

    const left = document.createElement('div')
    left.style.cssText = 'display:flex;flex-direction:column;min-width:0;flex:1;'
    const userLine = document.createElement('span')
    userLine.style.cssText = 'font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    userLine.textContent = `🔑 ${c.username || '(saved user)'}`
    const passLine = document.createElement('span')
    passLine.style.cssText = 'font-size:10.5px;opacity:0.55;letter-spacing:1px;'
    passLine.textContent = '••••••••••'
    left.append(userLine, passLine)
    btn.appendChild(left)

    if (c.origin) {
      const hostSpan = document.createElement('span')
      hostSpan.style.cssText = 'font-size:11px;opacity:0.6;white-space:nowrap;flex-shrink:0;'
      hostSpan.textContent = c.origin
      btn.appendChild(hostSpan)
    }

    btn.title = c.username ? `Fill ${c.username}` : 'Fill saved password'
    btn.addEventListener('mousedown', (ev) => {
      ev.preventDefault()
      fillCredential(input, c)
      removeAutofillBox()
    })
    box.appendChild(btn)
  }

  if (creds.length > 0) {
    const divider = document.createElement('div')
    divider.style.cssText = 'height:1px; margin:3px 6px; background:rgba(255,255,255,0.10);'
    box.appendChild(divider)
  }

  if (showGenerator) {
    const genBtn = document.createElement('button')
    styleButton(genBtn, '#34d399')
    genBtn.textContent = '✨ Generate Strong Password'
    genBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault()
      const pw = generateStrongPassword(18)
      const form = input.closest('form')
      const passFields = form
        ? Array.from(form.querySelectorAll<HTMLInputElement>('input[type="password"]'))
        : findPassFields()
      const targets = passFields.length > 0 ? passFields : [input]
      for (const pf of targets) setReactSafeValue(pf, pw)
      removeAutofillBox()
    })
    box.appendChild(genBtn)
  }

  if (autofillState === 'locked') {
    const hint = document.createElement('button')
    styleButton(hint, '#fbbf24')
    hint.textContent = '🔒 Unlock vault to autofill'
    hint.addEventListener('mousedown', (ev) => {
      ev.preventDefault()
      ipcRenderer.send('vault:openUI')
      removeAutofillBox()
    })
    box.appendChild(hint)
  }

  const manageBtn = document.createElement('button')
  styleButton(manageBtn, '#9ca3af')
  manageBtn.textContent = 'Manage Passwords...'
  manageBtn.addEventListener('mousedown', (ev) => {
    ev.preventDefault()
    ipcRenderer.send('vault:openUI')
    removeAutofillBox()
  })
  box.appendChild(manageBtn)

  const host = document.body || document.documentElement
  host.appendChild(box)
  autofillBox = box
  activeField = input
}

async function showAutofillForInput (event: Event | null): Promise<void> {
  const input = classifyField(event)
  if (!input) return
  const isPass = isPassLikeField(input)
  const isUser = isUserLikeField(input)
  if (!isPass && !isUser) return

  const mySeq = ++fetchSeq
  cancelRemoveAutofillTimer()

  let state: AutofillState = 'empty'
  let creds: CredentialPromptItem[] = []
  try {
    const res = await ipcRenderer.invoke('vault:getForPage')
    // Backwards compatible: older main processes return a bare array.
    if (Array.isArray(res)) {
      creds = res as CredentialPromptItem[]
      state = creds.length > 0 ? 'ready' : 'empty'
    } else if (res && typeof res === 'object') {
      const payload = res as { state: AutofillState; credentials: CredentialPromptItem[] }
      state = payload.state
      creds = payload.credentials || []
    }
  } catch {
    return
  }

  // A newer focus event superseded this lookup, or focus already moved on.
  if (mySeq !== fetchSeq) return
  if (document.activeElement !== input && !input.matches(':focus')) return

  autofillState = state

  // Signup-style fields offer a generator even with nothing saved. A locked
  // vault shows a single unlock hint so the feature isn't silently missing.
  const showGenerator =
    isPass && state !== 'locked' && (creds.length === 0 || input.autocomplete === 'new-password')
  const hasSomethingToShow = creds.length > 0 || showGenerator || state === 'locked'
  if (!hasSomethingToShow) return

  buildAutofillBox(input, creds, showGenerator)
}

// Keep the dropdown anchored while scrolling / resizing instead of leaving it
// floating at a stale position.
function repositionAutofillBox () {
  if (!autofillBox || !activeField || !autofillBox.isConnected) return
  const rect = activeField.getBoundingClientRect()
  const top = Math.min(window.innerHeight - 16, rect.bottom + 4)
  autofillBox.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 264))}px`
  autofillBox.style.top = `${top}px`
  autofillBox.style.maxHeight = `${Math.max(60, window.innerHeight - top - 12)}px`
}

document.addEventListener(
  'focusin',
  (e) => {
    void showAutofillForInput(e)
  },
  true
)

document.addEventListener(
  'click',
  (e) => {
    // Clicking an already-focused field (or one hydrated after focus) re-opens.
    const input = classifyField(e)
    if (input && (document.activeElement === input || input.matches(':focus')) && !autofillBox) {
      void showAutofillForInput(e)
    }
  },
  true
)

document.addEventListener(
  'focusout',
  () => {
    cancelRemoveAutofillTimer()
    removeAutofillTimer = setTimeout(removeAutofillBox, 150)
  },
  true
)

window.addEventListener('scroll', repositionAutofillBox, { passive: true, capture: true })
window.addEventListener('resize', repositionAutofillBox, { passive: true })

// 5. CR-11: Detect form submit with password field and offer to save to Vault
document.addEventListener(
  'submit',
  (e) => {
    const form = e.target as HTMLFormElement | null
    if (!form) return
    const passField = form.querySelector<HTMLInputElement>('input[type="password"]')
    if (!passField || !passField.value) return
    const userField = form.querySelector<HTMLInputElement>(FILL_USER_SELECTOR)
    ipcRenderer.send('vault:offerSave', {
      username: userField?.value?.trim() || '',
      password: passField.value
    })
  },
  true
)

// 6. WebAuthn / Passkey prompt bridge so interactive security key / passkey requests
// surface a native browser modal with USB key guidance, Cancel, and Open Externally.
try {
  const webauthnShim = `(() => {
    try {
      const creds = navigator.credentials;
      if (!creds || creds.__entengWebAuthnPatched) return;
      creds.__entengWebAuthnPatched = true;
      const activeAborts = new Map();
      window.addEventListener('message', (ev) => {
        if (ev.source !== window || !ev.data || ev.data.__entengWebAuthn !== 'abort') return;
        const ac = activeAborts.get(ev.data.reqId);
        if (ac) {
          activeAborts.delete(ev.data.reqId);
          try { ac.abort(new DOMException('The operation was aborted.', 'NotAllowedError')); } catch {}
        }
      });
      const wrapMethod = (methodName, kind) => {
        const orig = typeof creds[methodName] === 'function' ? creds[methodName].bind(creds) : null;
        if (!orig) return;
        creds[methodName] = (options) => {
          if (!options || !options.publicKey || options.mediation === 'conditional') {
            return orig(options);
          }
          const reqId = 'wa-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
          const ac = new AbortController();
          if (options.signal) {
            if (options.signal.aborted) {
              try { ac.abort(options.signal.reason); } catch { ac.abort(); }
            } else {
              options.signal.addEventListener('abort', () => {
                try { ac.abort(options.signal.reason); } catch { ac.abort(); }
              }, { once: true });
            }
          }
          activeAborts.set(reqId, ac);
          const pk = options.publicKey || {};
          const rpId = pk.rpId || (pk.rp && pk.rp.id) || location.hostname;
          window.postMessage({ __entengWebAuthn: 'start', reqId, kind, rpId, origin: location.origin }, '*');
          const nextOpts = Object.assign({}, options, { signal: ac.signal });
          return Promise.resolve(orig(nextOpts)).finally(() => {
            activeAborts.delete(reqId);
            window.postMessage({ __entengWebAuthn: 'end', reqId }, '*');
          });
        };
      };
      wrapMethod('get', 'get');
      wrapMethod('create', 'create');
    } catch {}
  })();`
  void webFrame.executeJavaScript(webauthnShim)
} catch {
  // ignore in restricted frames
}

window.addEventListener('message', (ev) => {
  if (ev.source !== window || !ev.data || typeof ev.data !== 'object') return
  if (ev.data.__entengWebAuthn === 'start') {
    ipcRenderer.send('webauthn:state', {
      phase: 'start',
      reqId: String(ev.data.reqId || ''),
      kind: ev.data.kind === 'create' ? 'create' : 'get',
      rpId: String(ev.data.rpId || ''),
      origin: String(ev.data.origin || '')
    })
  } else if (ev.data.__entengWebAuthn === 'end') {
    ipcRenderer.send('webauthn:state', {
      phase: 'end',
      reqId: String(ev.data.reqId || '')
    })
  }
})

ipcRenderer.on('webauthn:abort', (_e, reqId: string) => {
  window.postMessage({ __entengWebAuthn: 'abort', reqId }, '*')
})
