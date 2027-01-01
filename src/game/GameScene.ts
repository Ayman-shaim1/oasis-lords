import * as Phaser from 'phaser'
import { BuildingViews } from './BuildingViews'
import { CameraControls } from './CameraControls'
import { toWorld } from './iso'
import { generateMap, MAP_SIZE, type GameMap } from './map'
import { sourceStage } from './rules'
import { Scenery } from './Scenery'
import { SelectionControls } from './SelectionControls'
import { createSprites, loadArt, SHEET } from './sprites'
import { UnitViews } from './UnitViews'
import { PLAYER, World, type Source } from './World'

const MAX_STEP = 0.1 // secondes : évite un bond après une pause de l'onglet

export class GameScene extends Phaser.Scene {
  map!: GameMap
  world!: World
  scenery!: Scenery
  camera!: CameraControls
  selection!: SelectionControls
  private views!: UnitViews
  private buildings!: BuildingViews
  private onReady: (scene: GameScene) => void

  constructor(onReady: (scene: GameScene) => void) {
    super('game')
    this.onReady = onReady
  }

  preload() {
    loadArt(this)
  }

  create() {
    // ?seed=123 dans l'adresse permet de rejouer la même carte
    const param = new URLSearchParams(location.search).get('seed')
    const seed = param !== null && Number.isFinite(Number(param))
      ? Number(param)
      : Math.floor(Math.random() * 1_000_000)
    this.map = generateMap(seed)
    console.info(`Carte : seed=${seed}`)
    this.world = new World(this.map)

    createSprites(this)
    this.scenery = new Scenery(this, this.map)
    // La dernière case d'une ressource porte son dessin
    const drawn = ({ tiles }: Source) => tiles[tiles.length - 1]
    this.world.onSourceWorn = source => this.scenery.wear(drawn(source), sourceStage(source.kind, source.left))
    this.world.onSourceGone = source => this.scenery.exhaust(drawn(source))
    this.world.onBuilt = tiles => tiles.forEach(tile => this.scenery.remove(tile))
    this.drawLandmarks()
    this.drawBorder()
    this.views = new UnitViews(this, this.world)
    this.views.onStrike = u => this.scenery.strike(drawn(u.job!.source), toWorld(u.x, u.y))
    this.buildings = new BuildingViews(this, this.world)
    this.camera = new CameraControls(this)
    this.selection = new SelectionControls(this, this.world, this.views, this.buildings, this.scenery, this.camera)
    this.goHome()
    this.input.keyboard!.on('keydown-H', () => this.goHome())

    this.events.on(Phaser.Scenes.Events.PRE_RENDER, () => this.scenery.update(this.cameras.main.worldView))
    this.onReady(this)
  }

  /** Centre la caméra sur le camp du joueur. */
  private goHome() {
    const home = toWorld(this.map.starts[PLAYER].x, this.map.starts[PLAYER].y)
    this.cameras.main.centerOn(home.x, home.y)
  }

  private drawLandmarks() {
    for (const b of this.map.bridges) {
      const p = toWorld(b.x, b.y)
      this.add.image(p.x, p.y, SHEET, 'bridge').setDepth(-1)
    }
    const falls = toWorld(this.map.waterfall.x, this.map.waterfall.y)
    this.add.sprite(falls.x, falls.y + 8, SHEET, 'waterfall0').setOrigin(0.5, 1)
      .setDepth(falls.y - 14).play('waterfall')
  }

  /** Limite de la carte : cadre en bois autour du losange. */
  private drawBorder() {
    const corners = [[0, 0], [MAP_SIZE, 0], [MAP_SIZE, MAP_SIZE], [0, MAP_SIZE]]
      .map(([x, y]) => { const p = toWorld(x, y); return new Phaser.Math.Vector2(p.x, p.y) })
    this.add.graphics().setDepth(-20)
      .fillStyle(0x7f9b3b).fillPoints(corners, true) // visible le temps de peindre le sol
      .lineStyle(6, 0x2b1c10).strokePoints(corners, true, true)
      .lineStyle(3, 0x8a5a32).strokePoints(corners, true, true)
  }

  update(_time: number, delta: number) {
    this.camera.update(delta)
    this.world.update(Math.min(delta / 1000, MAX_STEP))
    this.selection.update(this.camera.overMap)
    this.views.update(this.selection.selected)
    this.buildings.update(this.selection.building)
  }
}
