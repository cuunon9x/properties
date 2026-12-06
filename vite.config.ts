import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// SARAB luxury penthouse — project site under https://cuunon9x.github.io/properties/
// base MUST be '/properties/' (leading and trailing slash). base '/' is only
// correct for a user site (cuunon9x.github.io) or a custom domain.
export default defineConfig({
  plugins: [react()],
  base: '/properties/',
})
