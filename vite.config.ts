import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // Phaser pèse environ 1,5 Mo ; il est chargé à part, après l'interface
  build: { chunkSizeWarningLimit: 1600 },
})
