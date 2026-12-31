import { useSyncExternalStore } from 'react'
import { Overlay } from './Overlay'

const subscribe = (listener: () => void) => {
  document.addEventListener('fullscreenchange', listener)
  return () => document.removeEventListener('fullscreenchange', listener)
}

const toggle = () =>
  void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())

/** En plein écran, le curseur bute sur les bords : idéal pour faire défiler la carte. */
export function FullscreenButton() {
  const active = useSyncExternalStore(subscribe, () => document.fullscreenElement !== null)
  if (!document.fullscreenEnabled) return null

  return (
    <Overlay className="fullscreen">
      <button type="button" onClick={toggle}>{active ? 'Quitter le plein écran' : 'Plein écran'}</button>
    </Overlay>
  )
}
