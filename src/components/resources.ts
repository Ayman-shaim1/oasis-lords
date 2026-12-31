import food from '../assets/sprites/icon-food.png'
import gold from '../assets/sprites/icon-gold.png'
import stone from '../assets/sprites/icon-stone.png'
import wood from '../assets/sprites/icon-wood.png'
import type { Resource } from '../game/rules'

/** Nom et icône de chaque ressource, dans l'ordre d'affichage. */
export const RESOURCES: [Resource, string, string][] = [
  ['food', 'Nourriture', food], ['wood', 'Bois', wood], ['gold', 'Or', gold], ['stone', 'Pierre', stone],
]
