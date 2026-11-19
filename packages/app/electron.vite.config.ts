import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@sema/shared'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@sema/shared'] })]
  },
  renderer: {
    plugins: [react(), tailwindcss()]
  }
})
