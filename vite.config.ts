import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// BASE_PATH lets the same code run at the site root (dev, Vercel) or in a sub-folder (GitHub Pages).
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
})
