import { useSyncExternalStore } from 'react'
import villager from '../assets/sprites/icon-villager.png'
import type { GameScene } from '../game/GameScene'
import { Overlay } from './Overlay'
import { RESOURCES } from './resources'

/** Réserves du joueur, en haut de l'écran. */
export function ResourceBar({ scene }: { scene: GameScene }) {
  const { world } = scene
  const { stock, population, room } = useSyncExternalStore(world.onChange, world.getStatus)

  return (
    <Overlay className="resources">
      {RESOURCES.map(([kind, label, icon]) => (
        <span key={kind} title={label}>
          <img src={icon} alt={label} />
          {stock[kind]}
        </span>
      ))}
      <span title="Population : unités / places">
        <img src={villager} alt="Population" />
        {population}/{room}
      </span>
    </Overlay>
  )
}
