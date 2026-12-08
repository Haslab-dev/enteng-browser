import { ipcRenderer } from 'electron'

let lastSent = 0
let timer: ReturnType<typeof setTimeout> | null = null

window.addEventListener(
  'scroll',
  () => {
    const now = Date.now()
    if (now - lastSent > 500) {
      lastSent = now
      ipcRenderer.send('tab:scrollY', window.scrollY)
      return
    }
    if (!timer) {
      timer = setTimeout(() => {
        timer = null
        lastSent = Date.now()
        ipcRenderer.send('tab:scrollY', window.scrollY)
      }, 500)
    }
  },
  { passive: true }
)
