import { lazy, Suspense, useState } from 'react'
import { CommandPanel } from './components/CommandPanel'
import { EndScreen } from './components/EndScreen'
import { FullscreenButton } from './components/FullscreenButton'
import { GameView } from './components/GameView'
import { HoverLabel } from './components/HoverLabel'
import { MiniMap } from './components/MiniMap'
import { ResourceBar } from './components/ResourceBar'
import { ZoomButtons } from './components/ZoomButtons'
import type { GameScene } from './game/GameScene'

// Débogueur : absent de la version finale (npm run build)
const DebugPanel = import.meta.env.DEV ? lazy(() => import('./components/DebugPanel')) : null

export function App() {
  const [scene, setScene] = useState<GameScene | null>(null)

  return (
    <>
      <GameView onScene={setScene} />
      {!scene && <p className="ui loading">Création de la carte…</p>}
      {scene && <ResourceBar scene={scene} />}
      {scene && <CommandPanel scene={scene} />}
      {scene && <MiniMap scene={scene} />}
      {scene && <HoverLabel scene={scene} />}
      {scene && <EndScreen scene={scene} />}
      {scene && <ZoomButtons scene={scene} />}
      {scene && <FullscreenButton />}
      {scene && DebugPanel && (
        <Suspense>
          <DebugPanel scene={scene} />
        </Suspense>
      )}
    </>
  )
}
