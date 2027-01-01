import type * as Phaser from 'phaser'
import { toWorld } from './iso'
import { ART_SCALE, deathFrame, FOOT, POSES, SHEET, unitFrame, type Action } from './sprites'
import { UNITS, type Resource } from './rules'
import { isBuilding, isFighting, isWorking, type Unit, type World } from './World'

const STEPS_PER_TILE = 2.8 // images de marche par case parcourue
// Au repos : respiration, et un clignement des yeux de temps en temps
const REST = [0, 1, 3, 1, 0, 1, 3, 1, 0, 2]
const REST_MS = 280
// Un coup d'outil : durée (ms) de chaque image, lente à lever, rapide à frapper
const HIT_MS = [300, 90, 260, 170]
const DEATH_MS = 170 // par image
const CONTACT = 2 // image où l'outil touche
const HIT_TOTAL = HIT_MS.reduce((a, b) => a + b)

const WORK: Record<Resource, Action> = { wood: 'chop', gold: 'mine', stone: 'mine', food: 'farm' }
const CARRY: Record<Resource, Action> = {
  wood: 'carry_wood', gold: 'carry_gold', stone: 'carry_stone', food: 'carry_wheat',
}

/** Vue à dessiner selon la direction à l'écran, par secteurs de 45 degrés. */
function viewOf({ facing }: Unit) {
  // La projection écrase la hauteur de moitié
  const across = Math.abs(facing.x - facing.y) * 2, down = facing.x + facing.y
  const angle = Math.atan2(down, across) // de +90° (vers le bas) à -90° (vers le haut)
  return Math.round((Math.PI / 2 - angle) / (Math.PI / 4))
}

/** Pose du coup d'outil à cet instant. */
function hitPose(time: number) {
  let left = time % HIT_TOTAL
  return HIT_MS.findIndex(ms => (left -= ms) < 0)
}

/** Barre de vie : verte, puis orange, puis rouge. */
export function drawBar(g: Phaser.GameObjects.Graphics, x: number, y: number, width: number, value: number) {
  const color = value > 0.6 ? 0x7ed957 : value > 0.3 ? 0xf0a93c : 0xe0452f
  g.fillStyle(0x17120d).fillRect(x - width / 2 - 1, y - 1, width + 2, 4)
    .fillStyle(color).fillRect(x - width / 2, y, width * Math.max(0, value), 2)
}

/** Affiche les unités et le cercle des unités choisies. */
export class UnitViews {
  private scene: Phaser.Scene
  private world: World
  private sprites = new Map<Unit, Phaser.GameObjects.Image>()
  private rings: Phaser.GameObjects.Graphics
  private bars: Phaser.GameObjects.Graphics
  private striking = new Set<Unit>()
  /** Appelé quand l'outil d'un villageois touche un arbre ou une mine. */
  onStrike: (unit: Unit) => void = () => {}

  constructor(scene: Phaser.Scene, world: World) {
    this.scene = scene
    this.world = world
    this.rings = scene.add.graphics().setDepth(-0.5)
    this.bars = scene.add.graphics().setDepth(900_000)
  }

  private create(u: Unit) {
    const sprite = this.scene.add.image(0, 0, SHEET, this.frameOf(u)).setOrigin(0.5, 1).setScale(ART_SCALE)
    this.sprites.set(u, sprite)
    return sprite
  }

  /** Les morts tombent puis s'effacent. */
  private dropDead() {
    const alive = new Set(this.world.units)
    for (const [u, sprite] of this.sprites) {
      if (alive.has(u)) continue
      this.sprites.delete(u)
      this.striking.delete(u)
      if (u.look === 'soldier') {
        let pose = 0
        const fall = () => sprite.setFrame(deathFrame(u.team, pose++))
        fall()
        this.scene.time.addEvent({ delay: DEATH_MS, repeat: POSES - 2, callback: fall })
      } else this.scene.tweens.add({ targets: sprite, angle: sprite.flipX ? -85 : 85, duration: 350, ease: 'Quad.easeIn' })
      this.scene.tweens.add({ targets: sprite, alpha: 0, delay: 1800, duration: 900, onComplete: () => sprite.destroy() })
    }
  }

  private frameOf(u: Unit) {
    const now = this.scene.time.now, view = viewOf(u)
    const frame = (action: Action, pose: number) => unitFrame(u.look, u.team, action, view, pose)
    if (isFighting(u)) return frame('chop', hitPose(now + u.id * 170))
    if (isWorking(u)) return frame(WORK[u.job!.source.kind], hitPose(now + u.id * 170))
    if (isBuilding(u)) return frame('build', hitPose(now + u.id * 170))
    const walking = u.path.length > 0
    const step = Math.floor(u.walked * STEPS_PER_TILE + u.id * 1.3) % POSES
    // Chargé, à l'arrêt : la pose 1, jambes jointes
    if (u.carrying?.amount) return frame(CARRY[u.carrying.kind], walking ? step : 1)
    return walking ? frame('walk', step) : frame('idle', REST[(Math.floor(now / REST_MS) + u.id * 4) % REST.length])
  }

  private checkStrike(u: Unit) {
    const striking = isWorking(u) && u.job!.source.kind !== 'food' && hitPose(this.scene.time.now + u.id * 170) === CONTACT
    if (striking && !this.striking.has(u)) this.onStrike(u)
    if (striking) this.striking.add(u)
    else this.striking.delete(u)
  }

  update(selected: ReadonlySet<Unit>) {
    this.rings.clear()
    this.bars.clear()
    if (this.sprites.size > this.world.units.length) this.dropDead()
    for (const u of this.world.units) {
      const sprite = this.sprites.get(u) ?? this.create(u)
      const p = toWorld(u.x, u.y)
      sprite.setFrame(this.frameOf(u)).setFlipX(u.facing.x - u.facing.y < 0)
        .setPosition(p.x, p.y + 3 + FOOT * ART_SCALE).setDepth(p.y)
      if (selected.has(u)) {
        this.rings.lineStyle(3, 0x1c3016, 0.7).strokeEllipse(p.x, p.y + 1, 26, 13)
          .lineStyle(1.5, 0xf4ffd8).strokeEllipse(p.x, p.y + 1, 25, 12)
      }
      this.checkStrike(u)
      const health = u.hp / UNITS[u.kind].hp
      if (health < 1 || (selected.has(u) && u.kind === 'soldier')) drawBar(this.bars, p.x, p.y - 40, 18, health)
    }
  }

  imageOf = (u: Unit) => this.sprites.get(u)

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
