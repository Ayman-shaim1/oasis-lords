import { GOLD, MAP_SIZE, PALM, STONE, TOWN_CENTER, TREE, type GameMap, type Point } from './map'
import { Pathfinder, tileIndex } from './pathfinding'

export const PLAYER = 0
export const ENEMY = 1
export type Team = typeof PLAYER | typeof ENEMY

const START_LOOKS: Look[] = ['villager', 'villager', 'villager', 'farmer', 'farmer-woman']
const VILLAGER_SPEED = 2.6 // cases par seconde
const TOWN_CENTER_HALF = 2 // le centre-ville occupe 4 x 4 cases

/** Apparence d'un villageois : elle montre l'outil de sa tâche. */
export type Look = 'villager' | 'miner' | 'lumberjack' | 'farmer' | 'farmer-woman'

export interface Unit {
  id: number
  team: Team
  look: Look
  /** Position en cases (décimale). */
  x: number
  y: number
  /** Points où passer, le prochain en premier. Vide = à l'arrêt. */
  path: Point[]
  /** Dernière direction de marche, en cases. */
  facing: Point
  /** Distance parcourue, pour l'animation des jambes. */
  walked: number
}

export interface Building { team: Team; x: number; y: number }

/** État de la partie et règles du jeu, sans affichage. */
export class World {
  readonly map: GameMap
  readonly paths: Pathfinder
  readonly units: Unit[] = []
  readonly buildings: Building[] = []

  constructor(map: GameMap) {
    this.map = map
    map.starts.forEach((s, team) => this.addTownCenter(s, team as Team))
    this.paths = new Pathfinder(map)
    map.starts.forEach((s, team) => {
      const door = { x: s.x + TOWN_CENTER_HALF + 1, y: s.y + TOWN_CENTER_HALF + 1 }
      this.paths.freeTilesNear(door, START_LOOKS.length, door)
        .forEach((tile, i) => this.addVillager(team as Team, tile, START_LOOKS[i]))
    })
  }

  private addTownCenter(at: Point, team: Team) {
    for (let y = at.y - TOWN_CENTER_HALF; y < at.y + TOWN_CENTER_HALF; y++) {
      for (let x = at.x - TOWN_CENTER_HALF; x < at.x + TOWN_CENTER_HALF; x++) {
        this.map.objects[y][x] = TOWN_CENTER
      }
    }
    this.buildings.push({ team, ...at })
  }

  private addVillager(team: Team, tile: Point, look: Look) {
    this.units.push({
      id: this.units.length + 1, team, look, x: tile.x + 0.5, y: tile.y + 0.5,
      path: [], facing: { x: 1, y: 0 }, walked: 0,
    })
  }

  /** Envoie des unités vers une ressource : elles prennent l'outil adapté. */
  sendToWork(units: Unit[], tile: Point) {
    const object = this.map.objects[tile.y][tile.x]
    const look: Look = object === GOLD || object === STONE ? 'miner' : 'lumberjack'
    // La paysanne n'a pas encore de dessin avec un autre outil
    for (const u of units) if (u.look !== 'farmer-woman') u.look = look
    return this.moveUnits(units, tile)
  }

  /** Vrai si cette case contient de l'or, de la pierre ou du bois. */
  isResource(x: number, y: number) {
    return [GOLD, STONE, TREE, PALM].includes(this.map.objects[y]?.[x])
  }

  /** Envoie des unités vers un point ; chacune reçoit sa propre case d'arrivée. */
  moveUnits(units: Unit[], target: Point) {
    // Cases déjà occupées, ou visées, par les autres unités
    const taken = new Set<number>()
    for (const u of this.units) {
      if (!units.includes(u)) taken.add(tileIndex(u.path[u.path.length - 1] ?? u))
    }
    const waiting = [...units]
    const arrivals: Point[] = []
    while (waiting.length) {
      const [first] = waiting
      const [tile] = this.paths.freeTilesNear(target, 1, first, taken)
      if (!tile) break
      const goal = { x: tile.x + 0.5, y: tile.y + 0.5 }
      taken.add(tileIndex(tile))
      // L'unité la plus proche prend la case : les trajets se croisent moins
      const distance = (u: Unit) => (u.x - goal.x) ** 2 + (u.y - goal.y) ** 2
      const reachable = waiting
        .map(unit => ({ unit, path: null as Point[] | null, d: distance(unit) }))
        .sort((a, b) => a.d - b.d)
        .find(c => (c.path = this.paths.find(c.unit, tile)) !== null)
      if (!reachable) break
      reachable.unit.path = reachable.path!
      waiting.splice(waiting.indexOf(reachable.unit), 1)
      arrivals.push(goal)
    }
    return arrivals
  }

  /** Fait avancer la partie de `seconds`. */
  update(seconds: number) {
    for (const u of this.units) {
      let left = VILLAGER_SPEED * seconds
      while (left > 0 && u.path.length) {
        const next = u.path[0]
        const dx = next.x - u.x, dy = next.y - u.y
        const distance = Math.hypot(dx, dy)
        if (distance > 1e-6) u.facing = { x: dx / distance, y: dy / distance }
        const step = Math.min(left, distance)
        u.x += u.facing.x * step
        u.y += u.facing.y * step
        u.walked += step
        left -= step
        if (step === distance) {
          u.x = next.x
          u.y = next.y
          u.path.shift()
        }
      }
    }
  }
}

export const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_SIZE && p.y < MAP_SIZE
