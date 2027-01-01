import * as Phaser from 'phaser'
import { toWorld } from './iso'
import type { Point } from './map'
import { SHEET } from './sprites'

const TOP = 899_000 // sous les barres de vie
const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]]

/** Contour de couleur autour de ce qui se trouve sous le curseur. */
export class Highlight {
  private edges: Phaser.GameObjects.Image[]
  private copy: Phaser.GameObjects.Image
  private ground: Phaser.GameObjects.Graphics

  constructor(scene: Phaser.Scene) {
    const image = () => scene.add.image(0, 0, SHEET).setVisible(false)
    this.edges = SIDES.map(() => image().setTintMode(Phaser.TintModes.FILL))
    this.copy = image()
    this.ground = scene.add.graphics().setDepth(-0.4)
  }

  hide() {
    for (const image of [...this.edges, this.copy]) image.setVisible(false)
    this.ground.clear()
  }

  /** `front` : ramène l'objet devant les autres, pour le voir au milieu d'une forêt. */
  outline(target: Phaser.GameObjects.Image, color: number, front: boolean) {
    this.hide()
    const same = (image: Phaser.GameObjects.Image) => image.setFrame(target.frame.name)
      .setOrigin(target.originX, target.originY).setScale(target.scaleX, target.scaleY)
      .setFlipX(target.flipX).setVisible(true)
    this.edges.forEach((image, i) => same(image).setTint(color)
      .setPosition(target.x + SIDES[i][0], target.y + SIDES[i][1]).setDepth(front ? TOP : target.depth - 0.01))
    if (front) same(this.copy).setTint(target.tintTopLeft).setPosition(target.x, target.y).setDepth(TOP + 1)
  }

  /** Case du sol où les unités iront. */
  tile({ x, y }: Point) {
    this.hide()
    const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]
      .map(([i, j]) => { const p = toWorld(i, j); return new Phaser.Math.Vector2(p.x, p.y) })
    this.ground.fillStyle(0xf4ffd8, 0.25).fillPoints(corners, true).lineStyle(1, 0xf4ffd8, 0.9).strokePoints(corners, true, true)
  }
}
