import {
  BRIDGE, FARM, GOLD, HOUSE, MAP_SIZE, mineTiles, NOTHING, PALM, STONE, TOWN_CENTER, TREE, type GameMap, type Point,
} from './map'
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
const GATHER_PER_SECOND: Record<Resource, number> = { wood: 0.8, gold: 0.8, stone: 0.8, food: 0.6 }
const SEARCH_RADIUS = 20 // cases : recherche d'un autre arbre ou d'une autre mine
const AMOUNTS: Record<Resource, number> = {
  wood: 100, gold: 800, stone: 350, food: Infinity, // un champ ne s'épuise pas
}

// Construction et population
export type BuildKind = 'house' | 'farm'
export const BUILD_COST: Record<BuildKind, number> = { house: 30, farm: 60 } // bois
// Moitié du côté : une maison occupe 2 x 2 cases, un champ 3 x 3
export const BUILD_HALF: Record<BuildKind, number> = { house: 1, farm: 1.5 }
export const VILLAGER_COST = 50 // nourriture
export const TRAIN_QUEUE = 5
const BUILD_SECONDS = 20 // pour un seul bâtisseur
const TRAIN_SECONDS = 12
const ROOM_PER_BUILDING = 5
const START_STOCK: Stock = { food: 100, wood: 150, gold: 100, stone: 0 }

export type Resource = 'food' | 'wood' | 'gold' | 'stone'
export type Stock = Readonly<Record<Resource, number>>

/** Un arbre (une case), une mine (quatre cases) ou un champ ; la dernière case porte le dessin. */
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
  /** Chantier en cours, et la case d'où l'unité y travaille. */
  site: { building: Building; spot: Point } | null
  /** Vrai pendant le trajet vers le centre-ville. */
  delivering: boolean
  carrying: { kind: Resource; amount: number } | null
  /** Fraction de la prochaine unité récoltée. */
  progress: number
}

/** (x, y) est le centre, en cases ; `half` la moitié du côté. */
export interface Building {
  id: number
  kind: 'town' | BuildKind
  team: Team
  x: number
  y: number
  half: number
  /** Chantier : de 0 à 1 (terminé). */
  progress: number
  /** Villageois en attente, et avancement du premier (0 à 1). */
  queue: number
  training: number
}

/** Ce que l'interface affiche ; un nouvel objet à chaque changement. */
export interface Status { stock: Stock; population: number; room: number }

/** Vrai si l'unité est en train de miner ou de couper. */
export const isWorking = (u: Unit) => u.job !== null && !u.site && !u.delivering && u.path.length === 0

export const isBuilding = (u: Unit) => u.site !== null && !u.delivering && u.path.length === 0

