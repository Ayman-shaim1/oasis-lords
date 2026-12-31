import type * as Phaser from 'phaser'
import { createGroundPainter } from './ground'
import { TILE_H, TILE_W, toTile, toWorld, WORLD_H, WORLD_W } from './iso'
import {
  BOULDER, BUSH, CLIFF, CRAG, FLOWERS, GOLD, LILY, MAP_SIZE, PALM, REEDS, SPECIES,
  tileHash, TREE, type GameMap,
} from './map'
import { ART_SCALE, SHEET, VARIANTS, type SpriteKind } from './sprites'
import type { Source } from './World'

const CHUNK = 400 // taille d'un morceau de carte, en pixels
const MARGIN = 72 // les sprites débordent de leur morceau
const PAINT_BUDGET_MS = 7 // temps de dessin maximum par image
const MAX_GROUNDS = 220 // sols gardés en mémoire

const OBJECT_SPRITES: Record<number, SpriteKind> = {
  [PALM]: 'palm', [BOULDER]: 'boulder', [CRAG]: 'crag', [CLIFF]: 'cliff',
}
const DECOR_SPRITES: Record<number, SpriteKind> = {
  [BUSH]: 'bush', [FLOWERS]: 'flowers', [REEDS]: 'reeds', [LILY]: 'lily',
}

/** `tile` : numéro de la case, pour retrouver l'objet et l'enlever. */
interface Sprite { tile: number; x: number; y: number; frame: string; shadow: number; scale: number; flip: boolean }

/**
 * Affiche le sol et le décor par morceaux, uniquement autour de l'écran.
 * La carte peut ainsi être très grande sans ralentir le jeu.
 */
export class Scenery {
  private scene: Phaser.Scene
  private map: GameMap
  private cols = Math.ceil(WORLD_W / CHUNK)
  private rows = Math.ceil(WORLD_H / CHUNK)
  private sprites: Sprite[][]
  private grounds = new Map<number, Phaser.GameObjects.Image>()
  private shown = new Map<number, Phaser.GameObjects.Image[]>()
  private stale = new Set<number>() // sols à repeindre
  private paints = 0
  private lastView = ''
  private complete = false
  private pool: Phaser.GameObjects.Image[] = []
  private paintGround: ReturnType<typeof createGroundPainter>

