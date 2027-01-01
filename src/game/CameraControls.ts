import * as Phaser from 'phaser'
import { MAX_ZOOM, MIN_ZOOM, START_ZOOM } from './config'
import { WORLD_H, WORLD_W } from './iso'

const SPEED = 1000 // pixels écran par seconde
const EDGE = 26 // largeur de la bande de défilement au bord de l'écran
// Hors plein écran, le curseur dépasse souvent le bord : on continue un instant
const OUTSIDE_MS = 1200

const PINCH = 1.35 // écartement des doigts pour changer de zoom

/** Caméra façon Age of Empires II : curseur au bord de l'écran, flèches, clic du milieu, molette. Au doigt : glisser, pincer. */
export class CameraControls {
  private scene: Phaser.Scene
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys
  private wheel = 0
  private pinch = 0 // écart entre les deux doigts au dernier changement
  /** Vrai quand un doigt trace un rectangle au lieu de déplacer la carte. */
  boxing = false
  /** Position du curseur dans la fenêtre ; null = ne pas défiler. */
  private cursor: { x: number; y: number; leftAt: number } | null = null
  private listeners = new Set<() => void>()

  constructor(scene: Phaser.Scene) {
    this.scene = scene
    scene.cameras.main.setZoom(START_ZOOM)
    this.cursors = scene.input.keyboard!.createCursorKeys()
    this.trackCursor()
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.pinching()) return
      const sliding = p.wasTouch && p.isDown && !this.boxing && p.getDistance() > 6
      if (!sliding && !p.middleButtonDown()) return
      const { zoom } = scene.cameras.main
      this.move((p.prevPosition.x - p.x) / zoom, (p.prevPosition.y - p.y) / zoom)
    })
    scene.input.addPointer(1) // deuxième doigt
    // Garder le même endroit au centre quand l'écran tourne ou change de taille
    scene.scale.on('resize', (size: Phaser.Structs.Size, _b: unknown, _d: unknown, width: number, height: number) => {
      const cam = scene.cameras.main
      cam.setScroll(cam.scrollX + (width - size.width) / 2, cam.scrollY + (height - size.height) / 2)
    })
    scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.wheel += dy
      if (Math.abs(this.wheel) < 80) return
      this.changeZoom(-Math.sign(this.wheel))
      this.wheel = 0
    })
  }

  /** Deux doigts : les écarter ou les rapprocher change le zoom. */
  private pinching() {
    const { pointer1, pointer2 } = this.scene.input
    if (!pointer1.isDown || !pointer2?.isDown) {
      this.pinch = 0
      return false
    }
    const distance = Math.hypot(pointer1.x - pointer2.x, pointer1.y - pointer2.y)
    this.pinch ||= distance
    const step = distance > this.pinch * PINCH ? 1 : distance < this.pinch / PINCH ? -1 : 0
    if (step) {
      this.pinch = distance
      this.changeZoom(step)
    }
    return true
  }

  private trackCursor() {
    const listening = new AbortController()
    const { signal } = listening
    window.addEventListener('mousemove', e => {
      const onInterface = e.target instanceof Element && e.target.closest('.ui') !== null
      this.cursor = onInterface ? null : { x: e.clientX, y: e.clientY, leftAt: Infinity }
    }, { signal })
    document.documentElement.addEventListener('mouseleave', e => {
      this.cursor = { x: e.clientX, y: e.clientY, leftAt: performance.now() }
    }, { signal })
    window.addEventListener('blur', () => { this.cursor = null }, { signal })
    this.scene.events.once(Phaser.Scenes.Events.DESTROY, () => listening.abort())
  }

  /** Sens du défilement demandé par le curseur : -1, 0 ou 1 sur chaque axe. */
  private edgeDirection() {
    const { cursor } = this
    if (!cursor || this.scene.input.activePointer.middleButtonDown()) return [0, 0]
    if (performance.now() - cursor.leftAt > OUTSIDE_MS) return [0, 0]
    const axis = (v: number, size: number) => Number(v > size - EDGE) - Number(v < EDGE)
    const area = this.scene.game.canvas.getBoundingClientRect()
    return [axis(cursor.x - area.left, area.width), axis(cursor.y - area.top, area.height)]
  }

  /** Vrai si le curseur est sur la carte, pas sur un bouton ni hors de la page. */
  get overMap() {
    return this.cursor?.leftAt === Infinity
  }

  // Lecture du zoom par React (useSyncExternalStore)
  getZoom = () => this.scene.cameras.main?.zoom ?? START_ZOOM
  onZoomChange = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  changeZoom(step: number) {
    // Zoom entier pour garder des pixels nets
    const cam = this.scene.cameras.main
    cam.setZoom(Phaser.Math.Clamp(cam.zoom + step, MIN_ZOOM, MAX_ZOOM))
    this.listeners.forEach(listener => listener())
  }

  /** Centre la caméra sur un point du monde, sans sortir de la carte. */
  lookAt(x: number, y: number) {
    const { midPoint } = this.scene.cameras.main
    this.move(x - midPoint.x, y - midPoint.y)
  }

  private move(dx: number, dy: number) {
    const cam = this.scene.cameras.main
    // Le centre de l'écran reste toujours à l'intérieur du losange
    let x = cam.scrollX + cam.width / 2 + dx - WORLD_W / 2
    let y = cam.scrollY + cam.height / 2 + dy - WORLD_H / 2
    const outside = Math.abs(x) / (WORLD_W / 2) + Math.abs(y) / (WORLD_H / 2)
    if (outside > 1) {
      x /= outside
      y /= outside
    }
    cam.centerOn(x + WORLD_W / 2, y + WORLD_H / 2)
  }

  update(delta: number) {
    const { left, right, up, down } = this.cursors
    const [edgeX, edgeY] = this.edgeDirection()
    const dx = Number(right.isDown) - Number(left.isDown) + edgeX
    const dy = Number(down.isDown) - Number(up.isDown) + edgeY
    if (!dx && !dy) return
    const step = (SPEED * delta) / 1000 / this.scene.cameras.main.zoom
    this.move(Math.sign(dx) * step, Math.sign(dy) * step)
  }
}
