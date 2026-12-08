interface LittleApi {
  moveToMain: () => void
  close: () => void
  onState: (cb: (state: { url: string; spaceName: string; spaceAccent: string }) => void) => void
}

const api = (window as unknown as { littleEnteng: LittleApi }).littleEnteng
const dotEl = document.getElementById('le-dot') as HTMLElement
const urlEl = document.getElementById('le-url') as HTMLElement
const moveBtn = document.getElementById('le-move') as HTMLButtonElement
const closeBtn = document.getElementById('le-close') as HTMLButtonElement

api.onState((s) => {
  urlEl.textContent = s.url
  dotEl.style.background = s.spaceAccent || '#34d399'
  moveBtn.textContent = `Move to ${s.spaceName || 'Space'} (⌘O)`
})

moveBtn.onclick = () => api.moveToMain()
closeBtn.onclick = () => api.close()

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    api.close()
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault()
    api.moveToMain()
  }
})
