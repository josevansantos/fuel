import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the API runs separately (`npm run dev:api`, port 3001).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001', changeOrigin: true },
    },
  },
  build: {
    rolldownOptions: {
      onLog(level, log, defaultHandler) {
        // @xyflow/react ships react-compiler-runtime, which starts with a
        // "use no memo" directive meant for the React Compiler. Fuel does not
        // run that compiler, so dropping it when bundling changes nothing.
        // Only this code from this package is muted; every other log passes.
        if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.id?.includes('/node_modules/react-compiler-runtime/')) return;
        defaultHandler(level, log);
      },
    },
  },
});