  constructor(scene: Phaser.Scene, map: GameMap) {
    this.scene = scene
    this.map = map
    this.paintGround = createGroundPainter(scene, map)
    this.sprites = Array.from({ length: this.cols * this.rows }, () => [])
    for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) this.addTile(x, y)
    for (const mine of map.mines) {
      const p = toWorld(mine.x, mine.y)
      const hash = tileHash(mine.x, mine.y)
      this.add({
        tile: mine.y * MAP_SIZE + mine.x, x: p.x, y: p.y, frame: mine.kind === GOLD ? 'gold-mine' : 'stone-mine',
        shadow: 34, scale: ART_SCALE * (0.92 + hash * 0.16), flip: hash * 10 % 1 < 0.5,
      })
    }
  }

  private add(sprite: Sprite) {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(sprite.x / CHUNK)))
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(sprite.y / CHUNK)))
    this.sprites[cy * this.cols + cx].push(sprite)
  }

  private addTile(x: number, y: number) {
    const object = this.map.objects[y][x]
    const kind = object === TREE ? 'tree' : OBJECT_SPRITES[object] ?? DECOR_SPRITES[this.map.decor[y][x]]
    if (!kind) return
    const center = toWorld(x + 0.5, y + 0.5)
    // Léger décalage pour casser l'alignement sur la grille
    const spread = kind === 'cliff' || kind === 'crag' ? 2 : 6
    const px = Math.round(center.x + (tileHash(x, y, 1) - 0.5) * spread * 2)
    const py = Math.round(center.y + (tileHash(x, y, 2) - 0.5) * spread)
    this.add({
      tile: y * MAP_SIZE + x, x: px, y: py, frame: this.frameFor(kind, x, y),
      shadow: object === 0 ? 0 : kind === 'boulder' ? 16 : 21, scale: 1, flip: false,
    })
  }

  /** Enlève un arbre (il laisse une souche) ou une mine de l'écran. */
  remove({ kind, tiles }: Source) {
    const { x, y } = tiles[tiles.length - 1]
    const tile = y * MAP_SIZE + x
    const id = this.sprites.findIndex(chunk => chunk.some(s => s.tile === tile))
    if (id < 0) return
    const chunk = this.sprites[id], i = chunk.findIndex(s => s.tile === tile)
    const old = chunk[i]
    if (kind === 'wood') chunk[i] = { ...old, frame: 'stump', shadow: 0 }
    else chunk.splice(i, 1)

    for (const image of this.shown.get(id) ?? []) this.pool.push(image.setVisible(false))
    this.shown.delete(id)
    // L'ombre peut déborder sur les morceaux voisins
    const reach = old.shadow + 8
    const area = { x: old.x - reach, y: old.y - reach, right: old.x + reach, bottom: old.y + reach }
    for (const near of this.chunksIn(area, 0)) if (this.grounds.has(near)) this.stale.add(near)
    this.complete = false
  }

  private frameFor(kind: SpriteKind, x: number, y: number) {
    const hash = tileHash(x, y, 3)
    if (kind === 'tree') {
      const name = SPECIES[this.map.species[y][x]]
      const mixed = tileHash(x, y, 4)
      if (name === 'sapin' || (name === 'mixte' && mixed > 0.7)) return `pine${Math.floor(hash * VARIANTS.pine)}`
      // Les variantes 0, 3, 6 sont vertes ; 1, 4, 7 sombres ; 2, 5, 8 olive
      const tone = name === 'mixte' ? Math.floor(mixed * 4) % 3
        : mixed < 0.12 ? 0 : SPECIES.indexOf(name)
      return `tree${Math.floor(hash * (VARIANTS.tree / 3)) * 3 + tone}`
    }
    const variant = Math.floor(hash * VARIANTS[kind])
    // Les montagnes montent vers leur centre
    return kind === 'crag' ? `crag${this.cragHeight(x, y) * 2 + (variant % 2)}` : `${kind}${variant}`
  }

  /** Distance (0 à 3) au bord de la montagne. */
  private cragHeight(x: number, y: number) {
    for (let r = 1; r <= 3; r++) {
      let count = 0
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (this.map.objects[y + j]?.[x + i] === CRAG) count++
      }
      if (count < (r * 2 + 1) ** 2 * 0.8) return r - 1
    }
    return 3
  }

  /** À appeler à chaque image. */
  update(view: Phaser.Geom.Rectangle) {
    // Rien à faire si l'écran n'a pas bougé et que tout est déjà peint
    const key = `${view.x},${view.y},${view.width},${view.height}`
    if (key === this.lastView && this.complete) return
    this.lastView = key

    const visible = this.chunksIn(view, MARGIN)
    for (const [id, images] of this.shown) {
      if (visible.has(id)) continue
      for (const image of images) this.pool.push(image.setVisible(false))
      this.shown.delete(id)
    }
    for (const id of visible) if (!this.shown.has(id)) this.showSprites(id)

    // Le sol visible d'abord, puis en avance autour de l'écran
    const end = performance.now() + PAINT_BUDGET_MS
    const nearby = this.chunksIn(view, CHUNK)
    this.complete = true
    for (const id of new Set([...this.chunksIn(view, 0), ...nearby])) {
      if (this.grounds.has(id)) continue
      this.showGround(id)
      if (performance.now() > end) {
        this.complete = false
        break
      }
    }
    // Un seul par image : l'ancien sol reste affiché en attendant
    const [stale] = this.stale
    if (this.complete && stale !== undefined) {
      this.stale.delete(stale)
      const old = this.grounds.get(stale)
      if (old) {
        this.showGround(stale)
        this.dropGround(old)
      }
      this.complete = this.stale.size === 0
    }
    if (this.grounds.size > MAX_GROUNDS) {
      for (const [id, image] of this.grounds) {
        if (this.grounds.size <= MAX_GROUNDS) break
        if (nearby.has(id)) continue
        this.dropGround(image)
        this.grounds.delete(id)
      }
    }
  }

  private dropGround(image: Phaser.GameObjects.Image) {
    const key = image.texture.key
    image.destroy()
    this.scene.textures.remove(key)
  }

  /** Nombre de sprites affichés, pour le débogueur. */
  get spriteCount() {
    let count = 0
    for (const images of this.shown.values()) count += images.length
    return count
  }

  private chunksIn(view: Pick<Phaser.Geom.Rectangle, 'x' | 'y' | 'right' | 'bottom'>, margin: number) {
    const ids = new Set<number>()
    const x0 = Math.max(0, Math.floor((view.x - margin) / CHUNK))
    const x1 = Math.min(this.cols - 1, Math.floor((view.right + margin) / CHUNK))
    const y0 = Math.max(0, Math.floor((view.y - margin) / CHUNK))
    const y1 = Math.min(this.rows - 1, Math.floor((view.bottom + margin) / CHUNK))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (this.touchesMap(x, y)) ids.add(y * this.cols + x)
    }
    return ids
  }

  /** Faux pour les morceaux entièrement hors du losange. */
  private touchesMap(cx: number, cy: number) {
    const t = toTile((cx + 0.5) * CHUNK, (cy + 0.5) * CHUNK)
    const reach = CHUNK / 2 / TILE_W + CHUNK / 2 / TILE_H
    return t.x > -reach && t.y > -reach && t.x < MAP_SIZE + reach && t.y < MAP_SIZE + reach
  }

  private showSprites(id: number) {
    this.shown.set(id, this.sprites[id].map(s => {
      const image = this.pool.pop() ?? this.scene.add.image(0, 0, SHEET)
      // depth = bas du sprite : ce qui est plus bas passe devant
      return image.setFrame(s.frame).setOrigin(0.5, 1).setPosition(s.x, s.y + (s.scale === 1 ? 4 : 19))
        .setScale(s.scale).setFlipX(s.flip).setDepth(s.y).setVisible(true)
    }))
  }

  private showGround(id: number) {
    const cx = id % this.cols, cy = Math.floor(id / this.cols)
    const shadows: Sprite[] = []
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (cx + i < 0 || cx + i >= this.cols) continue
      const near = this.sprites[(cy + j) * this.cols + cx + i]
      if (near) shadows.push(...near.filter(s => s.shadow > 0))
    }
    const key = `ground${id}-${this.paints++}`
    this.paintGround(key, cx * CHUNK, cy * CHUNK, CHUNK, shadows)
    this.grounds.set(id, this.scene.add.image(cx * CHUNK, cy * CHUNK, key).setOrigin(0).setDepth(-10))
  }
}
