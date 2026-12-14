import { createEffect } from 'solid-js'
import { toastMessage } from './store'

export function Toast (props: { hostEl: HTMLElement }) {
  createEffect(() => {
    const msg = toastMessage()
    props.hostEl.classList.toggle('hidden', !msg)
  })

  return <>{toastMessage() || ''}</>
}
