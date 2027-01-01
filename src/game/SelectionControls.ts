import * as Phaser from 'phaser'
import { toTile, toWorld } from './iso'
import type { UnitViews } from './UnitViews'
import type { BuildingViews } from './BuildingViews'
import { ACCEPTS, BUILDINGS, type BuildKind } from './rules'
import type { CameraControls } from './CameraControls'
import { isTouch } from './config'
import { Highlight } from './Highlight'
import { BUILDING_NAMES, SOURCE_NAMES, UNIT_NAMES } from './labels'
import type { Scenery } from './Scenery'
import { ENEMY, inMap, PLAYER, type Building, type Unit, type World } from './World'

const DRAG_START = 10 // pixels écran avant de tracer un rectangle
const TOP = 900_000
const RESOURCE_HEIGHT = 48 // pixels

const SELECT_COLOR = 0xf4ffd8, ACTION_COLOR = 0xffd75a, ENEMY_COLOR = 0xff5040

/** Ce que l'interface affiche de la sélection. */
interface SelectionState { villagers: number; soldiers: number; building: Building | null; placing: BuildKind | null; boxing: boolean }

/**
 * Clic gauche : choisir une unité, tracer un rectangle, ou déplacer la
 * sélection si on clique sur le sol. Clic droit : déplacer. Échap : désélectionner.
 * Clic sur un ennemi : attaquer.
 * B : bâtir une maison. C : un champ. K : une caserne. L : un camp de bois.
 * M : un camp de mine. T : un marché. Suppr : annuler le chantier. V ou S : former une unité.
 */
export class SelectionControls {
  readonly selected = new Set<Unit>()
  building: Building | null = null
  private placing: BuildKind | null = null
  private state: SelectionState = { villagers: 0, soldiers: 0, building: null, placing: null, boxing: false }
  private listeners = new Set<() => void>()
  private scene: Phaser.Scene
  private world: World
  private views: UnitViews
  private buildings: BuildingViews
  private box: Phaser.GameObjects.Graphics
  /** Départ du rectangle, en pixels du monde : il suit la carte si elle défile. */
  private from: Phaser.Math.Vector2 | null = null
  private dragging = false
  private highlight: Highlight
  private scenery: Scenery
  private camera: CameraControls
  /** Au doigt : chantier proposé, à toucher pour confirmer. */
  private proposed: { x: number; y: number } | null = null
  private hover = ''
  private hoverListeners = new Set<() => void>()

