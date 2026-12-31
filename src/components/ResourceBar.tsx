import { useSyncExternalStore } from 'react'
import food from '../assets/sprites/icon-food.png'
import gold from '../assets/sprites/icon-gold.png'
import stone from '../assets/sprites/icon-stone.png'
import villager from '../assets/sprites/icon-villager.png'
import wood from '../assets/sprites/icon-wood.png'
import type { GameScene } from '../game/GameScene'
import type { Resource } from '../game/World'
import { Overlay } from './Overlay'

const RESOURCES: [Resource, string, string][] = [
  ['food', 'Nourriture', food], ['wood', 'Bois', wood], ['gold', 'Or', gold], ['stone', 'Pierre', stone],
]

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
      <span title="Population : villageois / places">
        <img src={villager} alt="Population" />
        {population}/{room}
      </span>
    </Overlay>
  )
}
