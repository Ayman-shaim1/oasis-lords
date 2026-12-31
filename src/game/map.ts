// Génération de la carte : logique pure, sans dépendance à Phaser.
//
// Tout est tiré au sort à partir de la graine : lacs, rivières, déserts, forêts,
// or et pierre. Chaque camp a les mêmes ressources garanties près de lui
// (voir HOME_DEPOSITS), à des endroits différents à chaque partie.

// Repères d'Age of Empires II : 120 minuscule, 200 normale, 240 géante.
export const MAP_SIZE = 320

export const GRASS = 0
export const SAND = 1
export const WATER = 2
export const ROAD = 3
export const BRIDGE = 4

export const NOTHING = 0
export const TREE = 1
export const PALM = 2
export const BOULDER = 3
export const CRAG = 4 // rochers gris
export const CLIFF = 5 // falaises du désert
export const GOLD = 6
export const TOWN_CENTER = 7 // posé par World
export const STONE = 8
export const HOUSE = 9 // posé par World
export const FARM = 10 // posé par World ; on peut marcher dedans

// Décor sans effet sur les déplacements
export const BUSH = 1
export const FLOWERS = 2
export const REEDS = 3
export const LILY = 4

// Essences : chaque forêt a la sienne
export const SPECIES = ['chêne', 'chêne sombre', 'acacia', 'palmier', 'mixte'] as const

// Quantités pour une carte de 320 x 320, ajustées selon MAP_SIZE
const FOREST_COUNT = 165
const FOREST_DENSITY = 0.85 // arbres serrés (0 à 1)
const POND_COUNT = 6
const NEUTRAL_DEPOSITS: Record<DepositKind, number> = {
  goldVein: 9, goldMine: 5, stoneField: 9, stoneMountain: 7,
}
// Garanti à chaque camp : type et distance (min, max) en cases
const HOME_DEPOSITS: [DepositKind, number, number][] = [
  ['goldVein', 16, 21], ['stoneField', 17, 23], ['goldMine', 33, 45], ['stoneMountain', 35, 48],
]
const SMALL_DEPOSIT_MINES = 4
const HOME_FORESTS = 3
const START_CLEAR_RADIUS = 12

export type DepositKind = 'goldVein' | 'goldMine' | 'stoneField' | 'stoneMountain'
export interface Deposit { x: number; y: number; r: number; kind: DepositKind }
export interface Point { x: number; y: number }

/** Mine de 2 x 2 cases ; (x, y) est le coin commun aux quatre cases. */
export interface Mine extends Point { kind: typeof GOLD | typeof STONE }
export const mineTiles = ({ x, y }: Point) => [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]
export type Field = (x: number, y: number) => number

export interface GameMap {
  seed: number
  terrain: number[][] // [y][x] : GRASS, SAND, WATER, ROAD ou BRIDGE
  objects: number[][] // [y][x] : NOTHING, TREE, PALM...
  decor: number[][]
  species: number[][] // essence des arbres, voir SPECIES
  mines: Mine[]
  deposits: Deposit[] // les premiers sont ceux garantis aux camps
  starts: [Point, Point]
  bridges: Point[]
  waterfall: Point
  fields: {
    water: Field // distance à la rive, négative dans l'eau
    road: Field // distance au bord du chemin, négative dessus
    desert: Field // négative dans le désert
  }
}

/** Générateur aléatoire reproductible : même graine, même carte. */
export function createRandom(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), s | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Nombre pseudo-aléatoire stable (0 à 1) pour une case : varie les sprites. */
export function tileHash(x: number, y: number, salt = 0) {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(salt, 951274213)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const emptyGrid = () =>
  Array.from({ length: MAP_SIZE }, () => new Array<number>(MAP_SIZE).fill(0))

export function isWalkable(map: GameMap, x: number, y: number) {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE
    && map.terrain[y][x] !== WATER && (map.objects[y][x] === NOTHING || map.objects[y][x] === FARM)
}

/** Bruit doux entre -1 et 1. */
function createNoise(random: () => number, cell: number): Field {
  const n = Math.ceil(MAP_SIZE / cell) + 3
  const v = Array.from({ length: n }, () => Array.from({ length: n }, () => random() * 2 - 1))
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x, y) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell)
    const tx = smooth(x / cell - cx), ty = smooth(y / cell - cy)
    const top = v[cy][cx] * (1 - tx) + v[cy][cx + 1] * tx
    const bottom = v[cy + 1][cx] * (1 - tx) + v[cy + 1][cx + 1] * tx
    return top * (1 - ty) + bottom * ty
  }
}

