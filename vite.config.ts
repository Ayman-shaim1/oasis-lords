import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Chemins relatifs : le site est publié dans le sous-dossier /oasis-lords/
  base: './',
  plugins: [react()],
  // Phaser pèse environ 1,5 Mo ; il est chargé à part, après l'interface
  // « docs » sur main : le dossier publié par GitHub Pages
  build: { chunkSizeWarningLimit: 1600, outDir: 'docs' },
})
