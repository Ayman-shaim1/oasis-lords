import { useEffect, useState, useSyncExternalStore } from 'react'
import food from '../assets/sprites/icon-food.png'
import wood from '../assets/sprites/icon-wood.png'
import type { GameScene } from '../game/GameScene'
import { BUILD_COST, TRAIN_QUEUE, VILLAGER_COST, type Building, type BuildKind } from '../game/World'
import { Overlay } from './Overlay'

const REFRESH_MS = 150
const BUILDINGS: [BuildKind, string][] = [['house', 'Maison (B)'], ['farm', 'Champ (C)']]

/** Actions de la sélection : bâtir avec des villageois, former au centre-ville. */
export function CommandPanel({ scene: { selection, world } }: { scene: GameScene }) {
  const { units, building, placing } = useSyncExternalStore(selection.onChange, selection.getState)
  const { stock } = useSyncExternalStore(world.onChange, world.getStatus)

  if (building) return <BuildingPanel key={building.id} building={building} world={world} />
  if (!units) return null
  return (
    <Overlay className="commands">
      <p>{units} villageois</p>
      <div className="row">
        {BUILDINGS.map(([kind, label]) => (
          <button key={kind} type="button" className={placing === kind ? 'active' : ''}
            disabled={stock.wood < BUILD_COST[kind]} onClick={() => selection.startPlacing(kind)}>
            {label} <img src={wood} alt="bois" /> {BUILD_COST[kind]}
          </button>
        ))}
      </div>
      <small>
        {placing ? 'Clique sur la carte pour bâtir. Échap : annuler.'
          : stock.wood < BUILD_COST.house ? 'Il manque du bois : clique sur un arbre.'
            : 'Maison : +5 places. Champ : de la nourriture, un paysan par champ.'}
      </small>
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

  if (building.kind !== 'town') {
    return (
      <Overlay className="commands">
        <p>{building.kind === 'house' ? 'Maison' : 'Champ de blé'}</p>
        {building.progress < 1
          ? <><progress value={building.progress} /><small>Chantier : clique dessus avec des villageois pour aider.</small></>
          : <small>{building.kind === 'house' ? '+5 places pour la population' : 'Envoie un villageois dessus pour le cultiver.'}</small>}
      </Overlay>
    )
  }
  const problem = world.trainProblem()
  return (
    <Overlay className="commands">
      <p>Centre-ville</p>
      <button type="button" disabled={problem !== null} onClick={() => world.train(building)}>
        Villageois (V) <img src={food} alt="nourriture" /> {VILLAGER_COST}
      </button>
      {building.queue > 0 && (
        <><progress value={building.training} /><small>En formation : {building.queue} / {TRAIN_QUEUE}</small></>
      )}
      {problem && <small>{problem}</small>}
    </Overlay>
  )
}
