import { isWalkable, MAP_SIZE, type GameMap, type Point } from './map'

const SIZE = MAP_SIZE
const COUNT = SIZE * SIZE
const DIAGONAL = Math.SQRT2
const NEIGHBOURS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, DIAGONAL], [1, -1, DIAGONAL], [-1, 1, DIAGONAL], [-1, -1, DIAGONAL],
] as const

/** Recherche de chemin (A*) sur la grille. Logique pure, sans Phaser. */
export class Pathfinder {
  private map: GameMap
  private open = new Uint8Array(COUNT)
  /** Zone de chaque case : deux cases de même zone sont reliées à pied. */
  private region = new Int32Array(COUNT)

  // Réutilisés d'une recherche à l'autre ; `stamp` évite de les vider
  private cost = new Float32Array(COUNT)
  private score = new Float32Array(COUNT)
  private parent = new Int32Array(COUNT)
  private seen = new Uint32Array(COUNT)
  private closed = new Uint32Array(COUNT)
  private stamp = 0
  private heap: number[] = []

  /** Augmente quand la carte change, pour savoir quand redessiner. */
  version = 0

  constructor(map: GameMap) {
    this.map = map
    this.refresh()
  }

  /** À appeler quand des obstacles apparaissent ou disparaissent. */
  refresh() {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      this.open[y * SIZE + x] = Number(isWalkable(this.map, x, y))
    }
    this.region.fill(0)
    let label = 0
    const stack: number[] = []
    for (let start = 0; start < COUNT; start++) {
      if (!this.open[start] || this.region[start]) continue
      this.region[start] = ++label
      stack.push(start)
      while (stack.length) {
        const k = stack.pop()!, x = k % SIZE
        const visit = (n: number) => {
          if (this.open[n] && !this.region[n]) {
            this.region[n] = label
            stack.push(n)
          }
        }
        if (x > 0) visit(k - 1)
        if (x < SIZE - 1) visit(k + 1)
        if (k >= SIZE) visit(k - SIZE)
        if (k < COUNT - SIZE) visit(k + SIZE)
      }
    }
  }

  /** Libère une case (arbre coupé, mine vide) sans tout recalculer. */
  openTile({ x, y }: Point) {
    const k = y * SIZE + x
    if (this.open[k] || !isWalkable(this.map, x, y)) return
    this.open[k] = 1
    this.version++
    const around = new Set<number>()
    for (const [dx, dy] of NEIGHBOURS) {
      if ((!dx || !dy) && this.isOpen(x + dx, y + dy)) around.add(this.region[k + dy * SIZE + dx])
    }
    // Case encore entourée d'obstacles : une zone à elle seule
    const [label = COUNT + k, ...others] = around
    this.region[k] = label
    // La case relie des zones jusque-là séparées : elles n'en font plus qu'une
    if (others.length) for (let i = 0; i < COUNT; i++) if (others.includes(this.region[i])) this.region[i] = label
  }

  /** Vrai si on peut aller à pied de `from` à cette case. */
  canReach(from: Point, tile: Point) {
    return this.isOpen(tile.x, tile.y) && this.region[tileIndex(from)] === this.region[tileIndex(tile)]
  }

  isOpen(x: number, y: number) {
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE && this.open[y * SIZE + x] === 1
  }

  /**
   * Les `count` cases libres les plus proches de `target`, accessibles depuis
   * `from`. Un ordre donné sur un arbre ou sur l'eau mène donc juste à côté.
   */
  freeTilesNear(target: Point, count: number, from: Point, taken: Set<number> = new Set()): Point[] {
    const region = this.region[tileIndex(from)]
    const start = tileIndex(target)
    const found: Point[] = []
    const visited = new Uint8Array(COUNT)
    const queue = [start]
    visited[start] = 1
    for (let i = 0; i < queue.length && found.length < count; i++) {
      const k = queue[i], x = k % SIZE, y = (k - x) / SIZE
      if (this.region[k] === region && !taken.has(k)) found.push({ x, y })
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx, ny = y + dy, n = ny * SIZE + nx
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || visited[n]) continue
        visited[n] = 1
        queue.push(n)
      }
    }
    return found
  }

  /**
   * Chemin entre une position (en cases, décimale) et une case. Renvoie les
   * centres de cases où tourner, ou null si la case est inaccessible.
   */
  find(from: Point, to: Point): Point[] | null {
    const start = tileIndex(from), goal = tileIndex(to)
    if (!this.open[goal] || this.region[start] !== this.region[goal]) return null
    const gx = goal % SIZE, gy = Math.floor(goal / SIZE)
    const stamp = ++this.stamp
    const estimate = (x: number, y: number) => {
      const dx = Math.abs(x - gx), dy = Math.abs(y - gy)
      return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy)
    }
    this.heap.length = 0
    this.cost[start] = 0
    this.score[start] = 0
    this.parent[start] = -1
    this.seen[start] = stamp
    this.push(start)

    while (this.heap.length) {
      const k = this.pop()
      if (k === goal) return this.smooth(from, this.trace(goal))
      if (this.closed[k] === stamp) continue
      this.closed[k] = stamp
      const x = k % SIZE, y = (k - x) / SIZE
      for (const [dx, dy, step] of NEIGHBOURS) {
        const nx = x + dx, ny = y + dy, n = ny * SIZE + nx
        if (!this.isOpen(nx, ny) || this.closed[n] === stamp) continue
        // En diagonale, ne pas couper le coin d'un obstacle
        if (dx && dy && (!this.isOpen(nx, y) || !this.isOpen(x, ny))) continue
        const cost = this.cost[k] + step
        if (this.seen[n] === stamp && cost >= this.cost[n]) continue
        this.seen[n] = stamp
        this.cost[n] = cost
        this.score[n] = cost + estimate(nx, ny)
        this.parent[n] = k
        this.push(n)
      }
    }
    return null
  }

  private trace(goal: number) {
    const tiles: Point[] = []
    for (let k = goal; k !== -1; k = this.parent[k]) {
      tiles.push({ x: (k % SIZE) + 0.5, y: Math.floor(k / SIZE) + 0.5 })
    }
    return tiles.reverse()
  }

  /** Remplace les escaliers de cases par des lignes droites. */
  private smooth(from: Point, tiles: Point[]) {
    const out: Point[] = []
    let anchor = from
    for (let i = 1; i < tiles.length; i++) {
      if (this.clearLine(anchor, tiles[i])) continue
      anchor = tiles[i - 1]
      out.push(anchor)
    }
    out.push(tiles[tiles.length - 1])
    return out
  }

  /** Vrai si on peut marcher en ligne droite de a à b. */
  clearLine(a: Point, b: Point) {
    let x = Math.floor(a.x), y = Math.floor(a.y)
    const endX = Math.floor(b.x), endY = Math.floor(b.y)
    const dx = b.x - a.x, dy = b.y - a.y
    const sx = Math.sign(dx), sy = Math.sign(dy)
    const stepX = Math.abs(1 / dx), stepY = Math.abs(1 / dy)
    let nextX = dx === 0 ? Infinity : (sx > 0 ? x + 1 - a.x : a.x - x) * stepX
    let nextY = dy === 0 ? Infinity : (sy > 0 ? y + 1 - a.y : a.y - y) * stepY
    for (let guard = 0; guard < SIZE * 3; guard++) {
      if (!this.isOpen(x, y)) return false
      if (x === endX && y === endY) return true
      if (Math.abs(nextX - nextY) < 1e-6) {
        // Passage exact par un coin : les deux cases voisines doivent être libres
        if (!this.isOpen(x + sx, y) || !this.isOpen(x, y + sy)) return false
        x += sx
        y += sy
        nextX += stepX
        nextY += stepY
      } else if (nextX < nextY) {
        x += sx
        nextX += stepX
      } else {
        y += sy
        nextY += stepY
      }
    }
    return false
  }

  // Tas binaire : la case au plus petit score en premier
  private push(k: number) {
    const { heap, score } = this
    let i = heap.push(k) - 1
    while (i > 0) {
      const up = (i - 1) >> 1
      if (score[heap[up]] <= score[k]) break
      heap[i] = heap[up]
      i = up
    }
    heap[i] = k
  }

  private pop() {
    const { heap, score } = this
    const top = heap[0], k = heap.pop()!
    if (heap.length) {
      let i = 0
      for (;;) {
        let child = i * 2 + 1
        if (child >= heap.length) break
        if (child + 1 < heap.length && score[heap[child + 1]] < score[heap[child]]) child++
        if (score[heap[child]] >= score[k]) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = k
    }
    return top
  }
}

/** Indice de la case contenant ce point (ramené dans la carte). */
export function tileIndex(p: Point) {
  const clamp = (v: number) => Math.min(SIZE - 1, Math.max(0, Math.floor(v)))
  return clamp(p.y) * SIZE + clamp(p.x)
}
