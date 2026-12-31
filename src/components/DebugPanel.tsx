import { useEffect, useState } from 'react'
import { DebugLayers, type LayerName } from '../game/DebugLayers'
import type { GameScene } from '../game/GameScene'
import { Overlay } from './Overlay'

const REFRESH_MS = 100
const LAYERS: [LayerName, string][] = [
  ['grid', 'Grille'], ['blocked', 'Cases bloquées'], ['starts', 'Départs'], ['paths', 'Chemins des unités'],
]

/** Débogueur (développement seulement) : bouton Debug ou touche F3. */
export default function DebugPanel({ scene }: { scene: GameScene }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<LayerName[]>([])
  const [info, setInfo] = useState('')
  const [layers, setLayers] = useState<DebugLayers | null>(null)

  useEffect(() => {
    const created = new DebugLayers(scene)
    setLayers(created)
    return () => created.destroy()
  }, [scene])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F3') return
      e.preventDefault()
      if (!e.repeat) setOpen(value => !value)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open || !layers) return
    const refresh = () => setInfo(layers.describe())
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(timer)
  }, [open, layers])

  useEffect(() => layers?.show(active), [layers, active])

  const toggle = (name: LayerName) =>
    setActive(names => (names.includes(name) ? names.filter(n => n !== name) : [...names, name]))

  return (
    <Overlay className="debug">
      <button type="button" onClick={() => setOpen(!open)}>Debug (F3)</button>
      {open && (
        <div className="debug-panel">
          <pre>{info}</pre>
          {LAYERS.map(([name, label]) => (
            <label key={name}>
              <input type="checkbox" checked={active.includes(name)} onChange={() => toggle(name)} />
              {label}
            </label>
          ))}
        </div>
      )}
    </Overlay>
  )
}
