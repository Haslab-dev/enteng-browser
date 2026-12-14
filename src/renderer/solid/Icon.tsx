import { tablerIcon } from '../icons'

export function Icon (props: { name: string; size?: number; class?: string }) {
  return <span class={props.class} innerHTML={tablerIcon(props.name, props.size ?? 15)} />
}
