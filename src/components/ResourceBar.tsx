import { useSyncExternalStore } from 'react'
import gold from '../assets/sprites/icon-gold.png'
import stone from '../assets/sprites/icon-stone.png'
import wood from '../assets/sprites/icon-wood.png'
import type { GameScene } from '../game/GameScene'
import type { Resource } from '../game/World'
import { Overlay } from './Overlay'

const RESOURCES: [Resource, string, string][] = [['wood', 'Bois', wood], ['gold', 'Or', gold], ['stone', 'Pierre', stone]]

/** Réserves du joueur, en haut de l'écran. */
export function ResourceBar({ scene }: { scene: GameScene }) {
  const { world } = scene
  const stock = useSyncExternalStore(world.onStockChange, world.getStock)

  return (
    <Overlay className="resources">
      {RESOURCES.map(([kind, label, icon]) => (
        <span key={kind} title={label}>
          <img src={icon} alt={label} />
          {stock[kind]}
        </span>
      ))}
    </Overlay>
  )
}
