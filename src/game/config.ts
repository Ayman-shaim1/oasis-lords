// Réglages partagés entre le jeu et l'interface (sans dépendance à Phaser).
export const isTouch = () => matchMedia('(pointer: coarse)').matches
export const MIN_ZOOM = 1
export const MAX_ZOOM = 5
export const START_ZOOM = 2
