import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src'), '@assets': path.resolve(import.meta.dirname, '../../attached_assets') }, dedupe: ['react', 'react-dom'] },
  root: import.meta.dirname,
  build: { outDir: path.resolve(import.meta.dirname, 'dist/public'), emptyOutDir: true },
  server: { port: Number(process.env.FRONTEND_PORT || 5173), host: '0.0.0.0', proxy: { '/api': 'http://127.0.0.1:' + (process.env.PORT || '3000') } },
});
