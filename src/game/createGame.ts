import * as Phaser from 'phaser'
import { GameScene } from './GameScene'

/** Démarre le jeu dans `parent`. Renvoie la fonction qui le détruit. */
export function createGame(parent: HTMLElement, onReady: (scene: GameScene) => void) {
  const scene = new GameScene(onReady)
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    pixelArt: true,
    roundPixels: true,
    backgroundColor: '#17120d',
    audio: { noAudio: true }, // à retirer quand le jeu aura des sons
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    scene,
  })
  return () => game.destroy(true)
}