/** État de la partie et règles du jeu, sans affichage. */
export class World {
  readonly map: GameMap
  readonly paths: Pathfinder
  readonly units: Unit[] = []
  readonly buildings: Building[] = []
  /** Appelé quand un arbre ou une mine est épuisé. */
  onSourceGone: (source: Source) => void = () => {}
  private sources = new Map<number, Source>()
  private farms = new Map<Source, Team>()
  /** Appelé quand un bâtiment occupe de nouvelles cases. */
  onBuilt: (tiles: Point[]) => void = () => {}
  private stocks: Stock[] = [START_STOCK, START_STOCK]
  private status!: Status
  private listeners = new Set<() => void>()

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
    this.changed()
  }

  private addTownCenter(at: Point, team: Team) {
    for (const t of square(at, TOWN_CENTER_HALF)) this.map.objects[t.y][t.x] = TOWN_CENTER
    this.addBuilding('town', at, team, TOWN_CENTER_HALF, 1)
  }

  private addBuilding(kind: Building['kind'], { x, y }: Point, team: Team, half: number, progress: number) {
    const building: Building = { id: this.buildings.length + 1, kind, team, x, y, half, progress, queue: 0, training: 0 }
    this.buildings.push(building)
    return building
  }

  private addVillager(team: Team, tile: Point, look: Look) {
    this.units.push({
      id: this.units.length + 1, team, look, x: tile.x + 0.5, y: tile.y + 0.5,
      path: [], facing: { x: 1, y: 0 }, walked: 0,
      job: null, site: null, delivering: false, carrying: null, progress: 0,
    })
  }

  // Fonctions fléchées : passées telles quelles à useSyncExternalStore
  getStatus = () => this.status
  onChange = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private changed() {
    this.status = {
      stock: this.stocks[PLAYER],
      population: this.units.filter(u => u.team === PLAYER).length,
      room: this.roomOf(PLAYER),
    }
    this.listeners.forEach(listener => listener())
  }

  /** Nombre de villageois que cette équipe peut loger. */
  private roomOf(team: Team) {
    return this.buildings.filter(b => b.team === team && b.kind !== 'farm' && b.progress >= 1).length * ROOM_PER_BUILDING
  }

  /** Vrai si on peut bâtir ici ; `at` est le centre du bâtiment. */
  canBuildAt(kind: BuildKind, at: Point) {
    const half = BUILD_HALF[kind], tiles = square(at, half)
    if (!tiles.every(t => this.paths.isOpen(t.x, t.y) && this.map.terrain[t.y][t.x] !== BRIDGE
      && this.map.objects[t.y][t.x] === NOTHING)) return false
    if (kind === 'farm') return true // on marche dedans : il ne gêne personne
    // Toujours un passage entre deux bâtiments : personne ne peut être enfermé
    if (square(at, half + 1).some(t => [HOUSE, TOWN_CENTER].includes(this.map.objects[t.y]?.[t.x]))) return false
    const footprint = new Set(tiles.map(tileIndex))
    return !this.units.some(u => footprint.has(tileIndex(u)))
  }

  /** Pose un chantier et y envoie les bâtisseurs. */
  build(kind: BuildKind, at: Point, builders: Unit[], team: Team = PLAYER) {
    if (this.stocks[team].wood < BUILD_COST[kind] || !this.canBuildAt(kind, at)) return null
    const half = BUILD_HALF[kind], tiles = square(at, half)
    for (const t of tiles) this.map.objects[t.y][t.x] = kind === 'farm' ? FARM : HOUSE
    if (kind !== 'farm') this.paths.refresh()
    const building = this.addBuilding(kind, at, team, half, 0)
    this.addStock(team, 'wood', -BUILD_COST[kind])
    this.onBuilt(tiles)
    this.sendToSite(builders, building)
    if (kind !== 'farm') this.repath(builders)
    return building
  }

  /** Envoie des unités travailler sur un chantier. */
  sendToSite(units: Unit[], building: Building) {
    for (const u of units) {
      this.stop(u)
      this.joinSite(u, building)
    }
  }

  private joinSite(u: Unit, building: Building) {
    const taken = this.takenBy(this.units.filter(other => other !== u))
    const spots = this.spotsAround(square(building, building.half))
      .filter(p => this.paths.canReach(u, p))
      .map(p => ({ p, d: Math.hypot(p.x + 0.5 - u.x, p.y + 0.5 - u.y) + (taken.has(tileIndex(p)) ? 1000 : 0) }))
      .sort((a, b) => a.d - b.d)
    if (!spots.length || !this.walkTo(u, spots[0].p)) return false
    u.site = { building, spot: spots[0].p }
    return true
  }

  /** Un nouveau bâtiment peut couper des trajets : les refaire. */
  private repath(except: Unit[]) {
    for (const u of this.units) {
      if (except.includes(u)) continue
      const end = u.path[u.path.length - 1]
      const clear = u.path.every((p, i) => this.paths.clearLine(i ? u.path[i - 1] : u, p))
      const lostSpot = u.job && !this.paths.isOpen(u.job.spot.x, u.job.spot.y)
      if (clear && !lostSpot) continue
      // Oublier l'ancien trajet d'abord : il traverse le bâtiment
      const { job, site } = u
      u.path = []
      u.site = null
      if (u.delivering) this.goDeliver(u)
      else if (site) this.joinSite(u, site.building)
      else if (job) this.findNext(u, job.source)
      else if (end) this.moveUnits([u], end)
    }
  }

  /** Raison pour laquelle on ne peut pas former de villageois, ou null. */
  trainProblem(team: Team = PLAYER) {
    const town = this.buildings.find(b => b.team === team && b.kind === 'town')!
    if (this.units.filter(u => u.team === team).length + town.queue >= this.roomOf(team)) return 'Plus de place : construis une maison.'
    if (this.stocks[team].food < VILLAGER_COST) return 'Il manque de la nourriture : cultive un champ de blé.'
    return town.queue >= TRAIN_QUEUE ? 'File pleine.' : null
  }

  train(town: Building) {
    if (town.kind !== 'town' || this.trainProblem(town.team)) return
    town.queue++
    this.addStock(town.team, 'food', -VILLAGER_COST)
  }

  private updateTraining(town: Building, seconds: number) {
    if (!town.queue) return
    town.training += seconds / TRAIN_SECONDS
    if (town.training < 1) return
    town.training = 0
    town.queue--
    // Le tour du bâtiment reste toujours libre : point de départ sûr
    const door = { x: town.x + town.half, y: town.y + town.half }
    const [tile = door] = this.paths.freeTilesNear(door, 1, door, this.takenBy(this.units))
    this.addVillager(town.team, tile, this.units.length % 2 ? 'female' : 'male')
    this.changed()
  }

  /** Arbre ou mine de cette case, s'il y en a un. */
  sourceAt(x: number, y: number): Source | null {
    const object = this.map.objects[y]?.[x]
    if (object === GOLD || object === STONE || object === FARM) return this.sources.get(tileIndex({ x, y })) ?? null
    if (object !== TREE && object !== PALM) return null
    // Des dizaines de milliers d'arbres : créés seulement quand on s'en sert
    const key = tileIndex({ x, y })
    let tree = this.sources.get(key)
    if (!tree) this.sources.set(key, tree = { kind: 'wood', left: AMOUNTS.wood, tiles: [{ x, y }] })
    return tree
  }

  /** Envoie des unités récolter ; renvoie leurs places de travail. */
  gather(units: Unit[], source: Source) {
    const spots: Point[] = [], left: Unit[] = []
    for (const u of units) {
      this.stop(u)
      if (!this.startJob(u, source.kind, source.tiles[0], source.kind === 'food' ? SEARCH_RADIUS : MAP_SIZE)) {
        left.push(u)
        continue
      }
      // Un seul type de ressource à la fois
      if (u.carrying?.kind !== source.kind) u.carrying = null
      const { spot } = u.job!
      spots.push({ x: spot.x + 0.5, y: spot.y + 0.5 })
    }
    // Plus de place : attendre à côté
    return left.length ? [...spots, ...this.moveUnits(left, source.tiles[0])] : spots
  }

  /** Envoie des unités déposer ce qu'elles portent ; elles reprennent ensuite leur travail. */
  deliver(units: Unit[]) {
    for (const u of units) if (u.carrying) this.goDeliver(u)
  }

  private stop(u: Unit) {
    u.job = null
    u.site = null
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
      if (u.site) taken.add(tileIndex(u.site.spot))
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
        // Un seul paysan par champ, et chacun chez soi
        if (kind === 'food' && !this.isFarmFree(source, u)) continue
        for (const spot of kind === 'food' ? source.tiles : this.spotsAround(source.tiles)) {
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

  private isFarmFree(source: Source, u: Unit) {
    return this.farms.get(source) === u.team && !this.units.some(other => other !== u && other.job?.source === source)
  }

  /** Cases libres qui touchent un groupe de cases. */
  private spotsAround(tiles: Point[]) {
    return tiles.flatMap(t => ring(t, 1)).filter(p => this.paths.isOpen(p.x, p.y))
  }

  private goDeliver(u: Unit) {
    const town = this.buildings.find(b => b.team === u.team && b.kind === 'town')!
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
      // Le paysan change de place dans son champ à chaque retour
      if (u.job?.source.kind === 'food') {
        const { tiles } = u.job.source
        u.job.spot = tiles[Math.floor(u.walked * 7) % tiles.length]
      }
      if (u.job && !(u.job.source.left > 0 && this.walkTo(u, u.job.spot))) this.findNext(u, u.job.source)
      return
    }
    if (u.site) {
      this.buildSite(u, u.site.building, seconds)
      return
    }
    if (!u.job) return
    const { source } = u.job
    if (source.left <= 0) {
      this.findNext(u, source)
      return
    }
    if (source.kind !== 'food') this.face(u, source.tiles)
    u.progress += GATHER_PER_SECOND[source.kind] * seconds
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

  private finish(building: Building) {
    if (building.kind === 'farm') {
      const source: Source = { kind: 'food', left: AMOUNTS.food, tiles: square(building, building.half) }
      this.farms.set(source, building.team)
      for (const tile of source.tiles) this.sources.set(tileIndex(tile), source)
    }
    this.changed()
  }

  private buildSite(u: Unit, building: Building, seconds: number) {
    if (building.progress < 1) {
      this.face(u, square(building, building.half))
      building.progress = Math.min(1, building.progress + seconds / BUILD_SECONDS)
      if (building.progress >= 1) this.finish(building)
      return
    }
    // Terminé : cultiver son champ, aider au chantier voisin, sinon attendre les ordres
    u.site = null
    if (building.kind === 'farm' && this.startJob(u, 'food', { x: Math.floor(building.x), y: Math.floor(building.y) }, 0)) return
    const next = this.buildings
      .filter(b => b.team === u.team && b.progress < 1 && Math.hypot(b.x - u.x, b.y - u.y) < SEARCH_RADIUS)
      .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0]
    if (next) this.joinSite(u, next)
  }

  private face(u: Unit, tiles: Point[]) {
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
    this.changed()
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
    for (const b of this.buildings) this.updateTraining(b, seconds)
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

/** Cases d'un carré centré sur un coin de case. */
function square({ x, y }: Point, half: number) {
  const tiles: Point[] = []
  for (let j = y - half; j < y + half; j++) for (let i = x - half; i < x + half; i++) tiles.push({ x: i, y: j })
  return tiles
}

export const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_SIZE && p.y < MAP_SIZE
