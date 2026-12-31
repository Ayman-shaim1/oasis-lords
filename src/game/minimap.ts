import type { GameScene } from './GameScene'
import { WORLD_H, WORLD_W } from './iso'
import {
  BOULDER, BRIDGE, CLIFF, CRAG, FARM, GOLD, MAP_SIZE, PALM, ROAD, SAND, STONE, TREE, WATER,
} from './map'
import { PLAYER } from './World'

const BASE_MS = 1500 // le fond change peu : arbres coupés, champs
const rgb = (hex: number) => 0xff000000 | ((hex & 0xff) << 16) | (hex & 0xff00) | (hex >> 16)
const GRASS_COLOR = rgb(0x7c9a3e)
const GROUND: Record<number, number> = {
  [SAND]: rgb(0xd3ab68), [WATER]: rgb(0x2f93a0), [ROAD]: rgb(0xc09a5c), [BRIDGE]: rgb(0x8a5a32),
}
const OBJECTS: Record<number, number> = {
  [TREE]: rgb(0x2c5a22), [PALM]: rgb(0x3f7a2a), [BOULDER]: rgb(0x8d8792), [CRAG]: rgb(0x77707e),
  [CLIFF]: rgb(0xa8674a), [GOLD]: rgb(0xffd42e), [STONE]: rgb(0xd8d4e0), [FARM]: rgb(0xe8b840),
}
const TEAM_COLORS = ['#3d7bff', '#ff3b2e']

/** Dessine la carte entière en petit, avec la même projection que le jeu. */
export class Minimap {
  private scene: GameScene
  private base = document.createElement('canvas')
  private paintedAt = -Infinity

  constructor(scene: GameScene) {
    this.scene = scene
    this.base.width = this.base.height = MAP_SIZE
  }

  private paintBase() {
    const { terrain, objects } = this.scene.map
    const context = this.base.getContext('2d')!
    const image = context.createImageData(MAP_SIZE, MAP_SIZE)
    const pixels = new Int32Array(image.data.buffer)
    for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) {
      pixels[y * MAP_SIZE + x] = OBJECTS[objects[y][x]] ?? GROUND[terrain[y][x]] ?? GRASS_COLOR
    }
    context.putImageData(image, 0, 0)
  }

  draw(canvas: HTMLCanvasElement) {
    const now = performance.now()
    if (now - this.paintedAt > BASE_MS) {
      this.paintBase()
      this.paintedAt = now
    }
    const { width: w, height: h } = canvas, context = canvas.getContext('2d')!
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, w, h)
    // Une case (x, y) devient un point du losange
    const a = w / 2 / MAP_SIZE, b = h / 2 / MAP_SIZE
    context.setTransform(a, b, -a, b, w / 2, 0)
    context.drawImage(this.base, 0, 0)

    const { units, buildings } = this.scene.world
    for (const { team, kind, x, y, half } of buildings) {
      if (kind === 'farm') continue
      const size = Math.max(half * 2, kind === 'town' ? 10 : 6)
      context.fillStyle = '#17120d'
      context.fillRect(x - size / 2 - 1.5, y - size / 2 - 1.5, size + 3, size + 3)
      context.fillStyle = TEAM_COLORS[team]
      context.fillRect(x - size / 2, y - size / 2, size, size)
    }
    context.setTransform(1, 0, 0, 1, 0, 0)
    // Le joueur en dernier : toujours visible
    for (const u of [...units].sort((p, q) => Number(p.team === PLAYER) - Number(q.team === PLAYER))) {
      const x = w / 2 + (u.x - u.y) * a, y = (u.x + u.y) * b
      context.fillStyle = '#17120d'
      context.fillRect(x - 3, y - 3, 6, 6)
      context.fillStyle = TEAM_COLORS[u.team]
      context.fillRect(x - 2, y - 2, 4, 4)
    }
    const view = this.scene.cameras.main.worldView
    context.strokeStyle = '#ffffff'
    context.lineWidth = 2
    context.strokeRect(view.x / WORLD_W * w, view.y / WORLD_H * h, view.width / WORLD_W * w, view.height / WORLD_H * h)
  }

  /** Déplace la caméra ; `x` et `y` vont de 0 à 1 dans la mini-carte. */
  goTo(x: number, y: number) {
    this.scene.camera.lookAt(x * WORLD_W, y * WORLD_H)
  }
}
