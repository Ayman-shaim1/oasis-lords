import type * as Phaser from 'phaser'
import { createRandom } from './map'
import { Pixels } from './pixels'

// Sprites du décor, dessinés par le code. La base de chaque objet est en bas
// au centre. Pour utiliser de vrais PNG, charger une planche avec les
// mêmes noms d'images.

/** Nombre de variantes par type : images "tree0", "tree1"... */
export const VARIANTS = {
  tree: 9, pine: 4, palm: 4, boulder: 4, crag: 8, cliff: 5, gold: 3,
  bush: 3, flowers: 3, reeds: 2, lily: 2,
} as const
export type SpriteKind = keyof typeof VARIANTS

type Random = () => number
const LEAVES = [0x16401f, 0x225a24, 0x317529, 0x47922e, 0x69b037, 0x8fca48]
const TREE_LEAVES = [
  LEAVES,
  [0x123820, 0x1b4d26, 0x28652a, 0x3a7d2e, 0x559835, 0x78b442], // vert sombre
  [0x243f18, 0x38591d, 0x4f7424, 0x6b8f2c, 0x8cab38, 0xafc64c], // vert olive
]

/** Boule de feuilles : claire en haut à gauche, sombre en dessous. */
function leafBall(p: Pixels, random: Random, cx: number, cy: number, r: number, light: number, leaves = LEAVES) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    if (Math.hypot(x, y) > r + random() * 0.9 - 0.5) continue
    const shade = light + (-x * 0.5 - y) / r * 1.7 + (random() - 0.5) * 1.1
    p.set(cx + x, cy + y, leaves[Math.max(0, Math.min(5, Math.round(shade)))])
  }
}

function tree(random: Random, variant: number) {
  const p = new Pixels(44, 50)
  for (let y = 30; y < 48; y++) {
    const half = y > 45 ? 3 : 2
    for (let x = -half; x <= half; x++) p.set(22 + x, y, x < -0.5 ? 0x9a6a3c : x < 1 ? 0x74492a : 0x4c2e1e)
  }
  const balls: number[][] = []
  const rx = 13 + random() * 2, ry = 11 + random() * 2
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + random() * 0.4
    balls.push([22 + Math.cos(a) * rx, 21 + Math.sin(a) * ry])
  }
  for (let i = 0; i < 7; i++) {
    const a = random() * Math.PI * 2, d = Math.sqrt(random()) * 0.65
    balls.push([22 + Math.cos(a) * rx * d, 20 + Math.sin(a) * ry * d])
  }
  balls.sort((a, b) => a[1] - b[1])
  for (const [x, y] of balls) {
    leafBall(p, random, Math.round(x), Math.round(y), 5 + Math.round(random()), 2.7 - (y - 20) / 11 - (x - 22) / 22,
      TREE_LEAVES[variant % TREE_LEAVES.length])
  }
  p.outline(0x10301a)
  return p
}

const NEEDLES = [0x0f3326, 0x184532, 0x235a3f, 0x31724c, 0x4a8f5c, 0x6aad70]

function pine(random: Random) {
  const p = new Pixels(40, 58)
  p.rect(18, 46, 4, 9, 0x5f3d24)
  p.rect(18, 46, 1, 9, 0x8a5a32)
  const tall = random() * 4
  // Étages de branches, du bas vers le haut
  for (let i = 4; i >= 0; i--) {
    const top = 3 + (4 - tall) + i * 8, half = 5 + i * 2.7 + random(), height = 13
    for (let y = 0; y < height; y++) {
      const w = (y / height) * half + 0.6
      for (let x = -Math.round(w); x <= w; x++) {
        const fringe = Math.abs(x) % 3 === 0 ? 1 : 0
        if (y >= height - 1 && fringe) continue
        const tone = 3.2 - (x / half) * 1.5 - (y / height) * 1.7 + (random() - 0.5) * 1.3
        p.set(20 + x, top + y + Math.abs(x) * 0.15, NEEDLES[Math.max(0, Math.min(5, Math.round(tone)))])
      }
    }
  }
  p.outline(0x0b2419)
  return p
}