// Un champ est stocké avec 2 points par case, puis interpolé à la lecture.
const FIELD_N = MAP_SIZE * 2 + 1
const FAR = 16 // au-delà, la distance exacte ne sert à rien

const blankField = () => new Float32Array(FIELD_N * FIELD_N).fill(FAR)

function sampler(data: Float32Array): Field {
  return (x, y) => {
    const u = Math.min(Math.max(x * 2, 0), FIELD_N - 1.001)
    const v = Math.min(Math.max(y * 2, 0), FIELD_N - 1.001)
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * FIELD_N + i
    return (data[k] * (1 - a) + data[k + 1] * a) * (1 - b)
      + (data[k + FIELD_N] * (1 - a) + data[k + FIELD_N + 1] * a) * b
  }
}

/** Applique une distance sur un rectangle du champ, en gardant la plus petite. */
function stamp(data: Float32Array, x0: number, y0: number, x1: number, y1: number, fn: Field) {
  const clamp = (v: number) => Math.min(Math.max(v, 0), FIELD_N - 1)
  const i0 = clamp(Math.floor((x0 - FAR) * 2)), i1 = clamp(Math.ceil((x1 + FAR) * 2))
  const j0 = clamp(Math.floor((y0 - FAR) * 2)), j1 = clamp(Math.ceil((y1 + FAR) * 2))
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * FIELD_N + i
    data[k] = Math.min(data[k], fn(i / 2, j / 2))
  }
}

function stampCircles(data: Float32Array, circles: Circle[]) {
  for (const c of circles) {
    stamp(data, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r, (x, y) => Math.hypot(x - c.x, y - c.y) - c.r)
  }
}

function stampLine(data: Float32Array, line: Point[], halfWidth: number) {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1]
    const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy || 1
    stamp(data, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), (x, y) => {
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / length2))
      const ex = x - a.x - dx * t, ey = y - a.y - dy * t
      return Math.sqrt(ex * ex + ey * ey) - halfWidth
    })
  }
}

/** Courbe lissée passant par les points donnés. */
function curve(points: Point[]) {
  const out: Point[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)], p1 = points[i]
    const p2 = points[i + 1], p3 = points[Math.min(i + 2, points.length - 1)]
    const steps = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3))
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const at = (k: 'x' | 'y') => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t
        + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t
        + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t)
      out.push({ x: at('x'), y: at('y') })
    }
  }
  out.push(points[points.length - 1])
  return out
}

interface Circle extends Point { r: number }

