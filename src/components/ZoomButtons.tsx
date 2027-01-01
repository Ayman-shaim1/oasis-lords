import { useSyncExternalStore } from 'react'
import { MAX_ZOOM, MIN_ZOOM } from '../game/config'
import type { GameScene } from '../game/GameScene'
import { Overlay } from './Overlay'

export function ZoomButtons({ scene: { camera, selection } }: { scene: GameScene }) {
  const zoom = useSyncExternalStore(camera.onZoomChange, camera.getZoom)
  const { boxing } = useSyncExternalStore(selection.onChange, selection.getState)

  return (
    <Overlay className="zoom-buttons">
      <button type="button" className={`touch-only${boxing ? ' active' : ''}`} aria-pressed={boxing}
        aria-label="Sélectionner plusieurs unités" onClick={selection.toggleBox}>⬚</button>
      <button type="button" aria-label="Zoomer" title="Zoomer"
        disabled={zoom >= MAX_ZOOM} onClick={() => camera.changeZoom(1)}>+</button>
      <button type="button" aria-label="Dézoomer" title="Dézoomer"
        disabled={zoom <= MIN_ZOOM} onClick={() => camera.changeZoom(-1)}>−</button>
    </Overlay>
  )
}