function palm(random: Random) {
  const p = new Pixels(52, 56)
  const lean = (random() - 0.5) * 8
  const topX = 26 + lean, topY = 20
  for (let y = topY; y < 54; y++) {
    const t = (y - topY) / (53 - topY)
    const x = Math.round(topX + (26 - topX) * Math.sin(t * Math.PI / 2))
    const half = t > 0.85 ? 3 : 2
    for (let i = -half; i <= half; i++) {
      p.set(x + i, y, y % 4 === 0 ? 0x5a3820 : i < 0 ? 0xb8854a : i < 2 ? 0x946236 : 0x643f26)
    }
  }
  // Palmes : arcs qui retombent, avec des folioles vers le bas
  const fronds = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2 + random() * 0.35)
    .sort((a, b) => Math.sin(a) - Math.sin(b))
  for (const a of fronds) {
    const length = 19 + random() * 4
    const front = Math.sin(a) * 0.5 + 0.5
    for (let s = 0; s <= 40; s++) {
      const t = s / 40
      const x = topX + Math.cos(a) * length * t
      const y = topY - 2 + Math.sin(a) * length * 0.42 * t - Math.sin(t * Math.PI * 0.75) * 8 + t * t * 9
      const leaf = Math.round(Math.sin(Math.min(1, t * 1.15) * Math.PI) * 4) + 1
      for (let k = 0; k <= leaf; k++) {
        if (k > 1 && s % 4 === 0) continue
        const tone = k === 0 ? 4 + Math.round(front) : k === leaf ? 1 : 2 + Math.round(front)
        p.set(x + Math.cos(a) * k * 0.4, y + k, LEAVES[tone])
      }
    }
  }
  p.set(topX - 1, topY + 1, 0xd88a2c)
  p.set(topX, topY + 2, 0xb96a20)
  p.set(topX + 2, topY + 1, 0xd88a2c)
  p.outline(0x14341a)
  return p
}

const GREY = [0x3f3a4a, 0x5b5566, 0x7a7383, 0x98909a, 0xaea6aa, 0xc2bab8]
const BROWN = [0x4d2f38, 0x71464a, 0x966054, 0xb57a5c, 0xd39a68, 0xecbd7c]
const YELLOW = [0x7a4d12, 0xa9731a, 0xd49a20, 0xf0bf30, 0xffde5c, 0xfff3a8]

/** Bloc de roche vertical : dessus clair, face gauche éclairée, face droite sombre. */
function column(p: Pixels, random: Random, cx: number, base: number, w: number, h: number, c: number[]) {
  const half = w / 2
  const split = half * (0.1 + random() * 0.3)
  const crack = Math.round(-half + random() * w)
  const cap = Math.max(2, w * 0.24)
  for (let x = Math.ceil(-half); x <= half; x++) {
    // Base et sommet en V : c'est ce qui donne l'angle isométrique
    const drop = (1 - Math.abs(x - split) / (half + Math.abs(split))) * cap
    const top = base - h + drop
    const back = base - h - drop * 0.9
    for (let y = Math.round(back); y <= base + drop - cap; y++) {
      let tone: number
      if (y < top) tone = random() < 0.2 ? 4 : 5
      else {
        tone = x < split ? 3 : 1
        if (y < top + 1.5) tone += 1
        if (x === crack && y > top + 2) tone -= 1
        if (y > base - h * 0.3) tone -= random() < 0.6 ? 1 : 0
        if (random() < 0.12) tone += random() < 0.5 ? 1 : -1
      }
      if (x === Math.ceil(-half) || x === Math.floor(half)) tone -= 1
      p.set(cx + x, y, c[Math.max(0, Math.min(5, tone))])
    }
  }
}

function rocks(random: Random, colors: number[], height: number) {
  const p = new Pixels(48, height + 24)
  const count = 7
  Array.from({ length: count }, (_, i) => {
    const y = i / (count - 1)
    return { x: 24 + (random() - 0.5) * (y > 0.8 ? 16 : 26), y: p.h - 13 + y * 11, w: 13 + random() * 9 }
  }).forEach(b => {
    const tall = 1 - (b.y - (p.h - 13)) / 11 * 0.65
    column(p, random, Math.round(b.x), Math.round(b.y), b.w, height * tall * (0.7 + random() * 0.3), colors)
  })
  p.outline(0x2a2230)
  return p
}

