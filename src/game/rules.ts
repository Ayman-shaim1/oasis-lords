// Réglages du jeu : coûts, durées, forces. À modifier ici pour équilibrer.
export type Resource = 'food' | 'wood' | 'gold' | 'stone'
export type Stock = Readonly<Record<Resource, number>>
export type Cost = Partial<Stock>

export const START_STOCK: Stock = { food: 100, wood: 150, gold: 100, stone: 0 }

// Récolte
export const CARRY_MAX = 10
export const GATHER_PER_SECOND: Record<Resource, number> = { wood: 0.8, gold: 0.8, stone: 0.8, food: 0.6 }
export const SEARCH_RADIUS = 20 // cases : recherche d'un autre arbre ou d'une autre mine
export const AMOUNTS: Record<Resource, number> = {
  wood: 100, gold: 800, stone: 350, food: Infinity, // un champ ne s'épuise pas
}

/** Aspect d'une ressource : 0 intacte, puis entamée (deux états pour une mine). */
export function sourceStage(kind: Resource, left: number) {
  const part = left / AMOUNTS[kind]
  if (kind === 'food') return 0
  if (kind === 'wood') return part > 0.6 ? 0 : 1
  return part > 0.66 ? 0 : part > 0.33 ? 1 : 2
}

// Bâtiments. `half` : moitié du côté, en cases ; `seconds` : pour un seul bâtisseur ;
// `room` : places de population.
export type BuildKind = 'house' | 'farm' | 'barracks' | 'lumberCamp' | 'miningCamp' | 'market'
export type BuildingKind = 'town' | BuildKind
export const BUILDINGS: Record<BuildingKind, { cost: Cost; half: number; seconds: number; hp: number; room: number }> = {
  town: { cost: {}, half: 2, seconds: 100, hp: 800, room: 5 },
  house: { cost: { wood: 30 }, half: 1, seconds: 20, hp: 200, room: 5 },
  farm: { cost: { wood: 60 }, half: 1.5, seconds: 20, hp: 100, room: 0 },
  barracks: { cost: { wood: 120 }, half: 1.5, seconds: 35, hp: 500, room: 0 },
  lumberCamp: { cost: { wood: 50 }, half: 1, seconds: 15, hp: 200, room: 0 },
  miningCamp: { cost: { wood: 50 }, half: 1, seconds: 15, hp: 200, room: 0 },
  market: { cost: { wood: 100 }, half: 1.5, seconds: 30, hp: 300, room: 0 },
}
/** Marché : or reçu en vendant `lot` unités d'une ressource, et or payé pour les acheter. */
export const TRADE = { lot: 50, sell: 30, buy: 70 }
/** Ressources que les villageois peuvent déposer dans chaque bâtiment. */
export const ACCEPTS: Partial<Record<BuildingKind, Resource[]>> = {
  town: ['food', 'wood', 'gold', 'stone'], lumberCamp: ['wood'], miningCamp: ['gold', 'stone'],
}

// Unités. `speed` : cases par seconde ; `period` : secondes entre deux coups ;
// `sight` : distance à laquelle un soldat au repos attaque tout seul.
export type UnitKind = 'villager' | 'soldier'
export const UNITS: Record<UnitKind, {
  cost: Cost; seconds: number; hp: number; damage: number; period: number; speed: number; sight: number
}> = {
  villager: { cost: { food: 50 }, seconds: 12, hp: 30, damage: 2, period: 1.2, speed: 2.6, sight: 0 },
  soldier: { cost: { food: 40, gold: 30 }, seconds: 14, hp: 60, damage: 7, period: 1, speed: 2.4, sight: 7 },
}
/** Ce que chaque bâtiment sait former. */
export const TRAINS: Partial<Record<BuildingKind, UnitKind>> = { town: 'villager', barracks: 'soldier' }
export const TRAIN_QUEUE = 5
export const ENEMY_GUARDS = 4
