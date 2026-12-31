import * as Phaser from 'phaser'
import { toTile, toWorld } from './iso'
import type { Point } from './map'
import { BUILD_STAGES, SHEET } from './sprites'
import { BUILD_HALF, PLAYER, type Building, type BuildKind, type World } from './World'

const HOUSE_SCALE = 2 / 3 // le socle dessiné couvre alors exactement 2 x 2 cases
const HOUSE_MARGIN = 8 // pixels vides sous le dessin
const FARM_DEPTH = -0.8 // au sol, sous les unités et leurs cercles
const TOP = 900_000

/** Affiche les bâtiments, l'avancement des chantiers et l'aperçu avant de construire. */
export class BuildingViews {
  private scene: Phaser.Scene
  private world: World
  private sprites = new Map<Building, Phaser.GameObjects.Image>()
  private outline: Phaser.GameObjects.Graphics
  private bars: Phaser.GameObjects.Graphics
  private ghost: Phaser.GameObjects.Image
  private ghostGround: Phaser.GameObjects.Graphics

  constructor(scene: Phaser.Scene, world: World) {
    this.scene = scene
    this.world = world
    this.outline = scene.add.graphics().setDepth(-0.5)
    this.bars = scene.add.graphics().setDepth(TOP)
    this.ghostGround = scene.add.graphics().setDepth(TOP)
    this.ghost = scene.add.image(0, 0, SHEET, this.frameOf('house', PLAYER, 1))
      .setDepth(TOP).setAlpha(0.65).setVisible(false)
  }

  private frameOf(kind: BuildKind, team: number, progress: number) {
    const stage = progress >= 1 ? BUILD_STAGES - 1 : Math.floor(progress * (BUILD_STAGES - 1))
    return kind === 'house' ? `house${team}-${stage}` : `farm-${stage}`
  }

  private place(image: Phaser.GameObjects.Image, kind: BuildKind, at: Point) {
    const half = BUILD_HALF[kind], front = toWorld(at.x + half, at.y + half)
    const scale = kind === 'house' ? HOUSE_SCALE : 1
    return image.setOrigin(0.5, 1).setScale(scale)
      .setPosition(front.x, front.y + (kind === 'house' ? HOUSE_MARGIN * HOUSE_SCALE : 0))
  }

  private create(b: Building) {
    const p = toWorld(b.x, b.y)
    const image = this.scene.add.image(p.x, p.y + 36, SHEET, `town${b.team}`).setOrigin(0.5, 1)
      .setDepth(b.kind === 'farm' ? FARM_DEPTH : p.y)
    if (b.kind !== 'town') this.place(image, b.kind, b)
    this.sprites.set(b, image)
    return image
  }

  /** Coins d'un carré de cases, à l'écran. */
  private diamond({ x, y }: Point, half: number) {
    return [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]]
      .map(([i, j]) => { const p = toWorld(i, j); return new Phaser.Math.Vector2(p.x, p.y) })
  }

  update(selected: Building | null) {
    this.bars.clear()
    this.outline.clear()
    for (const b of this.world.buildings) {
      const image = this.sprites.get(b) ?? this.create(b)
      if (b.kind !== 'town') image.setFrame(this.frameOf(b.kind, b.team, b.progress))
      if (b.progress < 1) {
        const p = toWorld(b.x, b.y)
        this.bars.fillStyle(0x17120d).fillRect(p.x - 17, p.y - 58, 34, 5)
          .fillStyle(0x7ed957).fillRect(p.x - 16, p.y - 57, 32 * b.progress, 3)
      }
    }
    if (!selected) return
    const points = this.diamond(selected, selected.half + 0.25)
    this.outline.lineStyle(3, 0x1c3016, 0.7).strokePoints(points, true, true)
      .lineStyle(1.5, 0xf4ffd8).strokePoints(points, true, true)
  }

  /** Aperçu d'un bâtiment à cet endroit : vert si on peut y bâtir, rouge sinon. */
  showGhost(at: Point | null, kind: BuildKind = 'house', allowed = false) {
    this.ghostGround.clear()
    this.ghost.setVisible(at !== null)
    if (!at) return
    this.place(this.ghost, kind, at).setFrame(this.frameOf(kind, PLAYER, 1)).setTint(allowed ? 0xffffff : 0xff7060)
    this.ghostGround.fillStyle(allowed ? 0x7ed957 : 0xff3020, 0.35).fillPoints(this.diamond(at, BUILD_HALF[kind]), true)
  }

  /** Bâtiment dessiné sous ce point, le plus en avant d'abord. */
  buildingAt(x: number, y: number, team: number) {
    let best: Building | null = null, farm: Building | null = null
    const tile = toTile(x, y)
    for (const b of this.world.buildings) {
      if (b.kind === 'farm') {
        // À plat : ce qui est dessiné dessus passe avant
        const inside = Math.max(Math.abs(tile.x - b.x), Math.abs(tile.y - b.y)) < b.half
        if (b.team === team && inside) farm = b
        continue
      }
      const p = toWorld(b.x, b.y)
      const width = b.half * 28, height = b.kind === 'town' ? 70 : 42
      if (b.team !== team || Math.abs(x - p.x) > width) continue
      if (y < p.y - height || y > p.y + b.half * 17 - Math.abs(x - p.x) / 2) continue
      if (!best || p.y > toWorld(best.x, best.y).y) best = b
    }
    return best ?? farm
  }
}
