import { GOLD, MAP_SIZE, mineTiles, NOTHING, PALM, STONE, TOWN_CENTER, TREE, type GameMap, type Point } from './map'
import { Pathfinder, tileIndex } from './pathfinding'
import type { Look } from './sprites'

export const PLAYER = 0
export const ENEMY = 1
export type Team = typeof PLAYER | typeof ENEMY

const START_LOOKS: Look[] = ['male', 'female', 'male', 'female', 'male']
const VILLAGER_SPEED = 2.6 // cases par seconde
const TOWN_CENTER_HALF = 2 // le centre-ville occupe 4 x 4 cases

// Récolte
export const CARRY_MAX = 10
const GATHER_PER_SECOND = 0.8
const SEARCH_RADIUS = 20 // cases : recherche d'un autre arbre ou d'une autre mine
const AMOUNTS: Record<Resource, number> = { wood: 100, gold: 800, stone: 350 }

export type Resource = 'wood' | 'gold' | 'stone'
export type Stock = Readonly<Record<Resource, number>>

/** Un arbre (une case) ou une mine (quatre cases) ; la dernière case porte le dessin. */
export interface Source { kind: Resource; left: number; tiles: Point[] }

/** Travail en cours : la ressource, et la case d'où l'unité la récolte. */
export interface Job { source: Source; spot: Point }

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
  job: Job | null
  /** Vrai pendant le trajet vers le centre-ville. */
  delivering: boolean
  carrying: { kind: Resource; amount: number } | null
  /** Fraction de la prochaine unité récoltée. */
  progress: number
}

export interface Building { team: Team; x: number; y: number }

/** Vrai si l'unité est en train de miner ou de couper. */
export const isWorking = (u: Unit) => u.job !== null && !u.delivering && u.path.length === 0

/** État de la partie et règles du jeu, sans affichage. */
export class World {
  readonly map: GameMap
  readonly paths: Pathfinder
  readonly units: Unit[] = []
  readonly buildings: Building[] = []
  /** Appelé quand un arbre ou une mine est épuisé. */
  onSourceGone: (source: Source) => void = () => {}
  private sources = new Map<number, Source>()
  private stocks: Stock[] = [{ wood: 0, gold: 0, stone: 0 }, { wood: 0, gold: 0, stone: 0 }]
  private stockListeners = new Set<() => void>()

