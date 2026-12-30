// Projection isométrique 2:1. Une case = un losange de 32 x 16 pixels.
import { MAP_SIZE } from './map'

export const TILE_W = 32
export const TILE_H = 16
export const WORLD_W = MAP_SIZE * TILE_W
export const WORLD_H = MAP_SIZE * TILE_H

/** Case -> pixels. Le centre de la case (3, 5) est toWorld(3.5, 5.5). */
export function toWorld(x: number, y: number) {
  return {
    x: ((x - y) * TILE_W) / 2 + WORLD_W / 2,
    y: ((x + y) * TILE_H) / 2,
  }
}

/** Pixels -> case (valeurs décimales : utiliser Math.floor pour l'indice). */
export function toTile(px: number, py: number) {
  const a = (px - WORLD_W / 2) / TILE_W
  const b = py / TILE_H
  return { x: b + a, y: b - a }
}
