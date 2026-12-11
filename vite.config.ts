import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // npm run dev:local: the page reloads instantly on edits; /api goes to the local test API on :8899
  server: { allowedHosts: true, proxy: { '/api': 'http://localhost:8899' } },
});
