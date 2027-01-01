import {
  BRIDGE, FARM, GOLD, HOUSE, MAP_SIZE, mineTiles, NOTHING, PALM, STONE, TOWN_CENTER, TREE, type GameMap, type Point,
} from './map'
import { Pathfinder, tileIndex } from './pathfinding'
import {
  ACCEPTS, AMOUNTS, BUILDINGS, CARRY_MAX, ENEMY_GUARDS, GATHER_PER_SECOND, SEARCH_RADIUS, sourceStage, START_STOCK,
  TRADE, TRAIN_QUEUE, TRAINS, UNITS,
  type BuildingKind, type BuildKind, type Cost, type Resource, type Stock, type UnitKind,
} from './rules'
import type { Look } from './sprites'

export const PLAYER = 0
export const ENEMY = 1
export type Team = typeof PLAYER | typeof ENEMY

const START_LOOKS: Look[] = ['male', 'female', 'male', 'female', 'male']
const REACH = 1.6 // cases : portée d'une arme, diagonale comprise
const CAMP_RADIUS = 10 // cases : récolte autour d'un camp terminé
const THINK_SECONDS = 0.5 // délai entre deux recherches de cible ou de chemin
const GUARD_RADIUS = 14 // cases : un garde ennemi ne poursuit pas plus loin

/** Un arbre (une case), une mine (quatre cases) ou un champ ; la dernière case porte le dessin. */
export interface Source { kind: Resource; left: number; tiles: Point[] }

/** Travail en cours : la ressource, et la case d'où l'unité la récolte. */
export interface Job { source: Source; spot: Point }

export interface Unit {
  id: number
  team: Team
  kind: UnitKind
  look: Look
  hp: number
  /** Cible attaquée ; `chasing` : secondes avant de recalculer le trajet. */
  target: Unit | Building | null
  chasing: number
  /** Secondes avant le prochain coup. */
  cooldown: number
  /** Garde : revient ici quand il n'a plus de cible. */
  post: Point | null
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
  kind: BuildingKind
  team: Team
  x: number
  y: number
  half: number
  hp: number
  /** Chantier : de 0 à 1 (terminé). */
  progress: number
  /** Unités en attente, et avancement du premier (0 à 1). */
  queue: number
  training: number
}

/** Ce que l'interface affiche ; un nouvel objet à chaque changement. */
export interface Status { stock: Stock; population: number; room: number; winner: Team | null }

/** Vrai si l'unité est en train de miner ou de couper. */
export const isWorking = (u: Unit) => u.job !== null && !u.site && !u.delivering && u.path.length === 0

export const isBuilding = (u: Unit) => u.site !== null && !u.delivering && u.path.length === 0

/** Vrai si l'unité est au contact de sa cible. */
export const isFighting = (u: Unit) => u.target !== null && u.path.length === 0 && inReach(u, u.target)

const isUnit = (target: Unit | Building): target is Unit => 'path' in target

function inReach(u: Unit, target: Unit | Building) {
  if (isUnit(target)) return Math.hypot(target.x - u.x, target.y - u.y) <= REACH
  return Math.max(Math.abs(target.x - u.x), Math.abs(target.y - u.y)) <= target.half + 1
}

