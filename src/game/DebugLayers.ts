import * as Phaser from 'phaser'
import type { GameScene } from './GameScene'
import { toTile, toWorld } from './iso'
import { isWalkable, MAP_SIZE } from './map'
import { CARRY_MAX } from './rules'
import { isBuilding, isFighting, isWorking } from './World'

const LAYER_DEPTH = 1_000_000
// Dans l'ordre des constantes de map.ts
const GROUND_NAMES = ['herbe', 'sable', 'eau', 'chemin', 'pont']
const OBJECT_NAMES = ['', 'arbre', 'palmier', 'rocher', 'montagne', 'falaise', 'or', 'centre-ville', 'pierre', 'maison', 'champ']

export type LayerName = 'grid' | 'blocked' | 'starts' | 'paths'

/** Calques et informations du débogueur (développement seulement). */
export class DebugLayers {
  private scene: GameScene
  private layers: Record<LayerName, Phaser.GameObjects.Graphics>
  private blockedView = ''

  constructor(scene: GameScene) {
    this.scene = scene
    this.layers = { grid: this.createGrid(), blocked: this.layer(), starts: this.createStarts(), paths: this.layer() }
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.redraw, this)
  }

  destroy() {
    this.scene.events?.off(Phaser.Scenes.Events.PRE_RENDER, this.redraw, this)
    Object.values(this.layers).forEach(layer => layer.destroy())
  }

  show(names: LayerName[]) {
    for (const name of Object.keys(this.layers) as LayerName[]) {
      this.layers[name].setVisible(names.includes(name))
    }
  }

  describe() {
    const { map, scenery } = this.scene
    const cam = this.scene.cameras.main
    const pointer = this.scene.input.activePointer
    const world = cam.getWorldPoint(pointer.x, pointer.y)
    const tile = toTile(world.x, world.y)
    const center = toTile(cam.midPoint.x, cam.midPoint.y)
    return [
      `FPS     ${Math.round(this.scene.game.loop.actualFps)}`,
      `Seed    ${map.seed}`,
      `Carte   ${MAP_SIZE} x ${MAP_SIZE} (0 à ${MAP_SIZE - 1})`,
      `Zoom    x${cam.zoom}`,
      `Caméra  ${Math.floor(center.x)}, ${Math.floor(center.y)}`,
      `Sprites ${scenery.spriteCount}`,
      ...this.describeTile(Math.floor(tile.x), Math.floor(tile.y)),
      ...[...this.scene.selection.selected].slice(0, 8).map(u =>
        `Unité ${u.id} ${u.path.length ? 'marche' : isWorking(u) ? 'récolte' : isBuilding(u) ? 'bâtit' : isFighting(u) ? 'combat' : 'attend'} ${
          Math.floor(u.x)}, ${Math.floor(u.y)}${u.carrying ? ` (${u.carrying.amount}/${CARRY_MAX})` : ''}`),
    ].join('\n')
  }

  private redraw() {
    this.drawBlocked()
    this.drawPaths()
  }

  private drawPaths() {
    const g = this.layers.paths
    if (!g.visible) return
    g.clear().lineStyle(1.5, 0xffe27a, 0.9).fillStyle(0xff7a2a)
    for (const u of this.scene.world.units) {
      let from = toWorld(u.x, u.y)
      for (const point of u.path) {
        const to = toWorld(point.x, point.y)
        g.lineBetween(from.x, from.y, to.x, to.y).fillCircle(to.x, to.y, 2.5)
        from = to
      }
    }
  }

  private layer() {
    return this.scene.add.graphics().setDepth(LAYER_DEPTH).setVisible(false)
  }

  private describeTile(x: number, y: number) {
    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return ['Case    hors carte', '', '']
    const left = this.scene.world.sourceAt(x, y)?.left
    const object = OBJECT_NAMES[this.scene.map.objects[y][x]]
    return [
      `Case    ${x}, ${y}`,
      `Sol     ${GROUND_NAMES[this.scene.map.terrain[y][x]]}${object && ` + ${object}`}${left === undefined ? '' : ` (reste ${left})`}`,
      `Passage ${isWalkable(this.scene.map, x, y) ? 'libre' : 'bloqué'}`,
    ]
  }

  private createGrid() {
    const g = this.layer().lineStyle(1, 0x000000, 0.25)
    for (let i = 0; i <= MAP_SIZE; i++) {
      for (const [a, b] of [
        [toWorld(i, 0), toWorld(i, MAP_SIZE)],
        [toWorld(0, i), toWorld(MAP_SIZE, i)],
      ]) g.lineBetween(a.x, a.y, b.x, b.y)
    }
    return g
  }

  private fillTile(g: Phaser.GameObjects.Graphics, x: number, y: number) {
    g.fillPoints([toWorld(x, y), toWorld(x + 1, y), toWorld(x + 1, y + 1), toWorld(x, y + 1)]
      .map(p => new Phaser.Math.Vector2(p.x, p.y)), true)
  }

  /** Seulement les cases à l'écran : la carte en compte plus de 100 000. */
  private drawBlocked() {
    if (!this.layers.blocked.visible) return
    const view = this.scene.cameras.main.worldView
    const key = `${view.x},${view.y},${view.width},${this.scene.world.paths.version}`
    if (key === this.blockedView) return
    this.blockedView = key
    const g = this.layers.blocked.clear().fillStyle(0xff2020, 0.4)
    const y0 = toTile(view.right, view.y).y, y1 = toTile(view.x, view.bottom).y
    const x0 = toTile(view.x, view.y).x, x1 = toTile(view.right, view.bottom).x
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(MAP_SIZE - 1, y1); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(MAP_SIZE - 1, x1); x++) {
        const p = toWorld(x + 0.5, y + 0.5)
        if (p.x < view.x - 16 || p.x > view.right + 16 || p.y < view.y - 8 || p.y > view.bottom + 8) continue
        if (!isWalkable(this.scene.map, x, y)) this.fillTile(g, x, y)
      }
    }
  }

  private createStarts() {
    const g = this.layer()
    this.scene.map.starts.forEach((s, i) => {
      g.fillStyle(i === 0 ? 0x2060ff : 0xff2020, 0.8)
      this.fillTile(g, s.x, s.y)
    })
    return g
  }
}
