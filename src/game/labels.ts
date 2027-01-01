import type { BuildingKind, Resource, UnitKind } from './rules'

export const BUILDING_NAMES: Record<BuildingKind, string> = {
  town: 'Centre-ville', house: 'Maison', farm: 'Champ de blé', barracks: 'Caserne',
  lumberCamp: 'Camp de bois', miningCamp: 'Camp de mine', market: 'Marché',
}
export const UNIT_NAMES: Record<UnitKind, string> = { villager: 'Villageois', soldier: 'Soldat' }
export const SOURCE_NAMES: Record<Resource, string> = {
  wood: 'Arbre', gold: "Mine d'or", stone: 'Mine de pierre', food: 'Champ de blé',
}
