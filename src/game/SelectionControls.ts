import * as Phaser from 'phaser'
import { toTile, toWorld } from './iso'
import type { UnitViews } from './UnitViews'
import type { BuildingViews } from './BuildingViews'
import { BUILD_COST, BUILD_HALF, inMap, PLAYER, type Building, type BuildKind, type Unit, type World } from './World'

const DRAG_START = 10 // pixels écran avant de tracer un rectangle
const TOP = 900_000
const RESOURCE_HEIGHT = 32 // pixels

/** Ce que l'interface affiche de la sélection. */
interface SelectionState { units: number; building: Building | null; placing: BuildKind | null }

/**
 * Clic gauche : choisir une unité, tracer un rectangle, ou déplacer la
 * sélection si on clique sur le sol. Clic droit : déplacer. Échap : désélectionner.
 * B : bâtir une maison. C : un champ. V : former un villageois au centre-ville choisi.
 */
export class SelectionControls {
  readonly selected = new Set<Unit>()
  building: Building | null = null
  private placing: BuildKind | null = null
  private state: SelectionState = { units: 0, building: null, placing: null }
  private listeners = new Set<() => void>()
  private scene: Phaser.Scene
  private world: World
  private views: UnitViews
  private buildings: BuildingViews
  private box: Phaser.GameObjects.Graphics
  /** Départ du rectangle, en pixels du monde : il suit la carte si elle défile. */
  private from: Phaser.Math.Vector2 | null = null
  private dragging = false

