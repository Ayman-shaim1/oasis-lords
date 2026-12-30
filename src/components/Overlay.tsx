import type { ReactNode, SyntheticEvent } from 'react'

const stop = (e: SyntheticEvent) => e.stopPropagation()

/** Bloc d'interface posé sur le jeu : ses clics n'atteignent pas la carte. */
export function Overlay({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div className={`ui ${className}`} onMouseDown={stop} onTouchStart={stop}>
      {children}
    </div>
  )
}
