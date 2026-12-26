// Página de la prueba automática de actualizaciones (no se publica en la web).
import { defineConfig } from 'vite';
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  define: { __VERSION_WEB__: JSON.stringify('prueba') },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