/** Rocher rond à facettes. */
function stone(p: Pixels, random: Random, cx: number, cy: number, r: number, colors: number[]) {
  const facets = Array.from({ length: 6 }, () => {
    const a = random() * Math.PI * 2, d = random() * r
    return [Math.cos(a) * d, Math.sin(a) * d]
  })
  for (let y = -r; y <= r * 0.7; y++) for (let x = -r; x <= r; x++) {
    if (Math.hypot(x, y * 1.25) > r) continue
    const f = facets.reduce((a, b) => (Math.hypot(a[0] - x, a[1] - y) < Math.hypot(b[0] - x, b[1] - y) ? a : b))
    const tone = Math.round(2.7 + (-f[0] * 0.7 - f[1]) / r * 1.9 - (y > r * 0.35 ? 1 : 0))
    p.set(cx + x, cy + y, colors[Math.max(0, Math.min(5, tone))])
  }
}

function boulder(random: Random) {
  const p = new Pixels(32, 22)
  stone(p, random, 12, 11, 8 + Math.round(random() * 2), GREY)
  stone(p, random, 22, 14, 5 + Math.round(random() * 2), GREY)
  if (random() < 0.6) stone(p, random, 7, 17, 4, GREY)
  p.outline(0x2a2230)
  return p
}

function gold(random: Random) {
  const p = new Pixels(40, 32)
  stone(p, random, 13, 14, 9, GREY)
  stone(p, random, 27, 15, 9, GREY)
  for (let i = 0; i < 11; i++) {
    stone(p, random, Math.round(8 + random() * 24), Math.round(12 + (i / 11) * 14), 3 + Math.round(random() * 2), YELLOW)
  }
  p.outline(0x3a2612)
  return p
}

function bush(random: Random) {
  const p = new Pixels(26, 18)
  for (const [x, y] of [[9, 7], [16, 7], [6, 12], [13, 11], [20, 12]]) {
    leafBall(p, random, x, y, 4, 2.8 - (x - 13) / 12)
  }
  p.outline(0x14341a)
  return p
}

function flowers(random: Random, variant: number) {
  const p = new Pixels(24, 12)
  const petal = [0xe58ab0, 0xf4e08a, 0xc99ae0][variant]
  for (let i = 0; i < 12; i++) {
    const x = Math.round(2 + random() * 19), y = Math.round(2 + random() * 7)
    p.set(x, y + 1, LEAVES[2])
    p.set(x + 1, y + 1, LEAVES[3])
    if (i % 2) continue
    p.set(x, y, petal)
    p.set(x + 1, y, 0xffe9f0)
  }
  return p
}

function reeds(random: Random) {
  const p = new Pixels(24, 20)
  for (let i = 0; i < 13; i++) {
    const x = 5 + random() * 14, h = 8 + random() * 9, lean = (x - 12) * 0.45
    for (let k = 0; k < h; k++) p.set(x + lean * (k / h) ** 2, 18 - k, LEAVES[Math.min(5, 1 + Math.floor((k / h) * 4))])
  }
  return p
}

function lily(random: Random, variant: number) {
  const p = new Pixels(24, 12)
  for (const [cx, cy, r] of [[7, 5, 4], [16, 7, 5]]) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (Math.hypot(x, y * 2) > r || (x > 0 && Math.abs(y) < 1)) continue
      p.set(cx + x, cy + y, random() < 0.25 ? 0x9ccc4a : 0x5fa33a)
    }
  }
  if (variant === 0) {
    p.rect(14, 4, 3, 2, 0xf0a8c8)
    p.set(15, 3, 0xffe2ee)
  }
  return p
}

