import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { GameScene } from '../game/GameScene'
import { Minimap } from '../game/minimap'
import { Overlay } from './Overlay'

const REFRESH_MS = 100

/** Mini-carte : cliquer ou glisser dessus déplace la caméra. */
export function MiniMap({ scene }: { scene: GameScene }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [map] = useState(() => new Minimap(scene))

  useEffect(() => {
    const draw = () => map.draw(canvas.current!)
    draw()
    const timer = setInterval(draw, REFRESH_MS)
    return () => clearInterval(timer)
  }, [map])

  const go = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    else if (!e.buttons) return
    const area = e.currentTarget.getBoundingClientRect()
    map.goTo((e.clientX - area.left) / area.width, (e.clientY - area.top) / area.height)
    map.draw(e.currentTarget)
  }

  return (
    <Overlay className="minimap">
      <canvas ref={canvas} width={560} height={280} aria-label="Mini-carte" onPointerDown={go} onPointerMove={go} />
    </Overlay>
  )
}
