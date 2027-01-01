import { useEffect, useState, useSyncExternalStore } from 'react'
import { isTouch } from '../game/config'
import type { GameScene } from '../game/GameScene'
import {
  ACCEPTS, BUILDINGS, TRADE, TRAIN_QUEUE, TRAINS, UNITS, type BuildKind, type Cost, type UnitKind,
} from '../game/rules'
import { BUILDING_NAMES } from '../game/labels'
import type { Building } from '../game/World'
import { Overlay } from './Overlay'
import { RESOURCES } from './resources'

const REFRESH_MS = 150
const BUILD_BUTTONS: [BuildKind, string, string][] = [
  ['house', 'Maison', 'B'], ['farm', 'Champ', 'C'], ['lumberCamp', 'Camp de bois', 'L'],
  ['miningCamp', 'Camp de mine', 'M'], ['barracks', 'Caserne', 'K'], ['market', 'Marché', 'T'],
]
const TRAIN_LABELS: Record<UnitKind, [string, string]> = { villager: ['Villageois', 'V'], soldier: ['Soldat', 'S'] }

/** Nom d'un bouton ; sa touche est cachée sur petit écran. */
function Name({ name, hotkey }: { name: string; hotkey: string }) {
  return <span>{name} <span className="key">({hotkey})</span></span>
}

function Price({ cost }: { cost: Cost }) {
  return RESOURCES.filter(([kind]) => cost[kind]).map(([kind, label, icon]) => (
    <span key={kind} className="price"><img src={icon} alt={label} /> {cost[kind]}</span>
  ))
}

/** Redessine en continu : barres et chantiers avancent sans prévenir. */
function useRefresh() {
  const [, redraw] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => redraw(n => n + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [])
}

function CancelButtons({ scene: { selection, world } }: { scene: GameScene }) {
  return selection.sites().map(site => (
    <button key={site.id} type="button" className="cancel" onClick={() => selection.cancelBuild(site)}>
      Annuler : {BUILDING_NAMES[site.kind]} <span className="key">(Suppr)</span> · rend <Price cost={world.refund(site)} />
    </button>
  ))
}

/** Une ligne par ressource : vendre ou acheter un lot. */
function Trades({ market, world }: { market: Building; world: GameScene['world'] }) {
  return (
    <div className="trades">
      {RESOURCES.filter(([kind]) => kind !== 'gold').map(([kind]) => [false, true].map(buying => {
        const cost = world.tradeCost(kind, buying)
        return (
          <button key={`${kind}${buying}`} type="button" disabled={world.missing(cost).length > 0}
            onClick={() => world.trade(market, kind, buying)}>
            {buying ? 'Acheter' : 'Vendre'} <Price cost={cost} /> → <Price cost={buying ? { [kind]: TRADE.lot } : { gold: TRADE.sell }} />
          </button>
        )
      }))}
    </div>
  )
}

/** Actions de la sélection : bâtir avec des villageois, former des unités. */
export function CommandPanel({ scene }: { scene: GameScene }) {
  const { selection, world } = scene
  const { villagers, soldiers, building, placing } = useSyncExternalStore(selection.onChange, selection.getState)
  useSyncExternalStore(world.onChange, world.getStatus)
  useRefresh()

  if (building) return <BuildingPanel building={building} scene={scene} />
  if (!villagers && !soldiers) return null
  const title = [
    villagers && `${villagers} villageois`, soldiers && `${soldiers} soldat${soldiers > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' · ')
  return (
    <Overlay className="commands">
      <button type="button" className="close touch-only" aria-label="Fermer" onClick={scene.selection.cancel}>✕</button>
      <p>{title}</p>
      {villagers > 0 && (
        <div className="row">
          {BUILD_BUTTONS.map(([kind, name, key]) => (
            <button key={kind} type="button" className={placing === kind ? 'active' : ''}
              disabled={world.missing(BUILDINGS[kind].cost).length > 0} onClick={() => selection.startPlacing(kind)}>
              <Name name={name} hotkey={key} /> <Price cost={BUILDINGS[kind].cost} />
            </button>
          ))}
        </div>
      )}
      <CancelButtons scene={scene} />
      <small>
        {placing ? isTouch() ? "Touche la carte pour placer, puis touche le bâtiment pour confirmer." : 'Clique sur la carte pour bâtir. Échap : annuler.'
          : villagers ? `${isTouch() ? 'Touche' : 'Clique sur'} un arbre, une mine ou un champ pour récolter.`
            : `${isTouch() ? 'Touche' : 'Clique sur'} un ennemi ou un bâtiment rouge pour attaquer.`}
      </small>
    </Overlay>
  )
}

function BuildingPanel({ building, scene }: { building: Building; scene: GameScene }) {
  const { world } = scene
  const { kind, progress, queue, training } = building
  const unit = TRAINS[kind]
  const problem = unit && world.trainProblem(building)
  return (
    <Overlay className="commands">
      <button type="button" className="close touch-only" aria-label="Fermer" onClick={scene.selection.cancel}>✕</button>
      <p>{BUILDING_NAMES[kind]}</p>
      {progress < 1 && (
        <><progress value={progress} /><small>Chantier : envoie des villageois dessus pour aider.</small><CancelButtons scene={scene} /></>
      )}
      {progress >= 1 && unit && (
        <>
          <button type="button" disabled={problem !== null} onClick={() => world.train(building)}>
            <Name name={TRAIN_LABELS[unit][0]} hotkey={TRAIN_LABELS[unit][1]} /> <Price cost={UNITS[unit].cost} />
          </button>
          {queue > 0 && <><progress value={training} /><small>En formation : {queue} / {TRAIN_QUEUE}</small></>}
          {problem && <small>{problem}</small>}
        </>
      )}
      {progress >= 1 && kind === 'house' && <small>+{BUILDINGS.house.room} places pour la population</small>}
      {progress >= 1 && (kind === 'lumberCamp' || kind === 'miningCamp') && (
        <small>
          Les villageois y déposent : {RESOURCES.filter(([r]) => ACCEPTS[kind]!.includes(r)).map(([, label]) => label.toLowerCase()).join(', ')}.
        </small>
      )}
      {progress >= 1 && kind === 'market' && <Trades market={building} world={world} />}
      {progress >= 1 && kind === 'farm' && <small>Envoie un villageois dessus pour le cultiver.</small>}
    </Overlay>
  )
}