function bridge() {
  const p = new Pixels(108, 48)
  const arch = (x: number) => Math.round(Math.sin((x / 107) * Math.PI) * 6)
  for (let x = 4; x < 104; x++) {
    const y = 16 - arch(x)
    for (let j = 0; j < 24; j++) {
      const seam = x % 6 === 0
      p.set(x, y + j, seam ? 0x5c3a20 : (x * 7 + Math.floor(x / 6) * 13) % 5 === 0 ? 0xb07a44 : 0xa06a38)
    }
    for (let j = 24; j < 29; j++) p.set(x, y + j, j === 24 ? 0xc99258 : 0x5c3a20)
    for (const dy of [-6, 17]) {
      p.set(x, y + dy, 0xd0995c)
      p.set(x, y + dy + 1, 0x8a5830)
      if (x % 16 < 3) for (let j = 2; j < 8; j++) p.set(x, y + dy + j, 0x7a4a28)
    }
  }
  for (const x of [0, 98]) for (const y of [6, 29]) {
    p.rect(x, y, 10, 15, 0x988b98)
    p.rect(x, y, 10, 3, 0xd4ccc8)
    p.rect(x + 6, y + 3, 4, 12, 0x5b5566)
  }
  p.outline(0x2c2018)
  return p
}

const FALL_FRAMES = 4

function waterfall(frame: number) {
  const p = new Pixels(56, 58)
  const strand = createRandom(5)
  for (let x = 5; x < 51; x++) {
    const offset = Math.floor(strand() * 16), tone = strand()
    const edge = Math.abs(x - 28) > 19
    const bottom = 48 + Math.round(strand() * 3)
    for (let y = Math.round(strand() * 2); y < bottom; y++) {
      const flow = (y - frame * 4 + offset + 64) % 16
      const color = edge ? 0x229699 : flow < 4 ? 0xf0fffa : flow < 8 || tone > 0.7 ? 0xa8ecdf : tone > 0.35 ? 0x66d0c8 : 0x3fb5b5
      p.set(x, y, color)
    }
  }
  const foam = createRandom(20 + frame)
  for (let i = 0; i < 150; i++) {
    const a = foam() * Math.PI * 2, d = Math.sqrt(foam())
    p.rect(Math.round(27 + Math.cos(a) * 25 * d), Math.round(50 + Math.sin(a) * 6 * d), 2, 1, foam() < 0.6 ? 0xffffff : 0xc4f3ea)
  }
  return p
}

/** Texture unique contenant tous les sprites : la carte graphique dessine tout d'un coup. */
export const SHEET = 'sprites'
const SHEET_SIZE = 1024

export function createSprites(scene: Phaser.Scene) {
  const painters: Record<SpriteKind, (random: Random, variant: number) => Pixels> = {
    tree, pine, palm, boulder, gold, bush, flowers, reeds, lily,
    // Du plus bas (bord de la montagne) au plus haut (sommet)
    crag: (random, variant) => rocks(random, GREY, 20 + Math.floor(variant / 2) * 13),
    cliff: random => rocks(random, BROWN, 42),
  }
  const sprites: [string, Pixels][] = [['bridge', bridge()]]
  for (const kind of Object.keys(painters) as SpriteKind[]) {
    for (let i = 0; i < VARIANTS[kind]; i++) {
      sprites.push([`${kind}${i}`, painters[kind](createRandom(100 + i * 37), i)])
    }
  }
  for (let i = 0; i < FALL_FRAMES; i++) sprites.push([`waterfall${i}`, waterfall(i)])

  // Rangement par étagères, du plus haut au plus bas, avec 2 pixels d'écart
  sprites.sort((a, b) => b[1].h - a[1].h)
  const texture = scene.textures.createCanvas(SHEET, SHEET_SIZE, SHEET_SIZE)!
  let x = 0, y = 0, shelf = 0
  for (const [name, p] of sprites) {
    if (x + p.w > SHEET_SIZE) {
      x = 0
      y += shelf + 2
      shelf = 0
    }
    if (y + p.h > SHEET_SIZE) throw new Error('Planche de sprites trop petite : augmenter SHEET_SIZE')
    p.drawTo(texture.context, x, y)
    texture.add(name, 0, x, y, p.w, p.h)
    x += p.w + 2
    shelf = Math.max(shelf, p.h)
  }
  texture.refresh()

  const frames = Array.from({ length: FALL_FRAMES }, (_, i) => ({ key: SHEET, frame: `waterfall${i}` }))
  scene.anims.create({ key: 'waterfall', frames, frameRate: 8, repeat: -1 })
}
