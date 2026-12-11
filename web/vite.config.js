import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/attachments': 'http://127.0.0.1:3001',
      '/emojis': 'http://127.0.0.1:3001',
      '/embed-media': 'http://127.0.0.1:3001',
      '/discord-avatars': 'http://127.0.0.1:3001',
      '/gateway': { target: 'ws://127.0.0.1:3001', ws: true },
    },
  },
});