  constructor(scene: Phaser.Scene, world: World, views: UnitViews, buildings: BuildingViews) {
    this.scene = scene
    this.world = world
    this.views = views
    this.buildings = buildings
    this.box = scene.add.graphics().setDepth(TOP)
    scene.input.mouse?.disableContextMenu()

    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      // Sur Mac, Ctrl + clic équivaut au clic droit
      const order = p.button === 2 || (p.button === 0 && p.event.ctrlKey)
      if (this.placing) {
        if (order) this.stopPlacing()
        else if (p.button === 0) this.build(p)
      } else if (order) this.order(this.worldPoint(p))
      else if (p.button === 0) {
        this.from = this.worldPoint(p)
        this.dragging = false
      }
    })
    const release = (p: Phaser.Input.Pointer) => {
      if (p.button === 0 && this.from) this.finish(p)
    }
    scene.input.on('pointerup', release)
    scene.input.on('pointerupoutside', release)
    const keyboard = scene.input.keyboard!
    keyboard.on('keydown-ESC', () => {
      if (this.placing) this.stopPlacing()
      else this.select([])
    })
    keyboard.on('keydown-B', () => this.startPlacing('house'))
    keyboard.on('keydown-C', () => this.startPlacing('farm'))
    keyboard.on('keydown-V', () => { if (this.building) world.train(this.building) })
  }

  // Fonctions fléchées : passées telles quelles à React
  getState = () => this.state
  onChange = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private changed() {
    this.state = { units: this.selected.size, building: this.building, placing: this.placing }
    this.listeners.forEach(listener => listener())
  }

  private select(units: Unit[], building: Building | null = null) {
    this.selected.clear()
    units.forEach(u => this.selected.add(u))
    this.building = building
    this.changed()
  }

  /** Choisir où les villageois sélectionnés vont bâtir. */
  startPlacing = (kind: BuildKind) => {
    if (!this.selected.size || this.world.getStatus().stock.wood < BUILD_COST[kind]) return
    this.placing = kind
    this.changed()
  }

  private stopPlacing() {
    this.placing = null
    this.buildings.showGhost(null)
    this.changed()
  }

  /** Centre du futur bâtiment : un coin de case, ou un milieu si son côté est impair. */
  private siteAt(p: Phaser.Input.Pointer, kind: BuildKind) {
    const point = this.worldPoint(p), tile = toTile(point.x, point.y)
    const shift = BUILD_HALF[kind] % 1
    return { x: Math.round(tile.x - shift) + shift, y: Math.round(tile.y - shift) + shift }
  }

  private build(p: Phaser.Input.Pointer) {
    const kind = this.placing!
    if (this.world.build(kind, this.siteAt(p, kind), [...this.selected])) this.stopPlacing()
  }

  private worldPoint(p: Phaser.Input.Pointer) {
    return this.scene.cameras.main.getWorldPoint(p.x, p.y)
  }

  private area(p: Phaser.Input.Pointer) {
    const from = this.from!, to = this.worldPoint(p)
    return new Phaser.Geom.Rectangle(
      Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(to.x - from.x), Math.abs(to.y - from.y))
  }

  private finish(p: Phaser.Input.Pointer) {
    this.trackDrag(p)
    const area = this.area(p)
    const point = this.worldPoint(p)
    const one = this.views.unitAt(point.x, point.y, PLAYER)
    const units = this.dragging ? this.views.unitsIn(area, PLAYER) : one ? [one] : []
    // Maj : ajouter à la sélection, ou retirer une unité déjà choisie
    const add = (p.event as MouseEvent).shiftKey
    const building = this.dragging || one ? null : this.buildings.buildingAt(point.x, point.y, PLAYER)
    const useful = building && (building.progress < 1 || building.kind === 'farm' ? this.selected.size > 0 : this.loadedUnits().length > 0)
    // Clic simple sur le sol : la sélection s'y rend (pratique au pavé tactile)
    const moving = !this.dragging && !one
    if (building && !useful) this.select([], building)
    else if (moving && !add) this.order(point)
    else if (!add) this.select([])
    if (add && !this.dragging && one && this.selected.has(one)) this.selected.delete(one)
    else units.forEach(u => this.selected.add(u))
    if (units.length) this.building = null
    this.changed()
    this.from = null
    this.dragging = false
    this.box.clear()
  }

  private loadedUnits() {
    return [...this.selected].filter(u => u.carrying?.amount)
  }

  private order(point: Phaser.Math.Vector2) {
    const target = toTile(point.x, point.y)
    if (!this.selected.size || !inMap(target)) return
    const units = [...this.selected]
    const building = this.buildings.buildingAt(point.x, point.y, PLAYER)
    if (building && building.progress < 1) {
      this.world.sendToSite(units, building)
      this.showMarker(target)
      return
    }
    const resource = building?.kind === 'farm' ? this.world.sourceAt(Math.floor(building.x), Math.floor(building.y))
      : building ? null : this.resourceAt(point)
    // Clic sur son centre-ville : ceux qui portent quelque chose vont le déposer
    const loaded = building?.kind === 'town' ? this.loadedUnits() : []
    if (loaded.length) {
      this.world.deliver(loaded)
      this.showMarker(target)
      return
    }
    const arrivals = resource ? this.world.gather(units, resource) : this.world.moveUnits(units, target)
    if (arrivals.length) this.showMarker(arrivals[0])
  }

  /** Ressource dessinée sous ce point : le dessin monte au-dessus de sa case. */
  private resourceAt(point: Phaser.Math.Vector2) {
    for (let below = 0; below <= RESOURCE_HEIGHT; below += 8) {
      const t = toTile(point.x, point.y + below)
      const x = Math.floor(t.x), y = Math.floor(t.y)
      const source = this.world.sourceAt(x, y)
      if (source && source.kind !== 'food') return source
    }
    return null
  }

  /** Cercle qui se referme à l'endroit de l'ordre. */
  private showMarker(tile: { x: number; y: number }) {
    const p = toWorld(tile.x, tile.y)
    const marker = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(TOP)
    marker.lineStyle(3, 0x1c3016).strokeEllipse(0, 0, 28, 14).lineStyle(1.5, 0xffe27a).strokeEllipse(0, 0, 28, 14)
    this.scene.tweens.add({
      targets: marker, scale: 0.3, alpha: 0.2, duration: 450, onComplete: () => marker.destroy(),
    })
  }

  private trackDrag(p: Phaser.Input.Pointer) {
    const area = this.area(p)
    if (Math.max(area.width, area.height) * this.scene.cameras.main.zoom > DRAG_START) this.dragging = true
  }

  update() {
    if (this.placing) {
      const at = this.siteAt(this.scene.input.activePointer, this.placing)
      this.buildings.showGhost(at, this.placing, this.world.canBuildAt(this.placing, at))
    }
    if (!this.from) return
    const p = this.scene.input.activePointer
    const { zoom } = this.scene.cameras.main
    this.trackDrag(p)
    const area = this.area(p)
    this.box.clear()
    if (!this.dragging) return
    this.box.fillStyle(0xf4ffd8, 0.12).fillRectShape(area)
      .lineStyle(2 / zoom, 0xf4ffd8, 0.9).strokeRectShape(area)
  }
}
