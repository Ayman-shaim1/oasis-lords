import type * as Phaser from 'phaser'
import { toTile } from './iso'
import { createRandom, MAP_SIZE, type GameMap } from './map'
import { Pixels } from './pixels'

// Le sol est peint au pixel près : rives, chemins et dunes ont des bords naturels.
const NOISE = 256 // motif de bruit répétable, en pixels

const GRASS_TONES = [0x66852f, 0x748f35, 0x7f9b3b, 0x8aa642, 0x98b24c]
const ROAD_TONES = [0xb98d52, 0xc99f62, 0xd6ae70, 0xdfba7e, 0xe8c78e]
const SAND_TONES = [0xcf9447, 0xdca355, 0xe6b063, 0xeebc70, 0xf5ca82]
const WATER_TONES = [0x14707f, 0x1a828c, 0x229699, 0x2faaa6, 0x4fc4b8]

/** Bruit doux répétable (0 à 1), de maille donnée en pixels. */
function tiledNoise(random: () => number, cell: number) {
  const n = NOISE / cell
  const v = Float32Array.from({ length: n * n }, random)
  const out = new Float32Array(NOISE * NOISE)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
    const i = Math.floor(x / cell), j = Math.floor(y / cell)
    const a = smooth(x / cell - i), b = smooth(y / cell - j)
    const i2 = (i + 1) % n, j2 = (j + 1) % n
    out[y * NOISE + x] = (v[j * n + i] * (1 - a) + v[j * n + i2] * a) * (1 - b)
      + (v[j2 * n + i] * (1 - a) + v[j2 * n + i2] * a) * b
  }
  return out
}

interface Shadow { x: number; y: number; shadow: number }

/** Prépare les motifs, puis renvoie une fonction qui peint un morceau de sol. */
export function createGroundPainter(scene: Phaser.Scene, map: GameMap) {
  const random = createRandom(7)
  const white = Float32Array.from({ length: NOISE * NOISE }, random)
  const fine = tiledNoise(random, 4)
  const medium = tiledNoise(random, 16)
  const large = tiledNoise(random, 64)
  const { water, road, desert } = map.fields
  const pick = (tones: number[], value: number) =>
    tones[Math.max(0, Math.min(tones.length - 1, Math.floor(value * tones.length)))]

  const colorAt = (px: number, py: number, x: number, y: number) => {
    const k = (py % NOISE) * NOISE + (px % NOISE)
    const speck = white[k]
    const rough = fine[k] - 0.5
    // Petits traits horizontaux de 3 pixels
    const dash = white[((py * 7) % NOISE) * NOISE + (Math.floor((px + py * 5) / 3) % NOISE)]

    const w = water(x, y) + rough * 0.35
    if (w < 0) {
      if (w > -0.16) return 0x9fe6d6
      if (w > -0.4) return WATER_TONES[4]
      const depth = Math.min(1, -w / 4)
      if (dash > 0.965) return 0x7edccb
      return pick(WATER_TONES, 0.85 - depth * 0.75 + (medium[k] - 0.5) * 0.5 + (dash - 0.5) * 0.2)
    }

    if (w < 0.22) return speck > 0.5 ? 0x5c6b2c : 0x6b5a35 // berge humide

    const r = road(x, y) + rough * 0.9
    if (r < 0) {
      if (speck > 0.992) return 0xa07a48
      return pick(ROAD_TONES, 0.55 + (medium[k] - 0.5) * 0.7 + (dash - 0.5) * 0.25 + (r > -0.2 ? -0.2 : 0))
    }

    const d = desert(x, y) + rough * 1.2
    if (d < 0) {
      // Dunes : longues vagues avec une crête claire et un flanc ombré
      const wave = (px * 0.018 + py * 0.075 + large[k] * 5) % 1
      const dune = d < -2.5 ? (wave < 0.12 ? 0.35 : wave > 0.8 ? -0.3 * (1 - (1 - wave) * 5) : 0) : 0
      return pick(SAND_TONES, 0.52 + dune + (medium[k] - 0.5) * 0.3 + (dash - 0.5) * 0.22)
    }

    if (r < 0.25) return GRASS_TONES[1] // liseré d'herbe au bord du chemin
    if (speck > 0.985) return 0x56752a
    const dry = d < 1.5 ? 0.12 : 0
    return pick(GRASS_TONES,
      0.5 + dry + (large[k] - 0.5) * 0.5 + (medium[k] - 0.5) * 0.45 + (fine[k] - 0.5) * 0.35 + (dash - 0.5) * 0.25)
  }

  return (key: string, left: number, top: number, size: number, shadows: Shadow[]) => {
    const shaded = new Uint8Array(size * size)
    for (const { x, y, shadow } of shadows) {
      const cx = x + 4 - left, cy = y + 1 - top, ry = shadow * 0.43
      for (let j = Math.max(0, Math.ceil(cy - ry)); j <= Math.min(size - 1, cy + ry); j++) {
        const half = shadow * Math.sqrt(1 - ((j - cy) / ry) ** 2)
        const from = Math.max(0, Math.ceil(cx - half)), to = Math.min(size - 1, Math.floor(cx + half))
        if (from <= to) shaded.fill(1, j * size + from, j * size + to + 1)
      }
    }
    const pixels = new Pixels(size, size)
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const t = toTile(left + i + 0.5, top + j + 0.5)
      if (t.x < 0 || t.y < 0 || t.x >= MAP_SIZE || t.y >= MAP_SIZE) continue
      let color = colorAt(left + i, top + j, t.x, t.y)
      if (shaded[j * size + i]) color = ((color >> 1) & 0x7f7f7f) + ((color >> 3) & 0x1f1f1f) + 0x040804
      pixels.put(j * size + i, color)
    }
    pixels.save(scene, key)
  }
}
