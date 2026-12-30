import type * as Phaser from 'phaser'

const pack = (rgb: number, alpha = 255) =>
  ((alpha << 24) | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0

/** Petite toile sur laquelle on peint pixel par pixel. */
export class Pixels {
  readonly w: number
  readonly h: number
  private image: ImageData
  private data: Uint32Array

  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.image = new ImageData(w, h)
    this.data = new Uint32Array(this.image.data.buffer)
  }

  set(x: number, y: number, rgb: number, alpha = 255) {
    x = Math.round(x)
    y = Math.round(y)
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = pack(rgb, alpha)
  }

  filled(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.data[y * this.w + x] !== 0
  }

  rect(x: number, y: number, w: number, h: number, rgb: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, rgb)
  }

  /** Contour sombre autour de la forme déjà peinte. */
  outline(rgb: number) {
    const edge: number[][] = []
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!this.filled(x, y) && (this.filled(x + 1, y) || this.filled(x - 1, y)
        || this.filled(x, y + 1) || this.filled(x, y - 1))) edge.push([x, y])
    }
    edge.forEach(([x, y]) => this.set(x, y, rgb))
  }

  /** Écriture directe, sans vérification : pour les grandes surfaces. */
  put(index: number, rgb: number) {
    this.data[index] = pack(rgb)
  }

  drawTo(context: CanvasRenderingContext2D, x: number, y: number) {
    context.putImageData(this.image, x, y)
  }

  save(scene: Phaser.Scene, key: string) {
    const texture = scene.textures.createCanvas(key, this.w, this.h)!
    this.drawTo(texture.context, 0, 0)
    texture.refresh()
  }
}
