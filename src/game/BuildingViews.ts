import * as Phaser from 'phaser'
import { toTile, toWorld } from './iso'
import type { Point } from './map'
import { BUILD_STAGES, SHEET } from './sprites'
import { BUILDINGS, type BuildingKind, type BuildKind } from './rules'
import { drawBar } from './UnitViews'
import { PLAYER, type Building, type World } from './World'

// Échelle : le socle dessiné couvre exactement ses cases. Marge : pixels vides dessous.
// `tall` : hauteur au-dessus du centre, pour les clics et la barre de vie.
const DRAWN: Record<BuildingKind, { scale: number; margin: number; tall: number }> = {
  town: { scale: 0.5, margin: 2, tall: 120 }, house: { scale: 2 / 3, margin: 8, tall: 46 },
  farm: { scale: 1, margin: 0, tall: 46 }, barracks: { scale: 0.5, margin: 2, tall: 74 },
  market: { scale: 0.5, margin: 2, tall: 74 },
  lumberCamp: { scale: 0.5, margin: 2, tall: 48 }, miningCamp: { scale: 0.5, margin: 2, tall: 48 },
}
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

  private frameOf(kind: BuildingKind, team: number, progress: number) {
    const stage = progress >= 1 ? BUILD_STAGES - 1 : Math.floor(progress * (BUILD_STAGES - 1))
    return kind === 'farm' ? `farm-${stage}` : `${kind}${team}-${stage}`
  }

  private place(image: Phaser.GameObjects.Image, kind: BuildingKind, at: Point) {
    const { half } = BUILDINGS[kind], { scale, margin } = DRAWN[kind]
    const front = toWorld(at.x + half, at.y + half)
    return image.setOrigin(0.5, 1).setScale(scale).setPosition(front.x, front.y + margin * scale)
  }

  private create(b: Building) {
    const p = toWorld(b.x, b.y)
    const image = this.scene.add.image(0, 0, SHEET, this.frameOf(b.kind, b.team, b.progress))
      .setDepth(b.kind === 'farm' ? FARM_DEPTH : p.y)
    this.place(image, b.kind, b)
    this.sprites.set(b, image)
    return image
  }

  private dropDestroyed() {
    for (const [b, image] of this.sprites) {
      if (this.world.buildings.includes(b)) continue
      this.sprites.delete(b)
      this.scene.tweens.add({
        targets: image, scaleY: 0.1, alpha: 0, duration: 900, ease: 'Quad.easeIn', onComplete: () => image.destroy(),
      })
    }
  }

  /** Coins d'un carré de cases, à l'écran. */
  private diamond({ x, y }: Point, half: number) {
    return [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]]
      .map(([i, j]) => { const p = toWorld(i, j); return new Phaser.Math.Vector2(p.x, p.y) })
  }

  update(selected: Building | null) {
    this.bars.clear()
    this.outline.clear()
    if (this.sprites.size > this.world.buildings.length) this.dropDestroyed()
    for (const b of this.world.buildings) {
      const image = this.sprites.get(b) ?? this.create(b)
      image.setFrame(this.frameOf(b.kind, b.team, b.progress))
      if (b.progress < 1) {
        const p = toWorld(b.x, b.y)
        this.bars.fillStyle(0x17120d).fillRect(p.x - 17, p.y - 58, 34, 5)
          .fillStyle(0x7ed957).fillRect(p.x - 16, p.y - 57, 32 * b.progress, 3)
      }
      const { hp } = BUILDINGS[b.kind]
      if (b.hp < hp) {
        const p = toWorld(b.x, b.y)
        drawBar(this.bars, p.x, p.y - DRAWN[b.kind].tall - 8, 44, b.hp / hp)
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
    this.ghostGround.fillStyle(allowed ? 0x7ed957 : 0xff3020, 0.35).fillPoints(this.diamond(at, BUILDINGS[kind].half), true)
  }

  imageOf = (b: Building) => this.sprites.get(b)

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
      const width = b.half * 28
      if (b.team !== team || Math.abs(x - p.x) > width) continue
      if (y < p.y - DRAWN[b.kind].tall || y > p.y + b.half * 17 - Math.abs(x - p.x) / 2) continue
      if (!best || p.y > toWorld(best.x, best.y).y) best = b
    }
    return best ?? farm
  }
}
