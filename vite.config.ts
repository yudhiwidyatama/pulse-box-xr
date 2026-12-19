import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig(() => {
  const useHttps = process.env.VITE_HTTPS === 'true' || process.env.VITE_HTTPS === '1';
  return {
    plugins: useHttps ? [basicSsl()] : [],
    server: {
      host: '0.0.0.0',
      port: 5173,
    },
  };
});
