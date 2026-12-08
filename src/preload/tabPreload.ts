import { ipcRenderer } from 'electron'
import { CredentialPromptItem } from '../shared/types'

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

// 2. Peek (Shift+Click on any link)
document.addEventListener(
  'click',
  (e) => {
    if (!e.shiftKey) return
    const target = e.target as HTMLElement | null
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null
    if (anchor && anchor.href && /^https?:\/\//i.test(anchor.href)) {
      e.preventDefault()
      e.stopPropagation()
      ipcRenderer.send('tab:peek', anchor.href)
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

// 4. Lightweight Password Autofill dropdown from Enteng Vault
let autofillBox: HTMLDivElement | null = null

function removeAutofillBox () {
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

document.addEventListener(
  'focusin',
  async (e) => {
    const input = e.target as HTMLInputElement | null
    if (!input || input.tagName !== 'INPUT') return
    const isPass = input.type === 'password'
    const isUser =
      input.type === 'email' ||
      input.autocomplete === 'username' ||
      /user|email|login/i.test(input.name || input.id || '')

    if (!isPass && !isUser) return

    const creds = (await ipcRenderer.invoke('vault:getForPage')) as CredentialPromptItem[]
    if (!creds || creds.length === 0) return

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
      min-width: 200px;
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

    document.body.appendChild(box)
    autofillBox = box
  },
  true
)

document.addEventListener(
  'focusout',
  () => {
    setTimeout(removeAutofillBox, 150)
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