/** Renvoie null si le tirage donne une carte injouable. */
function build(seed: number, attempt: number): GameMap | null {
  const random = createRandom(seed + attempt * 7919)
  const between = (min: number, max: number) => min + random() * (max - min)
  const sign = () => (random() < 0.5 ? -1 : 1)
  const size = MAP_SIZE, last = size - 1
  const u = (percent: number) => (percent * size) / 100 // pourcentage -> cases
  const scaled = (count: number) => Math.round(count * (size / 320) ** 2)
  const flipPoint = (p: Point) => ({ x: size - p.x, y: size - p.y })

  const wobble = createNoise(random, 4)
  const wide = createNoise(random, 11)

  const start = (): Point => ({ x: Math.round(u(between(16, 24))), y: Math.round(u(between(76, 84))) })
  const second = start()
  const starts: [Point, Point] = [start(), { x: last - second.x, y: last - second.y }]

  // --- Lacs, rivières, routes et déserts -------------------------------------
  // La carte a deux moitiés (haut et bas), tirées séparément. Celle du bas est
  // calculée comme celle du haut, puis retournée.
  const lakes = blankField(), rivers = blankField(), roads = blankField()
  const bridges: Point[] = []
  const roadLines: Point[][] = []
  let waterfall: Point = { x: 0, y: 0 }
  const deserts: { edge: (y: number) => number; gap: number; flip: boolean }[] = []

  for (const flip of [false, true]) {
    const place = (p: Point) => (flip ? flipPoint(p) : p)
    const [from, to] = flip ? [flipPoint(starts[1]), flipPoint(starts[0])] : starts

    const center = { x: u(between(34, 40)), y: u(between(34, 40)) }
    const r = u(between(2.8, 4.6))
    const circles: Circle[] = [{ ...center, r }]
    for (let i = 0, n = 3 + Math.floor(random() * 3); i < n; i++) {
      // Partout sauf du côté de la cascade
      const a = Math.PI / 4 + between(-2, 2)
      circles.push({
        x: center.x + Math.cos(a) * r * 0.85, y: center.y + Math.sin(a) * r * 0.85, r: r * between(0.4, 0.7),
      })
    }
    stampCircles(lakes, circles.map(c => ({ ...place(c), r: c.r })))

    const reach = (r + 0.5) * Math.SQRT1_2
    const falls = { x: center.x - reach, y: center.y - reach }
    const along = u(between(15, 22)), offset = u(between(-3, 3))
    const bridge = { x: along + offset, y: along - offset }
    const bend = u(between(1.5, 3.5)) * sign(), exit = u(between(-4, 4))
    const half = { x: (falls.x + bridge.x) / 2, y: (falls.y + bridge.y) / 2 }
    const river = curve([
      center, falls, { x: falls.x - 4, y: falls.y - 4 },
      { x: half.x + bend, y: half.y - bend },
      { x: bridge.x + 4, y: bridge.y + 4 }, { x: bridge.x - 4, y: bridge.y - 4 },
      { x: bridge.x * 0.45 - bend * 0.7, y: bridge.y * 0.45 + bend * 0.7 },
      { x: -4 + exit, y: -4 - exit },
    ])
    stampLine(rivers, river.map(place), 1.3)
    bridges.push(place(bridge))
    if (!flip) waterfall = falls

    const middle = u(between(38, 52)), depth = u(between(9, 17)), spread = u(between(12, 19))
    const edge = (y: number) => depth * Math.exp(-(((y - middle) / spread) ** 2)) - 5
    deserts.push({ edge, gap: middle + between(-8, 8), flip })

    // Boucle passant par le pont, à l'écart du désert
    const beside = (percent: number) => {
      const y = u(percent)
      return { x: Math.max(edge(y) + u(between(4, 7)), u(between(14, 22))), y }
    }
    roadLines.push(curve([
      from, beside(between(58, 64)), beside(between(42, 48)), beside(between(29, 33)),
      { x: bridge.x - 7, y: bridge.y + 7 }, bridge, { x: bridge.x + 7, y: bridge.y - 7 },
      { x: u(between(32, 38)), y: u(between(14, 20)) },
      { x: u(between(46, 52)), y: u(between(17, 24)) },
      { x: u(between(60, 66)), y: u(between(15, 24)) }, to,
    ]).map(place))
  }

  // Grande route par le centre
  const sway = (percent: number, amount: number) => {
    const o = u(between(-amount, amount))
    return { x: u(percent) + o, y: u(100 - percent) + o }
  }
  roadLines.push(curve([starts[0], sway(30, 5), sway(41, 2.5), sway(50, 1.2), sway(59, 2.5), sway(70, 5), starts[1]]))
  roadLines.forEach(line => stampLine(roads, line, 0.9))
  stampCircles(roads, starts.map(s => ({ x: s.x + 0.5, y: s.y + 0.5, r: 5 })))

  const desertData = blankField()
  for (let j = 0; j < FIELD_N; j++) for (let i = 0; i < FIELD_N; i++) {
    const k = j * FIELD_N + i, x = i / 2, y = j / 2
    const rough = wobble(x, y), broad = wide(x, y)
    desertData[k] = Math.min(
      x - deserts[0].edge(y), size - x - deserts[1].edge(size - y)) + broad * 2.5 + rough * 0.6
    roads[k] += rough * 0.3
    rivers[k] += rough * 0.3
    lakes[k] += rough * 0.8 + broad * 0.8
  }
  const desert = sampler(desertData), road = sampler(roads)

  // --- Placement au hasard, sans chevauchement -------------------------------
  const taken: Circle[] = []
  const startDistance = (x: number, y: number) =>
    Math.min(...starts.map(s => Math.hypot(x - s.x - 0.5, y - s.y - 0.5)))
  const lakeField = sampler(lakes), riverField = sampler(rivers)
  const isFree = (x: number, y: number, r: number, gap: number) =>
    x > r + 3 && y > r + 3 && x < size - r - 3 && y < size - r - 3
    && road(x, y) > Math.min(r + 2, 12)
    && lakeField(x, y) > Math.min(r + 3, 12) && riverField(x, y) > Math.min(r + 3, 12)
    && Math.abs(desert(x, y)) > r + 2
    && taken.every(t => Math.hypot(t.x - x, t.y - y) > t.r + r + gap)

  const anywhere = () => ({ x: between(0, size), y: between(0, size) })
  const around = (s: Point, min: number, max: number) => () => {
    const a = between(0, Math.PI * 2), d = between(min, max)
    return { x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d }
  }
  const find = (candidate: () => Point, r: number, gap: number, ok: Field = () => 1): Point | null => {
    for (let i = 0; i < 400; i++) {
      const p = candidate()
      if (isFree(p.x, p.y, r, gap) && ok(p.x, p.y) > 0) return p
    }
    return null
  }
  /** Forme irrégulière : un cercle principal et quelques lobes. */
  const blob = (p: Point, r: number, lobes: number): Circle[] => {
    const out = [{ ...p, r: r * 0.75 }]
    for (let i = 0; i < lobes; i++) {
      const a = between(0, Math.PI * 2), d = r * between(0.4, 0.75)
      out.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, r: r * between(0.35, 0.6) })
    }
    return out
  }
  const eachTile = (circles: Circle[], margin: number, fn: (x: number, y: number, d: number) => void) => {
    const x0 = Math.min(...circles.map(c => c.x - c.r)) - margin, x1 = Math.max(...circles.map(c => c.x + c.r)) + margin
    const y0 = Math.min(...circles.map(c => c.y - c.r)) - margin, y1 = Math.max(...circles.map(c => c.y + c.r)) + margin
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(last, y1); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(last, x1); x++) {
        fn(x, y, Math.min(...circles.map(c => Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) - c.r)))
      }
    }
  }

  const terrain = emptyGrid(), objects = emptyGrid(), decor = emptyGrid(), species = emptyGrid()
  const kept = emptyGrid() // cases dégagées autour des gisements

  // Gisements : d'abord ceux des camps, puis le reste au hasard
  const deposits: Deposit[] = []
  const mines: Mine[] = []
  const radius: Record<DepositKind, [number, number]> = {
    goldVein: [2, 2.6], goldMine: [4, 6.5], stoneField: [2.2, 3], stoneMountain: [4, 7],
  }
  const addDeposit = (kind: DepositKind, candidate: () => Point, gap: number, ok?: Field) => {
    const r = between(...radius[kind])
    const p = find(candidate, r, gap, ok)
    if (!p) return false
    taken.push({ ...p, r })
    deposits.push({ ...p, r, kind })
    const big = r > 3.5
    const gold = kind === 'goldVein' || kind === 'goldMine'
    const facing = Math.PI / 4 + between(-0.7, 0.7), arc = between(1.2, 2)
    const shape = blob(p, r, big ? 4 : 2)
    eachTile(shape, 5, (x, y, d) => { if (d < 3.5) kept[y][x] = 1 })

    // Une mine occupe 2 x 2 cases ; elles sont rangées côte à côte
    const spots: { x: number; y: number; d: number }[] = []
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
      const x = Math.round(p.x) + i * 2, y = Math.round(p.y) + j * 2
      spots.push({ x, y, d: Math.min(...shape.map(c => Math.hypot(x - c.x, y - c.y) - c.r)) })
    }
    // Petits gisements : toujours le même nombre de mines, pour l'équité
    const chosen = big ? spots.filter(m => m.d < 0) : spots.sort((a, b) => a.d - b.d).slice(0, SMALL_DEPOSIT_MINES)
    for (const m of chosen) {
      // Dans une montagne, l'or affleure sur un côté, visible par le joueur
      const angle = Math.atan2(m.y - p.y, m.x - p.x) - facing
      const front = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < arc
      const content = gold && (!big || (m.d > -2.4 && front)) ? GOLD : STONE
      for (const [x, y] of mineTiles(m)) objects[y][x] = content
      mines.push({ x: m.x, y: m.y, kind: content })
    }
    return true
  }
  for (const [kind, min, max] of HOME_DEPOSITS) {
    for (const s of starts) if (!addDeposit(kind, around(s, min, max), 2)) return null
  }
  const guaranteed = deposits.length
  const awayFromCamps: Field = (x, y) => startDistance(x, y) - 50
  for (let i = 0; i < 2; i++) { // une mine dans chaque désert, si la place existe
    addDeposit('goldMine', anywhere, 4, (x, y) => ((x < size / 2) === (i === 0) ? -desert(x, y) - 5 : -1))
  }
  for (const kind of Object.keys(NEUTRAL_DEPOSITS) as DepositKind[]) {
    for (let i = 0; i < scaled(NEUTRAL_DEPOSITS[kind]); i++) addDeposit(kind, anywhere, 12, awayFromCamps)
  }

  // Petits étangs
  const ponds: Circle[] = []
  for (let i = 0; i < scaled(POND_COUNT); i++) {
    const r = between(3.5, 6.5)
    const p = find(anywhere, r + 2, 8, (x, y) => Math.min(startDistance(x, y) - 28, desert(x, y) - r - 4))
    if (!p) continue
    taken.push({ ...p, r })
    ponds.push(...blob(p, r, 4))
  }
  stampCircles(lakes, ponds)
  const water: Field = (x, y) => Math.min(lakeField(x, y), riverField(x, y))

  // Forêts : massifs de taille, de forme et d'essence variées ; ils peuvent se toucher
  const forest = emptyGrid() // 0 = rien, sinon essence + 1 ; négatif = lisière
  const addForest = (p: Point, r: number) => {
    const kind = Math.floor(random() * SPECIES.length) + 1
    eachTile(blob(p, r, 5), 3, (x, y, d) => {
      const e = d + wide(x, y) * 2 + wobble(x, y)
      if (e < 0 && forest[y][x] === 0) forest[y][x] = e > -1.2 ? -kind : kind
    })
  }
  for (const s of starts) for (let i = 0; i < HOME_FORESTS; i++) {
    const p = find(around(s, 18, 28), 4, 0)
    if (p) addForest(p, between(5, 8))
  }
  for (let i = 0; i < scaled(FOREST_COUNT); i++) {
    const p = anywhere()
    const r = 5 + random() ** 1.6 * 15
    if (startDistance(p.x, p.y) > r + 18) addForest(p, r)
  }

  // --- Remplissage case par case ----------------------------------------------
  for (let ty = 0; ty < size; ty++) for (let tx = 0; tx < size; tx++) {
    const x = tx + 0.5, y = ty + 0.5
    const w = water(x, y), r = road(x, y), d = desert(x, y)
    const roll = random(), roll2 = random()

    let ground = GRASS
    if (w < 0) {
      const onBridge = r < 0.3 && bridges.some(b => Math.hypot(b.x - x, b.y - y) < 5)
      ground = onBridge ? BRIDGE : WATER
    } else if (r < 0) ground = ROAD
    else if (d < 0) ground = SAND
    terrain[ty][tx] = ground

    if (w < 0) {
      objects[ty][tx] = NOTHING
      if (ground === WATER && w < -0.9 && w > -3 && roll < 0.07) decor[ty][tx] = LILY
      else if (ground === WATER && w > -0.4 && r > 2 && roll < 0.2) decor[ty][tx] = REEDS
      continue
    }
    if (r < 0.7) {
      objects[ty][tx] = NOTHING
      continue
    }
    if (objects[ty][tx] !== NOTHING || startDistance(x, y) < START_CLEAR_RADIUS) continue

    const lakeDistance = lakeField(x, y)
    // Rochers de part et d'autre de la cascade
    const across = Math.abs((x - waterfall.x) - (y - waterfall.y))
    const down = (x - waterfall.x + y - waterfall.y) / 2
    const cliffs = Math.abs(d) < 1.1
      && Math.abs((x < size / 2 ? y - deserts[0].gap : size - y - deserts[1].gap)) > 4
    // Pas de grand arbre juste devant un chemin : il le cacherait
    const hidesRoad = road(x - 1.3, y - 1.3) < 0.3
    const grove = forest[ty][tx]

    let object = NOTHING, extra = NOTHING
    if (across > 2.2 && across < 7 && down > -2 && down < 0.8) object = CRAG
    else if (cliffs) object = CLIFF
    else if (d < 0) {
      if (kept[ty][tx]) continue
      if (roll < 0.012) object = BOULDER
      else if (roll < 0.025) object = PALM
      else if (roll < 0.06) extra = BUSH
    } else if (w < 0.9 && roll < (lakeDistance < 2 ? 0.4 : 0.22)) object = BOULDER
    else if (w > 0.5 && lakeDistance < 6 && roll < 0.2) object = PALM
    else if (w < 1.2 && roll2 < 0.3) extra = REEDS
    else if (kept[ty][tx]) extra = roll2 < 0.08 ? BUSH : NOTHING
    else if (grove !== 0 && lakeDistance > 4 && w > 1.6 && !hidesRoad) {
      if (roll < (grove < 0 ? 0.55 : FOREST_DENSITY)) object = TREE
      species[ty][tx] = Math.abs(grove) - 1
    } else if (roll < 0.022 && !hidesRoad) {
      object = TREE
      species[ty][tx] = SPECIES.length - 1
    } else if (roll < 0.026) object = BOULDER
    else if (roll2 < 0.045) extra = BUSH
    else if (roll2 < 0.075) extra = FLOWERS

    objects[ty][tx] = object
    decor[ty][tx] = extra
  }

  const map: GameMap = {
    seed, terrain, objects, decor, species, mines, deposits, starts, bridges, waterfall,
    fields: { water, road, desert },
  }

  // Jouable : aucune route sous l'eau, camps reliés, ressources garanties accessibles
  const flooded = roadLines.some(line => line.some(p =>
    water(p.x, p.y) < 0.4 && bridges.every(b => Math.hypot(b.x - p.x, b.y - p.y) > 5)))
  if (flooded) return null
  const reached = reachableFrom(map, starts[0])
  const nearReached = (p: Circle) => {
    let ok = false
    eachTile([{ ...p, r: p.r + 2 }], 0, (x, y) => { if (reached[y * size + x]) ok = true })
    return ok
  }
  if (!reached[starts[1].y * size + starts[1].x]) return null
  return deposits.slice(0, guaranteed).every(nearReached) ? map : null
}

/** Cases accessibles à pied depuis un point (1 = accessible). */
export function reachableFrom(map: GameMap, from: Point) {
  const seen = new Uint8Array(MAP_SIZE * MAP_SIZE)
  const stack = [from.y * MAP_SIZE + from.x]
  seen[stack[0]] = 1
  while (stack.length) {
    const k = stack.pop()!, x = k % MAP_SIZE, y = (k - x) / MAP_SIZE
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny * MAP_SIZE + nx
      if (isWalkable(map, nx, ny) && !seen[n]) {
        seen[n] = 1
        stack.push(n)
      }
    }
  }
  return seen
}

export function generateMap(seed: number): GameMap {
  for (let attempt = 0; attempt < 100; attempt++) {
    const map = build(seed, attempt)
    if (map) return map
  }
  throw new Error(`Aucune carte jouable pour la graine ${seed}`)
}
