import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = fileURLToPath(new URL('../supabase/functions/_shared', import.meta.url))
// The shared files live outside web/, so bare package names would not find web/node_modules.
const chrono = fileURLToPath(new URL('./node_modules/chrono-node/dist/esm/index.js', import.meta.url))

// The web app imports the same text rules the Edge Functions use, so a note
// typed in the dashboard and a texted note are parsed by one piece of code.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@shared', replacement: shared },
      { find: /^npm:chrono-node@2$/, replacement: chrono },
    ],
  },
  server: { fs: { allow: ['..'] } },
})
