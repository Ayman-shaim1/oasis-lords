import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { GameScene } from '../game/GameScene'

/** Petite étiquette près du curseur : ce que le clic va faire. */
export function HoverLabel({ scene: { selection } }: { scene: GameScene }) {
  const text = useSyncExternalStore(selection.onHover, selection.getHover)
  const label = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const follow = (e: MouseEvent) => {
      // À gauche du curseur près du bord droit, pour rester dans l'écran
      const left = e.clientX > window.innerWidth - 260
      label.current!.style.transform = `translate(${e.clientX + (left ? -14 : 18)}px, ${e.clientY + 18}px) translateX(${left ? -100 : 0}%)`
    }
    window.addEventListener('mousemove', follow)
    return () => window.removeEventListener('mousemove', follow)
  }, [])

  return <div ref={label} className="ui hover-label" hidden={!text}>{text}</div>
}