  constructor(map: GameMap) {
    this.map = map
    map.starts.forEach((s, team) => this.addTownCenter(s, team as Team))
    this.paths = new Pathfinder(map)
    for (const mine of map.mines) {
      const kind = mine.kind === GOLD ? 'gold' : 'stone'
      const source: Source = { kind, left: AMOUNTS[kind], tiles: mineTiles(mine).map(([x, y]) => ({ x, y })) }
      for (const tile of source.tiles) this.sources.set(tileIndex(tile), source)
    }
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
      job: null, delivering: false, carrying: null, progress: 0,
    })
  }

  // Fonctions fléchées : passées telles quelles à useSyncExternalStore
  getStock = () => this.stocks[PLAYER]
  onStockChange = (listener: () => void) => {
    this.stockListeners.add(listener)
    return () => { this.stockListeners.delete(listener) }
  }

  /** Arbre ou mine de cette case, s'il y en a un. */
  sourceAt(x: number, y: number): Source | null {
    const object = this.map.objects[y]?.[x]
    if (object === GOLD || object === STONE) return this.sources.get(tileIndex({ x, y })) ?? null
    if (object !== TREE && object !== PALM) return null
    // Des dizaines de milliers d'arbres : créés seulement quand on s'en sert
    const key = tileIndex({ x, y })
    let tree = this.sources.get(key)
    if (!tree) this.sources.set(key, tree = { kind: 'wood', left: AMOUNTS.wood, tiles: [{ x, y }] })
    return tree
  }

  /** Envoie des unités récolter ; renvoie leurs places de travail. */
  gather(units: Unit[], source: Source) {
    const spots: Point[] = []
    for (const u of units) {
      this.stop(u)
      if (!this.startJob(u, source.kind, source.tiles[0], MAP_SIZE)) continue
      // Un seul type de ressource à la fois
      if (u.carrying?.kind !== source.kind) u.carrying = null
      const { spot } = u.job!
      spots.push({ x: spot.x + 0.5, y: spot.y + 0.5 })
    }
    return spots
  }

  /** Envoie des unités déposer ce qu'elles portent ; elles reprennent ensuite leur travail. */
  deliver(units: Unit[]) {
    for (const u of units) if (u.carrying) this.goDeliver(u)
  }

  private stop(u: Unit) {
    u.job = null
    u.delivering = false
    u.progress = 0
    u.path = []
  }

  /** Cases où d'autres unités s'arrêtent ou travaillent. */
  private takenBy(others: Unit[]) {
    const taken = new Set<number>()
    for (const u of others) {
      taken.add(tileIndex(u.path[u.path.length - 1] ?? u))
      if (u.job) taken.add(tileIndex(u.job.spot))
    }
    return taken
  }

  private walkTo(u: Unit, tile: Point) {
    const path = this.paths.find(u, tile)
    if (path) u.path = path
    return path !== null
  }

  /** Trouve la ressource accessible la plus proche de `near` et y envoie l'unité. */
  private startJob(u: Unit, kind: Resource, near: Point, radius: number) {
    const taken = this.takenBy(this.units.filter(other => other !== u))
    const tried = new Set<Source>()
    for (let r = 0; r <= radius; r++) {
      let best: Job | null = null, bestDistance = Infinity
      for (const { x, y } of ring(near, r)) {
        const source = this.sourceAt(x, y)
        if (!source || source.kind !== kind || tried.has(source)) continue
        tried.add(source)
        for (const spot of this.spotsAround(source.tiles)) {
          const distance = Math.hypot(spot.x + 0.5 - u.x, spot.y + 0.5 - u.y)
          if (distance >= bestDistance || taken.has(tileIndex(spot)) || !this.paths.canReach(u, spot)) continue
          best = { source, spot }
          bestDistance = distance
        }
      }
      if (best && this.walkTo(u, best.spot)) {
        u.job = best
        return true
      }
    }
    u.job = null
    return false
  }

  /** Cases libres qui touchent un groupe de cases. */
  private spotsAround(tiles: Point[]) {
    return tiles.flatMap(t => ring(t, 1)).filter(p => this.paths.isOpen(p.x, p.y))
  }

  private goDeliver(u: Unit) {
    const town = this.buildings.find(b => b.team === u.team)!
    const taken = this.takenBy(this.units.filter(other => other !== u))
    const doors = ring({ x: town.x - 0.5, y: town.y - 0.5 }, TOWN_CENTER_HALF + 0.5)
      .filter(p => this.paths.canReach(u, p))
      // Une place occupée reste possible, mais compte comme un détour
      .map(p => ({ p, d: Math.hypot(p.x + 0.5 - u.x, p.y + 0.5 - u.y) + (taken.has(tileIndex(p)) ? 4 : 0) }))
      .sort((a, b) => a.d - b.d)
    u.delivering = doors.length > 0 && this.walkTo(u, doors[0].p)
    if (!u.delivering) this.stop(u)
  }

  /** Travail d'une unité arrivée à destination. */
  private work(u: Unit, seconds: number) {
    if (u.delivering) {
      u.delivering = false
      if (u.carrying) this.addStock(u.team, u.carrying.kind, u.carrying.amount)
      u.carrying = null
      if (u.job && u.job.source.left > 0) this.walkTo(u, u.job.spot)
      else if (u.job) this.findNext(u, u.job.source)
      return
    }
    if (!u.job) return
    const { source } = u.job
    if (source.left <= 0) {
      this.findNext(u, source)
      return
    }
    this.faceSource(u, source)
    u.progress += GATHER_PER_SECOND * seconds
    u.carrying ??= { kind: source.kind, amount: 0 }
    while (u.progress >= 1 && u.carrying.amount < CARRY_MAX && source.left > 0) {
      u.progress--
      u.carrying.amount++
      source.left--
    }
    if (source.left <= 0) this.removeSource(source)
    if (u.carrying.amount >= CARRY_MAX) {
      u.progress = 0
      this.goDeliver(u)
    }
  }

  /** Ressource épuisée : passer à la voisine, sinon rapporter ce qu'on a. */
  private findNext(u: Unit, old: Source) {
    if (!this.startJob(u, old.kind, old.tiles[0], SEARCH_RADIUS) && u.carrying?.amount) this.goDeliver(u)
  }

  private faceSource(u: Unit, { tiles }: Source) {
    const x = tiles.reduce((sum, t) => sum + t.x + 0.5, 0) / tiles.length - u.x
    const y = tiles.reduce((sum, t) => sum + t.y + 0.5, 0) / tiles.length - u.y
    const length = Math.hypot(x, y)
    u.facing = { x: x / length, y: y / length }
  }

  private removeSource(source: Source) {
    for (const t of source.tiles) {
      this.map.objects[t.y][t.x] = NOTHING
      this.sources.delete(tileIndex(t))
    }
    for (const t of source.tiles) this.paths.openTile(t)
    this.onSourceGone(source)
  }

  private addStock(team: Team, kind: Resource, amount: number) {
    const stock = this.stocks[team]
    this.stocks[team] = { ...stock, [kind]: stock[kind] + amount }
    this.stockListeners.forEach(listener => listener())
  }

  /** Envoie des unités vers un point ; chacune reçoit sa propre case d'arrivée. */
  moveUnits(units: Unit[], target: Point) {
    // Cases déjà occupées, ou visées, par les autres unités
    const taken = this.takenBy(this.units.filter(u => !units.includes(u)))
    units.forEach(u => this.stop(u))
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
      if (!u.path.length) this.work(u, seconds)
    }
  }
}

/** Cases à distance exacte `r` d'un point : le contour d'un carré. */
function ring({ x, y }: Point, r: number) {
  if (r === 0) return [{ x, y }]
  const tiles: Point[] = []
  for (let i = -r; i < r; i++) {
    tiles.push({ x: x + i, y: y - r }, { x: x + r, y: y + i }, { x: x - i, y: y + r }, { x: x - r, y: y - i })
  }
  return tiles
}

export const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_SIZE && p.y < MAP_SIZE
