import * as Phaser from 'phaser'
import { MAX_ZOOM, MIN_ZOOM, START_ZOOM } from './config'
import { toWorld, WORLD_H, WORLD_W } from './iso'
import { generateMap, MAP_SIZE, type GameMap } from './map'
import { Scenery } from './Scenery'
import { createSprites, SHEET } from './sprites'

const CAMERA_SPEED = 700 // pixels écran par seconde

export class GameScene extends Phaser.Scene {
  map!: GameMap
  scenery!: Scenery
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys
  private wheel = 0
  private zoomListeners = new Set<() => void>()
  private onReady: (scene: GameScene) => void

  constructor(onReady: (scene: GameScene) => void) {
    super('game')
    this.onReady = onReady
  }

  // Lecture du zoom par React (useSyncExternalStore)
  getZoom = () => this.cameras.main?.zoom ?? START_ZOOM
  onZoomChange = (listener: () => void) => {
    this.zoomListeners.add(listener)
    return () => { this.zoomListeners.delete(listener) }
  }

  create() {
    // ?seed=123 dans l'adresse permet de rejouer la même carte
    const param = new URLSearchParams(location.search).get('seed')
    const seed = param !== null && Number.isFinite(Number(param))
      ? Number(param)
      : Math.floor(Math.random() * 1_000_000)
    this.map = generateMap(seed)
    console.info(`Carte : seed=${seed}`)

    createSprites(this)
    this.scenery = new Scenery(this, this.map)
    this.drawLandmarks()
    this.drawBorder()
    this.setupCamera()

    this.events.on(Phaser.Scenes.Events.PRE_RENDER, () => this.scenery.update(this.cameras.main.worldView))
    this.onReady(this)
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

  private setupCamera() {
    const cam = this.cameras.main
    cam.setZoom(START_ZOOM).centerOn(WORLD_W / 2, WORLD_H / 2)

    this.cursors = this.input.keyboard!.createCursorKeys()
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return
      this.moveCamera((p.prevPosition.x - p.x) / cam.zoom, (p.prevPosition.y - p.y) / cam.zoom)
    })
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.wheel += dy
      if (Math.abs(this.wheel) < 80) return
      this.changeZoom(-Math.sign(this.wheel))
      this.wheel = 0
    })
  }

  changeZoom(step: number) {
    // Zoom entier pour garder des pixels nets
    const cam = this.cameras.main
    cam.setZoom(Phaser.Math.Clamp(cam.zoom + step, MIN_ZOOM, MAX_ZOOM))
    this.zoomListeners.forEach(listener => listener())
  }

  private moveCamera(dx: number, dy: number) {
    const cam = this.cameras.main
    // Le centre de l'écran reste toujours à l'intérieur du losange
    let x = cam.scrollX + cam.width / 2 + dx - WORLD_W / 2
    let y = cam.scrollY + cam.height / 2 + dy - WORLD_H / 2
    const outside = Math.abs(x) / (WORLD_W / 2) + Math.abs(y) / (WORLD_H / 2)
    if (outside > 1) {
      x /= outside
      y /= outside
    }
    cam.centerOn(x + WORLD_W / 2, y + WORLD_H / 2)
  }

  update(_time: number, delta: number) {
    const { left, right, up, down } = this.cursors
    const step = (CAMERA_SPEED * delta) / 1000 / this.cameras.main.zoom
    const dx = Number(right.isDown) - Number(left.isDown)
    const dy = Number(down.isDown) - Number(up.isDown)
    if (dx || dy) this.moveCamera(dx * step, dy * step)
  }
}
