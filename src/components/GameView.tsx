import { useEffect, useRef } from 'react'
import type { GameScene } from '../game/GameScene'

interface Props {
  /** Appelé avec la scène quand le jeu est prêt, puis null à la fermeture. À garder stable. */
  onScene: (scene: GameScene | null) => void
}

/** Fait le lien entre React et Phaser : crée le jeu, puis le détruit. */
export function GameView({ onScene }: Props) {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    let destroy: (() => void) | undefined
    void import('../game/createGame').then(({ createGame }) => {
      if (!cancelled) destroy = createGame(container.current!, onScene)
    })
    return () => {
      cancelled = true
      destroy?.()
      onScene(null)
    }
  }, [onScene])

  return <div ref={container} className="game" />
}
