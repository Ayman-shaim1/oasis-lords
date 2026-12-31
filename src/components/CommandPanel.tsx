import { useEffect, useState, useSyncExternalStore } from 'react'
import type { GameScene } from '../game/GameScene'
import {
  BUILDINGS, TRAIN_QUEUE, TRAINS, UNITS, type BuildingKind, type BuildKind, type Cost, type UnitKind,
} from '../game/rules'
import type { Building } from '../game/World'
import { Overlay } from './Overlay'
import { RESOURCES } from './resources'

const REFRESH_MS = 150
const BUILD_BUTTONS: [BuildKind, string][] = [['house', 'Maison (B)'], ['farm', 'Champ (C)'], ['barracks', 'Caserne (K)']]
const NAMES: Record<BuildingKind, string> = {
  town: 'Centre-ville', house: 'Maison', farm: 'Champ de blé', barracks: 'Caserne',
}
const TRAIN_LABELS: Record<UnitKind, string> = { villager: 'Villageois (V)', soldier: 'Soldat (S)' }

function Price({ cost }: { cost: Cost }) {
  return RESOURCES.filter(([kind]) => cost[kind]).map(([kind, label, icon]) => (
    <span key={kind} className="price"><img src={icon} alt={label} /> {cost[kind]}</span>
  ))
}

/** Actions de la sélection : bâtir avec des villageois, former des unités. */
export function CommandPanel({ scene: { selection, world } }: { scene: GameScene }) {
  const { villagers, soldiers, building, placing } = useSyncExternalStore(selection.onChange, selection.getState)
  useSyncExternalStore(world.onChange, world.getStatus)

  if (building) return <BuildingPanel key={building.id} building={building} world={world} />
  if (!villagers && !soldiers) return null
  const title = [
    villagers && `${villagers} villageois`, soldiers && `${soldiers} soldat${soldiers > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' · ')
  return (
    <Overlay className="commands">
      <p>{title}</p>
      {villagers > 0 && (
        <div className="row">
          {BUILD_BUTTONS.map(([kind, label]) => (
            <button key={kind} type="button" className={placing === kind ? 'active' : ''}
              disabled={world.missing(BUILDINGS[kind].cost).length > 0} onClick={() => selection.startPlacing(kind)}>
              {label} <Price cost={BUILDINGS[kind].cost} />
            </button>
          ))}
        </div>
      )}
      <small>
        {placing ? 'Clique sur la carte pour bâtir. Échap : annuler.'
          : villagers ? 'Clique sur un arbre, une mine ou un champ pour récolter.'
            : 'Clique sur un ennemi ou un bâtiment rouge pour attaquer.'}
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

  const { kind, progress, queue, training } = building
  const unit = TRAINS[kind]
  const problem = unit && world.trainProblem(building)
  return (
    <Overlay className="commands">
      <p>{NAMES[kind]}</p>
      {progress < 1 && (
        <><progress value={progress} /><small>Chantier : clique dessus avec des villageois pour aider.</small></>
      )}
      {progress >= 1 && unit && (
        <>
          <button type="button" disabled={problem !== null} onClick={() => world.train(building)}>
            {TRAIN_LABELS[unit]} <Price cost={UNITS[unit].cost} />
          </button>
          {queue > 0 && <><progress value={training} /><small>En formation : {queue} / {TRAIN_QUEUE}</small></>}
          {problem && <small>{problem}</small>}
        </>
      )}
      {progress >= 1 && kind === 'house' && <small>+{BUILDINGS.house.room} places pour la population</small>}
      {progress >= 1 && kind === 'farm' && <small>Envoie un villageois dessus pour le cultiver.</small>}
    </Overlay>
  )
}
