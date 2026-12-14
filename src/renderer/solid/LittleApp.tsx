import { createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { render as solidRender } from 'solid-js/web'

interface LittleApi {
  moveToMain: () => void
  close: () => void
  onState: (cb: (state: { url: string; spaceName: string; spaceAccent: string }) => void) => void
}

export function mountLittleSolid (): void {
  const api = (window as unknown as { littleEnteng: LittleApi }).littleEnteng
  const [state, setState] = createSignal({ url: '', spaceName: 'Space', spaceAccent: '#34d399' })

  api.onState((s) => setState(s))

  const dotEl = document.getElementById('le-dot') as HTMLElement
  const urlEl = document.getElementById('le-url') as HTMLElement
  const moveBtn = document.getElementById('le-move') as HTMLButtonElement
  const closeBtn = document.getElementById('le-close') as HTMLButtonElement

  solidRender(
    () => {
      createEffect(() => {
        const s = state()
        urlEl.textContent = s.url
        dotEl.style.background = s.spaceAccent || '#34d399'
        moveBtn.textContent = `Move to ${s.spaceName || 'Space'} (⌘O)`
      })

      onMount(() => {
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            api.close()
          } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
            e.preventDefault()
            api.moveToMain()
          }
        }
        window.addEventListener('keydown', onKey)
        onCleanup(() => window.removeEventListener('keydown', onKey))
      })

      moveBtn.onclick = () => api.moveToMain()
      closeBtn.onclick = () => api.close()
      return null
    },
    document.createDocumentFragment() as unknown as HTMLElement
  )
}
