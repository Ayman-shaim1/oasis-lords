import type * as Phaser from 'phaser'
import { toWorld } from './iso'
import { ART_SCALE, SHEET, VIEWS, WALK_FRAMES } from './sprites'
import type { Unit, World } from './World'

const STEPS_PER_TILE = 2.8 // images de marche par case parcourue
// Au repos : respiration, et un clignement des yeux de temps en temps
const REST = [0, 1, 3, 1, 0, 1, 3, 1, 0, 2]
const REST_MS = 280

/** Vue à dessiner selon la direction à l'écran, par secteurs de 45 degrés. */
function viewOf({ facing }: Unit) {
  // La projection écrase la hauteur de moitié
  const across = Math.abs(facing.x - facing.y) * 2, down = facing.x + facing.y
  const angle = Math.atan2(down, across) // de +90° (vers le bas) à -90° (vers le haut)
  return VIEWS[Math.round((Math.PI / 2 - angle) / (Math.PI / 4))]
}

/** Affiche les bâtiments et les unités, et le cercle des unités choisies. */
export class UnitViews {
  private scene: Phaser.Scene
  private world: World
  private sprites = new Map<Unit, Phaser.GameObjects.Image>()
  private rings: Phaser.GameObjects.Graphics

  constructor(scene: Phaser.Scene, world: World) {
    this.scene = scene
    this.world = world
    this.rings = scene.add.graphics().setDepth(-0.5)
    for (const b of world.buildings) {
      const p = toWorld(b.x, b.y)
      // La base du dessin est le coin avant du bâtiment, 32 pixels sous son centre
      scene.add.image(p.x, p.y + 36, SHEET, `town${b.team}`).setOrigin(0.5, 1).setDepth(p.y)
    }
    for (const u of world.units) {
      this.sprites.set(u, scene.add.image(0, 0, SHEET, 'villager0-front0').setOrigin(0.5, 1).setScale(ART_SCALE))
    }
  }

  private frameOf(u: Unit) {
    const walking = u.path.length > 0
    const step = Math.floor(u.walked * STEPS_PER_TILE + u.id * 1.3) % WALK_FRAMES
    const woman = u.look === 'farmer-woman'
    // Les hommes marchent tous avec la même planche ; l'outil apparaît à l'arrêt
    if (!walking && !woman && u.look !== 'villager') return `${u.look}${u.team}-0`
    const view = viewOf(u)
    const tick = Math.floor(this.scene.time.now / REST_MS) + u.id * 4
    return `${woman ? 'woman' : 'villager'}${u.team}-${view}${walking ? 4 + step : REST[tick % REST.length]}`
  }

  update(selected: ReadonlySet<Unit>) {
    this.rings.clear()
    for (const u of this.world.units) {
      const sprite = this.sprites.get(u)!
      const p = toWorld(u.x, u.y)
      sprite.setFrame(this.frameOf(u)).setFlipX(u.facing.x - u.facing.y < 0)
        .setPosition(p.x, p.y + 3).setDepth(p.y)
      if (selected.has(u)) {
        this.rings.lineStyle(3, 0x1c3016, 0.7).strokeEllipse(p.x, p.y + 1, 26, 13)
          .lineStyle(1.5, 0xf4ffd8).strokeEllipse(p.x, p.y + 1, 25, 12)
      }
    }
  }

  /** Unité dessinée sous ce point (en pixels du monde), la plus en avant d'abord. */
  unitAt(x: number, y: number, team: number) {
    let best: Unit | null = null
    for (const u of this.world.units) {
      const p = toWorld(u.x, u.y)
      if (u.team !== team || Math.abs(x - p.x) > 12 || y > p.y + 8 || y < p.y - 32) continue
      if (!best || p.y > toWorld(best.x, best.y).y) best = u
    }
    return best
  }

  unitsIn(area: Phaser.Geom.Rectangle, team: number) {
    return this.world.units.filter(u => {
      const p = toWorld(u.x, u.y)
      return u.team === team && p.x > area.x - 6 && p.x < area.right + 6
        && p.y > area.y && p.y - 28 < area.bottom
    })
  }
}