  constructor(scene: Phaser.Scene, world: World, views: UnitViews, buildings: BuildingViews, scenery: Scenery, camera: CameraControls) {
    this.scene = scene
    this.world = world
    this.views = views
    this.buildings = buildings
    this.scenery = scenery
    this.camera = camera
    this.highlight = new Highlight(scene)
    this.box = scene.add.graphics().setDepth(TOP)
    scene.input.mouse?.disableContextMenu()

    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.wasTouch) {
        // Un deuxième doigt annule : on zoome
        this.from = scene.input.pointer1.isDown && scene.input.pointer2.isDown ? null : this.worldPoint(p)
        this.dragging = false
        if (!this.from) this.box.clear()
        return
      }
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
      this.cancel()
    })
    keyboard.on('keydown-B', () => this.startPlacing('house'))
    keyboard.on('keydown-C', () => this.startPlacing('farm'))
    keyboard.on('keydown-K', () => this.startPlacing('barracks'))
    keyboard.on('keydown-L', () => this.startPlacing('lumberCamp'))
    keyboard.on('keydown-M', () => this.startPlacing('miningCamp'))
    keyboard.on('keydown-T', () => this.startPlacing('market'))
    keyboard.on('keydown-DELETE', () => this.sites().forEach(this.cancelBuild))
    keyboard.on('keydown-BACKSPACE', () => this.sites().forEach(this.cancelBuild))
    const train = () => { if (this.building) world.train(this.building) }
    keyboard.on('keydown-V', train)
    keyboard.on('keydown-S', train)
  }

  // Fonctions fléchées : passées telles quelles à React
  getState = () => this.state
  onChange = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Texte à montrer près du curseur, vide s'il n'y a rien. */
  getHover = () => this.hover
  onHover = (listener: () => void) => {
    this.hoverListeners.add(listener)
    return () => { this.hoverListeners.delete(listener) }
  }

  private changed() {
    this.state = { villagers: this.villagers().length, soldiers: this.selected.size - this.villagers().length, building: this.building, placing: this.placing, boxing: this.camera.boxing }
    this.listeners.forEach(listener => listener())
  }

  private select(units: Unit[], building: Building | null = null) {
    this.selected.clear()
    units.forEach(u => this.selected.add(u))
    this.building = building
    this.changed()
  }

  /** Échap, ou la croix au doigt : abandonner la pose, sinon tout désélectionner. */
  cancel = () => {
    if (this.placing) this.stopPlacing()
    else this.select([])
  }

  /** Au doigt : le prochain glissé trace un rectangle de sélection. */
  toggleBox = () => {
    this.camera.boxing = !this.camera.boxing
    this.changed()
  }

  /** Choisir où les villageois sélectionnés vont bâtir. */
  startPlacing = (kind: BuildKind) => {
    if (!this.villagers().length || this.world.missing(BUILDINGS[kind].cost).length) return
    this.placing = kind
    const { midPoint } = this.scene.cameras.main
    this.proposed = isTouch() ? this.siteAt(midPoint, kind) : null
    this.changed()
  }

  /** Chantiers de la sélection : celui qu'on a choisi, ou ceux de ses bâtisseurs. */
  sites() {
    if (this.building) return this.building.progress < 1 ? [this.building] : []
    return [...new Set([...this.selected].flatMap(u => u.site && u.site.building.progress < 1 ? [u.site.building] : []))]
  }

  cancelBuild = (building: Building) => {
    this.world.cancelBuild(building)
    if (this.building === building) this.building = null
    this.changed()
  }

  private stopPlacing() {
    this.placing = null
    this.proposed = null
    this.buildings.showGhost(null)
    this.changed()
  }

  /** Centre du futur bâtiment : un coin de case, ou un milieu si son côté est impair. */
  private siteAt(point: Phaser.Math.Vector2, kind: BuildKind) {
    const tile = toTile(point.x, point.y)
    const shift = BUILDINGS[kind].half % 1
    return { x: Math.round(tile.x - shift) + shift, y: Math.round(tile.y - shift) + shift }
  }

  private build(p: Phaser.Input.Pointer) {
    const kind = this.placing!
    if (this.world.build(kind, this.siteAt(this.worldPoint(p), kind), this.villagers())) this.stopPlacing()
  }

  /** Au doigt : un premier contact place l'aperçu, toucher l'aperçu le construit. */
  private tapSite(p: Phaser.Input.Pointer) {
    const kind = this.placing!, point = this.worldPoint(p), tile = toTile(point.x, point.y), at = this.proposed
    const reach = BUILDINGS[kind].half + 0.5
    if (!at || Math.max(Math.abs(tile.x - at.x), Math.abs(tile.y - at.y)) > reach) this.proposed = this.siteAt(point, kind)
    else if (this.world.build(kind, at, this.villagers())) this.stopPlacing()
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
    if (p.wasTouch && !this.camera.boxing) {
      const slid = p.getDistance() > DRAG_START
      if (slid || this.placing) {
        this.from = null
        if (!slid) this.tapSite(p)
        return
      }
    }
    this.trackDrag(p)
    const area = this.area(p)
    const point = this.worldPoint(p)
    const one = this.views.unitAt(point.x, point.y, PLAYER)
    const units = this.dragging ? this.views.unitsIn(area, PLAYER) : one ? [one] : []
    // Maj : ajouter à la sélection, ou retirer une unité déjà choisie
    const add = (p.event as MouseEvent).shiftKey
    const building = this.dragging || one ? null : this.buildings.buildingAt(point.x, point.y, PLAYER)
    const useful = building && this.isUseful(building)
    // Clic simple sur le sol : la sélection s'y rend (pratique au pavé tactile)
    const moving = !this.dragging && !one
    if (building && !useful) this.select([], building)
    else if (moving && !add) this.order(point)
    else if (!add) this.select([])
    if (add && !this.dragging && one && this.selected.has(one)) this.selected.delete(one)
    else units.forEach(u => this.selected.add(u))
    if (units.length) this.building = null
    if (this.dragging) this.camera.boxing = false
    this.changed()
    this.from = null
    this.dragging = false
    this.box.clear()
  }

  /** Vrai si un clic y envoie la sélection, au lieu de choisir le bâtiment. */
  private isUseful(building: Building) {
    return building.progress < 1 || building.kind === 'farm' ? this.villagers().length > 0 : this.loadedFor(building).length > 0
  }

  private villagers() {
    return [...this.selected].filter(u => u.kind === 'villager')
  }

  /** Villageois choisis qui portent quelque chose à déposer dans ce bâtiment. */
  private loadedFor({ kind }: Building) {
    return [...this.selected].filter(u => u.carrying?.amount && ACCEPTS[kind]?.includes(u.carrying.kind))
  }

  private order(point: Phaser.Math.Vector2) {
    const target = toTile(point.x, point.y)
    if (!this.selected.size || !inMap(target)) return
    const units = [...this.selected]
    const enemy = this.views.unitAt(point.x, point.y, ENEMY) ?? this.buildings.buildingAt(point.x, point.y, ENEMY)
    if (enemy) {
      this.world.attack(units, enemy)
      this.showMarker(enemy, 0xff5040)
      return
    }
    // Les villageois travaillent ; les soldats sélectionnés avec eux les accompagnent
    const villagers = this.villagers(), soldiers = units.filter(u => u.kind === 'soldier')
    const building = this.buildings.buildingAt(point.x, point.y, PLAYER)
    if (building && building.progress < 1 && villagers.length) {
      this.world.sendToSite(villagers, building)
      if (soldiers.length) this.world.moveUnits(soldiers, target)
      this.showMarker(target)
      return
    }
    const resource = building?.kind === 'farm' ? this.world.sourceAt(Math.floor(building.x), Math.floor(building.y))
      : building ? null : this.resourceAt(point)
    // Clic sur un dépôt : ceux qui portent quelque chose vont le déposer
    const loaded = building ? this.loadedFor(building) : []
    if (loaded.length) {
      this.world.deliver(loaded)
      this.showMarker(target)
      return
    }
    const working = resource && villagers.length > 0
    const arrivals = working ? this.world.gather(villagers, resource) : this.world.moveUnits(units, target)
    if (working && soldiers.length) this.world.moveUnits(soldiers, target)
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
  private showMarker(tile: { x: number; y: number }, color = 0xffe27a) {
    const p = toWorld(tile.x, tile.y)
    const marker = this.scene.add.graphics({ x: p.x, y: p.y }).setDepth(TOP)
    marker.lineStyle(3, 0x1c3016).strokeEllipse(0, 0, 28, 14).lineStyle(1.5, color).strokeEllipse(0, 0, 28, 14)
    this.scene.tweens.add({
      targets: marker, scale: 0.3, alpha: 0.2, duration: 450, onComplete: () => marker.destroy(),
    })
  }

  /** Montre ce que le clic va toucher : même ordre de priorité que `finish` et `order`. */
  private updateHover(overMap: boolean) {
    const p = this.scene.input.activePointer
    const active = overMap && !this.placing && !this.dragging && !p.middleButtonDown()
    const [text, cursor] = (active && this.hoverAt(this.worldPoint(p))) || ['', '']
    if (!text) {
      const point = this.worldPoint(p)
      const tile = active && this.selected.size ? toTile(point.x, point.y) : null
      if (tile && inMap(tile)) this.highlight.tile({ x: Math.floor(tile.x), y: Math.floor(tile.y) })
      else this.highlight.hide()
    }
    const { style } = this.scene.game.canvas
    if (style.cursor !== cursor) style.cursor = cursor
    if (text === this.hover) return
    this.hover = text
    this.hoverListeners.forEach(listener => listener())
  }

  /** Entoure l'objet sous ce point ; renvoie son étiquette et le curseur, ou null. */
  private hoverAt({ x, y }: Phaser.Math.Vector2): [text: string, cursor: string] | null {
    const mark = (image: Phaser.GameObjects.Image | undefined, color: number, front = false) => {
      if (image) this.highlight.outline(image, color, front)
      else this.highlight.hide()
    }
    const one = this.views.unitAt(x, y, PLAYER)
    if (one) {
      mark(this.views.imageOf(one), SELECT_COLOR, true)
      return [UNIT_NAMES[one.kind], 'pointer']
    }
    const building = this.buildings.buildingAt(x, y, PLAYER)
    if (building && !this.isUseful(building)) {
      mark(this.buildings.imageOf(building), SELECT_COLOR)
      return [BUILDING_NAMES[building.kind], 'pointer']
    }
    const attack = this.selected.size > 0
    const enemy = this.views.unitAt(x, y, ENEMY), camp = enemy ? null : this.buildings.buildingAt(x, y, ENEMY)
    if (enemy || camp) {
      mark(enemy ? this.views.imageOf(enemy) : this.buildings.imageOf(camp!), ENEMY_COLOR, enemy !== null)
      const name = `${enemy ? UNIT_NAMES[enemy.kind] : BUILDING_NAMES[camp!.kind]} (ennemi)`
      return [attack ? `Attaquer : ${name}` : name, attack ? 'crosshair' : '']
    }
    if (building) {
      mark(this.buildings.imageOf(building), ACTION_COLOR)
      const action = building.progress < 1 ? 'Construire' : building.kind === 'farm' ? 'Cultiver' : 'Déposer'
      return [`${action} : ${BUILDING_NAMES[building.kind]}`, 'pointer']
    }
    const source = this.resourceAt(new Phaser.Math.Vector2(x, y))
    if (!source) return null
    const working = this.villagers().length > 0
    // La dernière case d'une ressource porte son dessin
    mark(this.scenery.imageAt(source.tiles[source.tiles.length - 1]), working ? ACTION_COLOR : SELECT_COLOR, source.kind === 'wood')
    const name = `${SOURCE_NAMES[source.kind]} (reste ${source.left})`
    if (!working) return [name, '']
    return [`${source.kind === 'wood' ? 'Couper' : 'Miner'} : ${name}`, 'pointer']
  }

  private trackDrag(p: Phaser.Input.Pointer) {
    const area = this.area(p)
    if (Math.max(area.width, area.height) * this.scene.cameras.main.zoom > DRAG_START) this.dragging = true
  }

  update(overMap: boolean) {
    this.updateHover(overMap)
    // Oublier les morts et les bâtiments détruits
    const dead = [...this.selected].filter(u => u.hp <= 0)
    if (dead.length || (this.building && this.building.hp <= 0)) {
      dead.forEach(u => this.selected.delete(u))
      if (this.building && this.building.hp <= 0) this.building = null
      this.changed()
    }
    if (this.placing) {
      const at = this.proposed ?? this.siteAt(this.worldPoint(this.scene.input.activePointer), this.placing)
      this.buildings.showGhost(at, this.placing, this.world.canBuildAt(this.placing, at))
    }
    const p = this.scene.input.activePointer
    if (!this.from || (p.wasTouch && !this.camera.boxing)) return
    const { zoom } = this.scene.cameras.main
    this.trackDrag(p)
    const area = this.area(p)
    this.box.clear()
    if (!this.dragging) return
    this.box.fillStyle(0xf4ffd8, 0.12).fillRectShape(area)
      .lineStyle(2 / zoom, 0xf4ffd8, 0.9).strokeRectShape(area)
  }
}
