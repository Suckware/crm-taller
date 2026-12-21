import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

// Versión que se enseña en la entrada y en el menú: fecha de publicación y
// las 7 primeras letras del cambio (commit) de GitHub del que sale esta web.
function versionWeb() {
  let sha = (process.env.GITHUB_SHA || '').slice(0, 7);
  if (!sha) { try { sha = execSync('git rev-parse --short=7 HEAD').toString().trim(); } catch { sha = 'local'; } }
  const d = new Date();
  const fecha = `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
  return `${fecha} (${sha})`;
}

export default defineConfig({
  base: './',
  define: { __VERSION_WEB__: JSON.stringify(versionWeb()) },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 800 },
});
