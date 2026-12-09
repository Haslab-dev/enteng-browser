import { ipcRenderer, webFrame } from 'electron'
import { CredentialPromptItem } from '../shared/types'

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
window.addEventListener(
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

window.addEventListener(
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
document.addEventListener(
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
let autofillBox: HTMLDivElement | null = null
let removeAutofillTimer: ReturnType<typeof setTimeout> | null = null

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
}

function setReactSafeValue (input: HTMLInputElement, val: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (setter) setter.call(input, val)
  else input.value = val
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function generateStrongPassword (length = 18): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_'
  const buf = new Uint32Array(length)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < length; i++) out += chars[buf[i] % chars.length]
  return out
}

async function showAutofillForInput (input: HTMLInputElement | null) {
  if (!input || input.tagName !== 'INPUT' || input.readOnly || input.disabled) return
  const isPass = input.type === 'password'
  const userHint = [input.name, input.id, input.placeholder, input.getAttribute('aria-label')].filter(Boolean).join(' ')
  const isUser =
    input.type === 'email' ||
    input.autocomplete === 'username' ||
    /user|email|login|account/i.test(userHint)

  if (!isPass && !isUser) return

  cancelRemoveAutofillTimer()
  const creds = (await ipcRenderer.invoke('vault:getForPage')) as CredentialPromptItem[]
  if (document.activeElement !== input) return

  const isSignupField =
    isPass &&
    (input.autocomplete === 'new-password' ||
      creds.length === 0 ||
      /register|signup|create|new/i.test(input.name || input.id || ''))
  if ((!creds || creds.length === 0) && !isSignupField) return

  removeAutofillBox()
  const rect = input.getBoundingClientRect()
  const box = document.createElement('div')
  box.style.cssText = `
    position: fixed;
    left: ${Math.max(8, rect.left)}px;
    top: ${Math.min(window.innerHeight - 120, rect.bottom + 4)}px;
    z-index: 2147483647;
    background: #1e2028;
    color: #eceef4;
    border: 1px solid rgba(255,255,255,0.16);
    border-radius: 8px;
    box-shadow: 0 10px 28px rgba(0,0,0,0.45);
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 12px;
    padding: 4px;
    min-width: 210px;
  `

  for (const c of creds) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = `🔑 Fill ${c.username || '(saved user)'}`
    btn.style.cssText = `
      display: block; width: 100%; text-align: left;
      background: transparent; color: #eceef4; border: none;
      padding: 6px 10px; border-radius: 6px; cursor: pointer;
    `
    btn.onmousedown = (ev) => {
      ev.preventDefault()
      const form = input.closest('form') || document
      const userField = form.querySelector<HTMLInputElement>(
        'input[type="email"], input[autocomplete="username"], input[name*="user" i], input[name*="email" i], input[type="text"]'
      )
      const passField = form.querySelector<HTMLInputElement>('input[type="password"]')
      if (userField && c.username) setReactSafeValue(userField, c.username)
      if (passField) setReactSafeValue(passField, c.password)
      removeAutofillBox()
    }
    box.appendChild(btn)
  }

  if (isSignupField) {
    const genBtn = document.createElement('button')
    genBtn.type = 'button'
    genBtn.textContent = '✨ Generate Strong Password'
    genBtn.style.cssText = `
      display: block; width: 100%; text-align: left;
      background: transparent; color: #34d399; border: none;
      padding: 6px 10px; border-radius: 6px; cursor: pointer; font-weight: 500;
    `
    genBtn.onmousedown = (ev) => {
      ev.preventDefault()
      const pw = generateStrongPassword(18)
      const form = input.closest('form')
      const passFields = form ? Array.from(form.querySelectorAll<HTMLInputElement>('input[type="password"]')) : [input]
      for (const pf of passFields) setReactSafeValue(pf, pw)
      removeAutofillBox()
    }
    box.appendChild(genBtn)
  }

  ;(document.body || document.documentElement).appendChild(box)
  autofillBox = box
}

document.addEventListener(
  'focusin',
  (e) => {
    void showAutofillForInput(e.target as HTMLInputElement | null)
  },
  true
)

document.addEventListener(
  'click',
  (e) => {
    const target = e.target as HTMLInputElement | null
    if (target && target.tagName === 'INPUT' && document.activeElement === target && !autofillBox) {
      void showAutofillForInput(target)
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

// 5. CR-11: Detect form submit with password field and offer to save to Vault
document.addEventListener(
  'submit',
  (e) => {
    const form = e.target as HTMLFormElement | null
    if (!form) return
    const passField = form.querySelector<HTMLInputElement>('input[type="password"]')
    if (!passField || !passField.value) return
    const userField = form.querySelector<HTMLInputElement>(
      'input[type="email"], input[autocomplete="username"], input[name*="user" i], input[name*="email" i], input[type="text"]'
    )
    ipcRenderer.send('vault:offerSave', {
      username: userField?.value?.trim() || '',
      password: passField.value
    })
  },
  true
)
