import type * as Phaser from 'phaser'
import { createGroundPainter } from './ground'
import { TILE_H, TILE_W, toTile, toWorld, WORLD_H, WORLD_W } from './iso'
import {
  BOULDER, BUSH, CLIFF, CRAG, FLOWERS, GOLD, LILY, MAP_SIZE, PALM, REEDS, SPECIES,
  tileHash, TREE, type GameMap, type Point,
} from './map'
import {
  ART_SCALE, EMPTY, FALLING, RESOURCE_ORIGIN, resourceFrame, SHEET, VARIANTS, type Effect, type ResourceArt, type SpriteKind,
} from './sprites'

const CHUNK = 400 // taille d'un morceau de carte, en pixels
const MARGIN = 72 // les sprites débordent de leur morceau
const PAINT_BUDGET_MS = 7 // temps de dessin maximum par image
const MAX_GROUNDS = 220 // sols gardés en mémoire

const OBJECT_SPRITES: Record<number, SpriteKind> = {
  [BOULDER]: 'boulder', [CRAG]: 'crag', [CLIFF]: 'cliff',
}
const DECOR_SPRITES: Record<number, SpriteKind> = {
  [BUSH]: 'bush', [FLOWERS]: 'flowers', [REEDS]: 'reeds', [LILY]: 'lily',
}

const MINE_SHADOWS = [34, 29, 23, 0] // une mine entamée est plus petite
const WHITE = 0xffffff
/** Point d'impact dans les éclats de mine, par rapport au point au sol, en pixels à l'écran. */
const IMPACT = { x: 26, y: 20 }
const DARK_LEAVES = 0xb4ccb4

