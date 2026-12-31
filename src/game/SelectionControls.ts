import * as Phaser from 'phaser'
import { toTile, toWorld } from './iso'
import type { UnitViews } from './UnitViews'
import { inMap, PLAYER, type Unit, type World } from './World'

const DRAG_START = 10 // pixels écran avant de tracer un rectangle
const TOP = 900_000
const RESOURCE_HEIGHT = 32 // pixels

/**
 * Clic gauche : choisir une unité, tracer un rectangle, ou déplacer la
 * sélection si on clique sur le sol. Clic droit : déplacer. Échap : désélectionner.
 */
export class SelectionControls {
  readonly selected = new Set<Unit>()
  private scene: Phaser.Scene
  private world: World
  private views: UnitViews
  private box: Phaser.GameObjects.Graphics
  /** Départ du rectangle, en pixels du monde : il suit la carte si elle défile. */
  private from: Phaser.Math.Vector2 | null = null
  private dragging = false

  constructor(scene: Phaser.Scene, world: World, views: UnitViews) {
    this.scene = scene
    this.world = world
    this.views = views
    this.box = scene.add.graphics().setDepth(TOP)
    scene.input.mouse?.disableContextMenu()

    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      // Sur Mac, Ctrl + clic équivaut au clic droit
      const order = p.button === 2 || (p.button === 0 && p.event.ctrlKey)
      if (order) this.order(this.worldPoint(p))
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
    scene.input.keyboard!.on('keydown-ESC', () => this.selected.clear())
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
    // Clic simple sur le sol : la sélection s'y rend (pratique au pavé tactile)
    const moving = !this.dragging && !one
    if (moving && !add) this.order(point)
    else if (!add) this.selected.clear()
    if (add && !this.dragging && one && this.selected.has(one)) this.selected.delete(one)
    else units.forEach(u => this.selected.add(u))
    this.from = null
    this.dragging = false
    this.box.clear()
  }

  private order(point: Phaser.Math.Vector2) {
    const target = toTile(point.x, point.y)
    if (!this.selected.size || !inMap(target)) return
    const units = [...this.selected]
    const resource = this.resourceAt(point)
    // Clic sur son centre-ville : ceux qui portent quelque chose vont le déposer
    const loaded = !resource && this.views.isOnBuilding(point.x, point.y, PLAYER)
      ? units.filter(u => u.carrying?.amount) : []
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
      if (source) return source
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