/** État de la partie et règles du jeu, sans affichage. */
export class World {
  readonly map: GameMap
  readonly paths: Pathfinder
  readonly units: Unit[] = []
  readonly buildings: Building[] = []
  /** Appelé quand une ressource entamée change d'aspect. */
  onSourceWorn: (source: Source) => void = () => {}
  /** Appelé quand un arbre ou une mine est épuisé. */
  onSourceGone: (source: Source) => void = () => {}
  private sources = new Map<number, Source>()
  private farms = new Map<Source, Team>()
  /** Appelé quand un bâtiment occupe de nouvelles cases. */
  onBuilt: (tiles: Point[]) => void = () => {}
  /** Appelé quand un bâtiment est détruit. */
  onDestroyed: (building: Building) => void = () => {}
  /** Équipe gagnante, ou null tant que la partie continue. */
  winner: Team | null = null
  private nextId = 1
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
      const door = { x: s.x + BUILDINGS.town.half + 1, y: s.y + BUILDINGS.town.half + 1 }
      this.paths.freeTilesNear(door, START_LOOKS.length, door)
        .forEach((tile, i) => this.addUnit(team as Team, 'villager', tile, START_LOOKS[i]))
      if (team !== ENEMY) return
      // Quelques gardes protègent le camp ennemi
      this.paths.freeTilesNear(door, ENEMY_GUARDS, door, this.takenBy(this.units))
        .forEach(tile => { this.addUnit(ENEMY, 'soldier', tile, 'soldier').post = tile })
    })
    this.changed()
  }

  private addTownCenter(at: Point, team: Team) {
    for (const t of square(at, BUILDINGS.town.half)) this.map.objects[t.y][t.x] = TOWN_CENTER
    this.addBuilding('town', at, team, 1)
  }

  private addBuilding(kind: BuildingKind, { x, y }: Point, team: Team, progress: number) {
    const { half, hp } = BUILDINGS[kind]
    const building: Building = { id: this.nextId++, kind, team, x, y, half, hp, progress, queue: 0, training: 0 }
    this.buildings.push(building)
    return building
  }

  private addUnit(team: Team, kind: UnitKind, tile: Point, look: Look) {
    const unit: Unit = {
      id: this.nextId++, team, kind, look, hp: UNITS[kind].hp, target: null, chasing: 0, cooldown: 0, post: null,
      x: tile.x + 0.5, y: tile.y + 0.5,
      path: [], facing: { x: 1, y: 0 }, walked: 0,
      job: null, site: null, delivering: false, carrying: null, progress: 0,
    }
    this.units.push(unit)
    return unit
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
      winner: this.winner,
    }
    this.listeners.forEach(listener => listener())
  }

  /** Nombre d'unités que cette équipe peut loger. */
  private roomOf(team: Team) {
    return this.buildings.reduce((sum, b) => sum + (b.team === team && b.progress >= 1 ? BUILDINGS[b.kind].room : 0), 0)
  }

  /** Ressources qui manquent à cette équipe pour payer. */
  missing(cost: Cost, team: Team = PLAYER) {
    return (Object.keys(cost) as Resource[]).filter(kind => this.stocks[team][kind] < cost[kind]!)
  }

  private pay(team: Team, cost: Cost) {
    for (const kind of Object.keys(cost) as Resource[]) this.addStock(team, kind, -cost[kind]!)
  }

  /** Vrai si on peut bâtir ici ; `at` est le centre du bâtiment. */
  canBuildAt(kind: BuildKind, at: Point) {
    const { half } = BUILDINGS[kind], tiles = square(at, half)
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
    const { cost, half } = BUILDINGS[kind]
    if (this.missing(cost, team).length || !this.canBuildAt(kind, at)) return null
    const tiles = square(at, half)
    for (const t of tiles) this.map.objects[t.y][t.x] = kind === 'farm' ? FARM : HOUSE
    if (kind !== 'farm') this.paths.refresh()
    const building = this.addBuilding(kind, at, team, 0)
    this.pay(team, cost)
    this.onBuilt(tiles)
    this.sendToSite(builders, building)
    if (kind !== 'farm') this.repath(builders)
    return building
  }

  /** Ce que coûte un échange : la ressource pour vendre, de l'or pour acheter. */
  tradeCost = (kind: Resource, buying: boolean): Cost => buying ? { gold: TRADE.buy } : { [kind]: TRADE.lot }

  /** Échange un lot contre de l'or, dans un marché terminé. */
  trade(market: Building, kind: Resource, buying: boolean) {
    const cost = this.tradeCost(kind, buying)
    const open = market.kind === 'market' && market.progress >= 1 && market.hp > 0
    if (!open || kind === 'gold' || this.missing(cost, market.team).length) return
    this.pay(market.team, cost)
    if (buying) this.addStock(market.team, kind, TRADE.lot)
    else this.addStock(market.team, 'gold', TRADE.sell)
  }

  /** Remboursement d'un chantier annulé : la part pas encore bâtie. */
  refund({ kind, progress }: Building): Cost {
    const { cost } = BUILDINGS[kind]
    return Object.fromEntries((Object.keys(cost) as Resource[]).map(r => [r, Math.round(cost[r]! * (1 - progress))]))
  }

  cancelBuild(building: Building) {
    if (building.progress >= 1 || !this.buildings.includes(building)) return
    const refund = this.refund(building)
    this.removeBuilding(building)
    for (const kind of Object.keys(refund) as Resource[]) this.addStock(building.team, kind, refund[kind]!)
  }

  private removeBuilding(b: Building) {
    this.buildings.splice(this.buildings.indexOf(b), 1)
    for (const t of square(b, b.half)) this.map.objects[t.y][t.x] = NOTHING
    this.paths.refresh()
    for (const u of this.units) {
      if (u.site?.building === b) this.stop(u)
      // Le dépôt a peut-être disparu : en chercher un autre
      if (u.delivering && u.hp > 0 && b.kind !== 'town') this.goDeliver(u)
    }
    this.onDestroyed(b)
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
      const end = u.path[u.path.length - 1], { target } = u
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
      else if (target) this.setTarget(u, target)
      else if (end) this.moveUnits([u], end)
    }
  }

  /** Raison pour laquelle ce bâtiment ne peut rien former, ou null. */
  trainProblem({ kind, team, queue, progress }: Building) {
    const unit = TRAINS[kind]
    if (!unit || progress < 1) return 'Chantier en cours.'
    const waiting = this.buildings.reduce((sum, b) => sum + (b.team === team ? b.queue : 0), 0)
    if (this.units.filter(u => u.team === team).length + waiting >= this.roomOf(team)) return 'Plus de place : construis une maison.'
    const [missing] = this.missing(UNITS[unit].cost, team)
    if (missing === 'food') return 'Il manque de la nourriture : cultive un champ de blé.'
    if (missing) return "Il manque de l'or : envoie des villageois à la mine."
    return queue >= TRAIN_QUEUE ? 'File pleine.' : null
  }

  train(building: Building) {
    if (this.trainProblem(building)) return
    building.queue++
    this.pay(building.team, UNITS[TRAINS[building.kind]!].cost)
  }

  private updateTraining(b: Building, seconds: number) {
    const kind = TRAINS[b.kind]
    if (!b.queue || !kind) return
    b.training += seconds / UNITS[kind].seconds
    if (b.training < 1) return
    b.training = 0
    b.queue--
    // Le tour du bâtiment reste toujours libre : point de départ sûr
    const door = { x: b.x + b.half, y: b.y + b.half }
    const [tile = door] = this.paths.freeTilesNear(door, 1, door, this.takenBy(this.units))
    this.addUnit(b.team, kind, tile, kind === 'soldier' ? 'soldier' : this.nextId % 2 ? 'female' : 'male')
    this.changed()
  }

  /** Envoie des unités attaquer une unité ou un bâtiment ennemi. */
  attack(units: Unit[], target: Unit | Building) {
    for (const u of units) {
      this.stop(u)
      this.setTarget(u, target)
    }
  }

  private setTarget(u: Unit, target: Unit | Building) {
    u.target = target
    u.chasing = 0
  }

  /** Combat d'une unité qui a une cible. */
  private fight(u: Unit, target: Unit | Building, seconds: number) {
    const lost = target.hp <= 0
      || (u.post && Math.hypot(u.x - u.post.x, u.y - u.post.y) > GUARD_RADIUS)
    if (lost) {
      u.target = null
      u.path = []
      u.chasing = 0
      const next = target.hp <= 0 ? this.enemyNear(u) : null
      if (next) this.setTarget(u, next)
      else if (u.post) this.walkTo(u, u.post)
      return
    }
    if (!u.path.length && inReach(u, target)) {
      const x = target.x - u.x, y = target.y - u.y, length = Math.hypot(x, y)
      if (length > 1e-6) u.facing = { x: x / length, y: y / length }
      if (u.cooldown > 0) return
      u.cooldown = UNITS[u.kind].period
      this.hit(target, u)
      return
    }
    u.chasing -= seconds
    if (u.chasing > 0) return
    u.chasing = THINK_SECONDS
    // Garder son trajet tant qu'il mène au contact : chacun a sa case autour de la cible
    if (u.path.length && inReach({ ...u, ...u.path[u.path.length - 1] }, target)) return
    const taken = this.takenBy(this.units.filter(other => other !== u && other !== target))
    const tiles = isUnit(target) ? ring({ x: Math.floor(target.x), y: Math.floor(target.y) }, 1)
      .filter(p => this.paths.isOpen(p.x, p.y)) : this.spotsAround(square(target, target.half))
    const [best] = tiles.filter(p => !taken.has(tileIndex(p)) && this.paths.canReach(u, p))
      .sort((a, b) => Math.hypot(a.x + 0.5 - u.x, a.y + 0.5 - u.y) - Math.hypot(b.x + 0.5 - u.x, b.y + 0.5 - u.y))
    if (best) this.walkTo(u, best)
    else if (!u.path.length) {
      // Cible entourée : s'approcher et attendre une place
      const near = isUnit(target) ? target : { x: target.x, y: target.y + target.half }
      if (Math.hypot(near.x - u.x, near.y - u.y) < 5) return
      const [tile] = this.paths.freeTilesNear(near, 1, u, taken)
      if (tile) this.walkTo(u, tile)
    }
  }

  /** Soldat au repos : attaque ce qui entre dans son champ de vision. */
  private watch(u: Unit, seconds: number) {
    u.chasing -= seconds
    if (u.chasing > 0) return
    u.chasing = THINK_SECONDS
    const enemy = this.enemyNear(u)
    if (enemy) this.setTarget(u, enemy)
  }

  private hit(target: Unit | Building, by: Unit) {
    target.hp -= UNITS[by.kind].damage
    // Un soldat attaqué au repos riposte
    if (isUnit(target) && target.kind === 'soldier' && !target.target && !target.path.length) this.setTarget(target, by)
  }

  /** Ennemi le plus proche à portée de vue. */
  private enemyNear(u: Unit) {
    let best: Unit | null = null, bestDistance = UNITS[u.kind].sight
    for (const other of this.units) {
      if (other.team === u.team || other.hp <= 0) continue
      const distance = Math.hypot(other.x - u.x, other.y - u.y)
      if (distance > bestDistance) continue
      best = other
      bestDistance = distance
    }
    return best
  }

  /** Retire les morts et les bâtiments détruits. */
  private removeDead() {
    let lost = false
    for (let i = this.units.length - 1; i >= 0; i--) if (this.units[i].hp <= 0) {
      this.units.splice(i, 1)
      lost = true
    }
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      const b = this.buildings[i]
      if (b.hp > 0) continue
      this.removeBuilding(b)
      if (b.kind === 'town') this.winner = b.team === PLAYER ? ENEMY : PLAYER
      lost = true
    }
    if (lost) this.changed()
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
    u.target = null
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

  /** Rapporte sa charge au dépôt accessible le plus proche. */
  private goDeliver(u: Unit) {
    const kind = u.carrying!.kind
    const depots = this.buildings.filter(b => b.team === u.team && b.progress >= 1 && ACCEPTS[b.kind]?.includes(kind))
    const taken = this.takenBy(this.units.filter(other => other !== u))
    const doors = depots.flatMap(b => ring({ x: b.x - 0.5, y: b.y - 0.5 }, b.half + 0.5))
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
    const stage = sourceStage(source.kind, source.left)
    u.progress += GATHER_PER_SECOND[source.kind] * seconds
    u.carrying ??= { kind: source.kind, amount: 0 }
    while (u.progress >= 1 && u.carrying.amount < CARRY_MAX && source.left > 0) {
      u.progress--
      u.carrying.amount++
      source.left--
    }
    if (source.left <= 0) this.removeSource(source)
    else if (sourceStage(source.kind, source.left) !== stage) this.onSourceWorn(source)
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
      building.progress = Math.min(1, building.progress + seconds / BUILDINGS[building.kind].seconds)
      if (building.progress >= 1) this.finish(building)
      return
    }
    // Terminé : cultiver son champ, aider au chantier voisin, sinon attendre les ordres
    u.site = null
    if (building.kind === 'farm' && this.startJob(u, 'food', { x: Math.floor(building.x), y: Math.floor(building.y) }, 0)) return
    const next = this.buildings
      .filter(b => b.team === u.team && b.progress < 1 && Math.hypot(b.x - u.x, b.y - u.y) < SEARCH_RADIUS)
      .sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0]
    if (next && this.joinSite(u, next)) return
    // Un camp sert tout de suite : récolter autour
    const camp = building.kind === 'lumberCamp' || building.kind === 'miningCamp'
    const near = { x: Math.floor(building.x), y: Math.floor(building.y) }
    if (camp) ACCEPTS[building.kind]!.some(kind => {
      const found = this.startJob(u, kind, near, CAMP_RADIUS)
      if (found && u.carrying?.kind !== kind) u.carrying = null
      return found
    })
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
    if (this.winner !== null) return
    for (const b of this.buildings) this.updateTraining(b, seconds)
    for (const u of this.units) {
      if (u.hp <= 0) continue // tué pendant cette image
      u.cooldown = Math.max(0, u.cooldown - seconds)
      let left = UNITS[u.kind].speed * seconds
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
      if (u.target) this.fight(u, u.target, seconds)
      else if (!u.path.length && u.kind === 'soldier') this.watch(u, seconds)
      else if (!u.path.length) this.work(u, seconds)
    }
    if (this.units.some(u => u.hp <= 0) || this.buildings.some(b => b.hp <= 0)) this.removeDead()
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
