// Solo para GitHub Actions (lo llama capturas-instalador.ps1): con la app recién
// instalada abierta, se conecta a su WebView2 por el puerto de depuración que abre
// la variable WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS (solo en esta prueba) e imprime
// una hoja de prueba con el mismo código de la web (src/imprimir.js).
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_CORE || 'playwright-core');

(async () => {
  const codigo = fs.readFileSync(path.join(__dirname, '../../src/imprimir.js'), 'utf8').replace(/^export /gm, '');
  let navegador = null;
  for (let i = 0; i < 20 && !navegador; i++) {
    try { navegador = await chromium.connectOverCDP('http://127.0.0.1:9222'); } catch (e) { if (i === 19) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
  const pagina = navegador.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('https://suckware.github.io/'));
  if (!pagina) throw new Error('No se encuentra la página de la app');
  console.log('App:', pagina.url(), JSON.stringify(await pagina.evaluate(() => window.__SMS_APP__)));
  const r = await pagina.evaluate((c) => {
    // eslint-disable-next-line no-new-func
    const imprimir = new Function(`${c}; return imprimir;`)();
    const hoja = document.createElement('section');
    hoja.className = 'card print-area';
    hoja.style.cssText = 'position:fixed;left:-9999px;top:0;width:700px';
    hoja.innerHTML = '<h2>Hoja de autorización de reparación (prueba)</h2><p>Orden R-0000 · Moto de prueba · 1234 ABC</p><p class="no-print">ESTO NO DEBE SALIR</p>';
    document.body.append(hoja);
    const antes = window.open;
    let abierta = null;
    window.open = (...a) => (abierta = antes.apply(window, a));
    setTimeout(() => imprimir(hoja, 'Hoja de prueba'), 0);
    return new Promise((ok) => setTimeout(() => ok({ ventana: !!abierta, titulo: abierta?.document?.title }), 1500));
  }, codigo);
  console.log('Resultado:', JSON.stringify(r));
  process.exit(r.ventana ? 0 : 2);
})().catch((e) => { console.error(e); process.exit(1); });
