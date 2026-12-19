import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig(() => {
  const useHttps = process.env.VITE_HTTPS === 'true' || process.env.VITE_HTTPS === '1';
  return {
    // Relative base path so assets resolve cleanly on GitHub Pages (/pulse-box-xr/) and local dev (/)
    base: './',
    plugins: useHttps ? [basicSsl()] : [],
    server: {
      host: '0.0.0.0',
      port: 5173,
    },
  };
});
