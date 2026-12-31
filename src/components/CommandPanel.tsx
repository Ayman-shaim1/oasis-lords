import { useEffect, useState, useSyncExternalStore } from 'react'
import gold from '../assets/sprites/icon-gold.png'
import wood from '../assets/sprites/icon-wood.png'
import type { GameScene } from '../game/GameScene'
import { HOUSE_COST, TRAIN_QUEUE, VILLAGER_COST, type Building } from '../game/World'
import { Overlay } from './Overlay'

const REFRESH_MS = 150

/** Actions de la sélection : bâtir avec des villageois, former au centre-ville. */
export function CommandPanel({ scene: { selection, world } }: { scene: GameScene }) {
  const { units, building, placing } = useSyncExternalStore(selection.onChange, selection.getState)
  const { stock } = useSyncExternalStore(world.onChange, world.getStatus)

  if (building) return <BuildingPanel key={building.id} building={building} world={world} />
  if (!units) return null
  return (
    <Overlay className="commands">
      <p>{units} villageois</p>
      <button type="button" className={placing ? 'active' : ''} disabled={stock.wood < HOUSE_COST}
        onClick={selection.startPlacing}>
        Maison (B) <img src={wood} alt="bois" /> {HOUSE_COST}
      </button>
      {placing
        ? <small>Clique sur la carte pour bâtir. Échap : annuler.</small>
        : <small>{stock.wood < HOUSE_COST ? 'Il manque du bois : clique sur un arbre.' : '+5 places pour la population'}</small>}
    </Overlay>
  )
}

function BuildingPanel({ building, world }: { building: Building; world: GameScene['world'] }) {
  useSyncExternalStore(world.onChange, world.getStatus)
  // Les barres avancent en continu
  const [, redraw] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => redraw(n => n + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  if (building.kind === 'house') {
    return (
      <Overlay className="commands">
        <p>Maison</p>
        {building.progress < 1
          ? <><progress value={building.progress} /><small>Chantier : clique dessus avec des villageois pour aider.</small></>
          : <small>+5 places pour la population</small>}
      </Overlay>
    )
  }
  const problem = world.trainProblem()
  return (
    <Overlay className="commands">
      <p>Centre-ville</p>
      <button type="button" disabled={problem !== null} onClick={() => world.train(building)}>
        Villageois (V) <img src={gold} alt="or" /> {VILLAGER_COST}
      </button>
      {building.queue > 0 && (
        <><progress value={building.training} /><small>En formation : {building.queue} / {TRAIN_QUEUE}</small></>
      )}
      {problem && <small>{problem}</small>}
    </Overlay>
  )
}
