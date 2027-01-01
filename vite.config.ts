import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Enlève la redirection de la page compilée, qui tournerait en boucle. */
const dropRedirect = {
  name: 'drop-redirect',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace(/\s*<script data-source-only>[\s\S]*?<\/script>/, ''),
}

export default defineConfig({
  // Chemins relatifs : le site est publié dans le sous-dossier /oasis-lords/
  base: './',
  plugins: [react(), dropRedirect],
  // Phaser pèse environ 1,5 Mo ; il est chargé à part, après l'interface
  // « docs » sur main : le dossier publié par GitHub Pages
  build: { chunkSizeWarningLimit: 1600, outDir: 'docs' },
})
