import { useSyncExternalStore } from 'react'
import type { GameScene } from '../game/GameScene'
import { PLAYER } from '../game/World'
import { Overlay } from './Overlay'

/** Fin de partie, quand un centre-ville est détruit. */
export function EndScreen({ scene: { world } }: { scene: GameScene }) {
  const { winner } = useSyncExternalStore(world.onChange, world.getStatus)
  if (winner === null) return null
  return (
    <Overlay className="end">
      <p>{winner === PLAYER ? 'Victoire !' : 'Défaite'}</p>
      <small>{winner === PLAYER ? 'Le centre-ville ennemi est détruit.' : 'Ton centre-ville est détruit.'}</small>
      <button type="button" onClick={() => location.reload()}>Nouvelle partie</button>
    </Overlay>
  )
}