/** `tile` : numéro de la case, pour retrouver l'objet ; `art` : ressource dessinée, à moitié taille. */
interface Sprite {
  tile: number; x: number; y: number; frame: string; shadow: number
  art?: ResourceArt; scale: number; flip: boolean; tint: number
  fallLeft?: boolean // l'arbre tombera à l'opposé du dernier coup
}
const isMine = (art: ResourceArt) => art === 'gold' || art === 'stone'
/** Hauteur du sol sous le dessin d'une ressource. */
const groundOf = (s: Sprite) => s.y + (s.art && isMine(s.art) ? 19 : 4)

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
  private byTile = new Map<number, Sprite>()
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
      const art = mine.kind === GOLD ? 'gold' : 'stone'
      this.add({
        tile: mine.y * MAP_SIZE + mine.x, x: p.x, y: p.y, art, frame: resourceFrame(art, 0),
        shadow: MINE_SHADOWS[0], scale: ART_SCALE * (0.92 + hash * 0.16), flip: hash * 10 % 1 < 0.5, tint: WHITE,
      })
    }
  }

  private chunkOf({ x, y }: Sprite) {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / CHUNK)))
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / CHUNK)))
    return cy * this.cols + cx
  }

  private add(sprite: Sprite) {
    this.sprites[this.chunkOf(sprite)].push(sprite)
    this.byTile.set(sprite.tile, sprite)
  }

  private spriteAt = ({ x, y }: Point) => this.byTile.get(y * MAP_SIZE + x)

  private addTile(x: number, y: number) {
    const object = this.map.objects[y][x]
    const isTree = object === TREE || object === PALM
    const kind = OBJECT_SPRITES[object] ?? DECOR_SPRITES[this.map.decor[y][x]]
    if (!kind && !isTree) return
    const center = toWorld(x + 0.5, y + 0.5)
    // Léger décalage pour casser l'alignement sur la grille
    const spread = kind === 'cliff' || kind === 'crag' ? 2 : 6
    const px = Math.round(center.x + (tileHash(x, y, 1) - 0.5) * spread * 2)
    const py = Math.round(center.y + (tileHash(x, y, 2) - 0.5) * spread)
    const place = { tile: y * MAP_SIZE + x, x: px, y: py }
    if (isTree) {
      const { art, tint } = object === PALM ? { art: 'palm' as const, tint: WHITE } : this.treeAt(x, y)
      this.add({
        ...place, art, tint, frame: resourceFrame(art, 0), shadow: 21,
        scale: ART_SCALE * (0.86 + tileHash(x, y, 5) * 0.24), flip: tileHash(x, y, 6) < 0.5,
      })
      return
    }
    this.add({
      ...place, frame: this.frameFor(kind, x, y), shadow: object === 0 ? 0 : kind === 'boulder' ? 16 : 21,
      scale: 1, flip: false, tint: WHITE,
    })
  }

  /** Arbre d'une case, selon l'essence de sa forêt. */
  private treeAt(x: number, y: number): { art: ResourceArt; tint: number } {
    const mixed = tileHash(x, y, 4)
    let name: typeof SPECIES[number] = SPECIES[this.map.species[y][x]]
    // Quelques chênes partout, pour casser la répétition
    if (name === 'mixte') name = SPECIES[Math.floor(mixed * (SPECIES.length - 1))]
    else if (mixed < 0.1) name = 'chêne'
    if (name === 'acacia') return { art: 'acacia', tint: WHITE }
    if (name === 'palmier') return { art: 'palm', tint: WHITE }
    return { art: 'oak', tint: name === 'chêne sombre' ? DARK_LEAVES : WHITE }
  }

  /** Enlève le dessin posé sur une case. */
  remove(tile: Point) {
    const old = this.spriteAt(tile)
    if (!old) return
    const chunk = this.sprites[this.chunkOf(old)]
    chunk.splice(chunk.indexOf(old), 1)
    this.byTile.delete(old.tile)
    this.redraw(old, old.shadow)
  }

  /** Image affichée pour cette case, si elle est à l'écran. */
  imageAt(tile: Point) {
    const s = this.spriteAt(tile)
    if (!s) return
    const id = this.chunkOf(s)
    return this.shown.get(id)?.[this.sprites[id].indexOf(s)]
  }

  /** Montre une ressource plus ou moins entamée. */
  wear(tile: Point, stage: number) {
    const s = this.spriteAt(tile)
    if (!s?.art) return
    const { shadow } = s
    s.frame = resourceFrame(s.art, stage)
    if (isMine(s.art)) s.shadow = MINE_SHADOWS[stage]
    else if (stage === EMPTY) s.shadow = 0
    this.redraw(s, shadow)
  }

  /** Ressource épuisée : l'arbre tombe et laisse une souche, la mine des gravats. */
  exhaust(tile: Point) {
    const s = this.spriteAt(tile)
    if (!s?.art) return
    this.wear(tile, EMPTY)
    if (!this.shown.has(this.chunkOf(s))) return // hors de l'écran
    if (isMine(s.art)) {
      this.play('dust-mine', s, s.flip)
      return
    }
    const flip = s.fallLeft ?? s.flip
    const trunk = this.place(this.scene.add.image(0, 0, SHEET), { ...s, flip, frame: resourceFrame(s.art, FALLING) }).setDepth(s.y + 0.2)
    this.scene.tweens.add({
      targets: trunk, angle: flip ? -48 : 48, duration: 650, ease: 'Quad.easeIn',
      onComplete: () => this.play('dust-tree', s, s.flip),
    })
    this.scene.tweens.add({ targets: trunk, alpha: 0, delay: 900, duration: 500, onComplete: () => trunk.destroy() })
  }

  /** Coup d'outil d'un villageois placé en `from` (pixels du monde) : des éclats sautent. */
  strike(tile: Point, from: Point) {
    const s = this.spriteAt(tile)
    if (!s?.art || !this.shown.has(this.chunkOf(s))) return
    const right = from.x > s.x
    if (s.art !== 'gold' && s.art !== 'stone') {
      s.fallLeft = right
      this.play('chips-wood', s, right)
      return
    }
    // Une mine est large : les éclats partent du bout de la pioche
    const x = from.x + (right ? -11 : 11), y = from.y - 10 + (s.y - from.y) * 0.3
    const chips = this.play(`chips-${s.art}`, s, right)
    chips.setPosition(x + (right ? -IMPACT.x : IMPACT.x), y + IMPACT.y).setDepth(Math.max(s.y, from.y) + 0.4)
  }

  private play(effect: Effect, s: Sprite, flip: boolean) {
    const sprite = this.scene.add.sprite(s.x, groundOf(s), SHEET, `${effect}-0`).setOrigin(...RESOURCE_ORIGIN)
      .setScale(s.scale).setFlipX(flip).setDepth(s.y + 0.4)
    sprite.once('animationcomplete', () => sprite.destroy())
    return sprite.play(effect)
  }

  /** À rappeler après un changement ; `shadow` : ancienne ombre, à effacer du sol. */
  private redraw(s: Sprite, shadow: number) {
    const id = this.chunkOf(s)
    for (const image of this.shown.get(id) ?? []) this.pool.push(image.setVisible(false))
    if (this.shown.delete(id)) this.showSprites(id)
    if (shadow === s.shadow && this.byTile.has(s.tile)) return
    // L'ombre peut déborder sur les morceaux voisins
    const reach = shadow + 8
    const area = { x: s.x - reach, y: s.y - reach, right: s.x + reach, bottom: s.y + reach }
    for (const near of this.chunksIn(area, 0)) if (this.grounds.has(near)) this.stale.add(near)
    this.complete = false
  }


  private frameFor(kind: SpriteKind, x: number, y: number) {
    const hash = tileHash(x, y, 3)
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
    this.shown.set(id, this.sprites[id].map(s => this.place(this.pool.pop() ?? this.scene.add.image(0, 0, SHEET), s)))
  }

  private place(image: Phaser.GameObjects.Image, s: Sprite) {
    const [originX, originY] = s.art ? RESOURCE_ORIGIN : [0.5, 1]
    // depth = bas du sprite : ce qui est plus bas passe devant
    return image.setFrame(s.frame).setOrigin(originX, originY).setPosition(s.x, groundOf(s))
      .setScale(s.scale).setFlipX(s.flip).setTint(s.tint).setDepth(s.y).setVisible(true)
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
