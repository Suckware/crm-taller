// Prueba automática (GitHub Actions) de los avisos de actualización dentro de la app
// de Windows de verdad (WebView2), con el mismo código de la web (src/).
// El servidor (servidor.mjs) dice qué escenario toca y recoge el resultado.
//   aldia → «Actualizada a la versión…» al abrir y «Todo al día» al pulsar el botón.
//   nueva → la app se hace pasar por la 0.0.1: al pulsar sale la versión nueva,
//           luego «Descargando…» y «Actualización … lista».
// Como en la web de verdad, se avisa a la app de la sesión abierta nada más arrancar,
// con la página aún cargando (fue lo que rompió los avisos en la 1.4.2).
import '../../../src/styles.css';
import { iniciarActualizaciones, buscarActualizaciones } from '../../../src/actualizaciones.js';
import { sesionAbiertaEnApp } from '../../../src/cerrar.js';

const escenario = await fetch('./escenario.json').then((r) => r.json()).then((j) => j.escenario).catch(() => 'aldia');
const log = (t) => { document.getElementById('log').textContent += `${t}\n`; };
const res = { escenario, app: window.__SMS_APP__ || null, errores: [], vistos: [] };
window.addEventListener('error', (e) => res.errores.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => res.errores.push(String(e.reason)));

// Todo lo que se ve en las tarjetas y ventanas, en orden.
const visto = (t) => { t = t.replace(/\s+/g, ' ').trim(); if (t && res.vistos.at(-1) !== t) { res.vistos.push(t); log(`· ${t}`); } };
new MutationObserver(() => {
  const c = document.getElementById('aviso-act'); if (c) visto(`tarjeta: ${c.textContent}`);
  document.querySelectorAll('.modal').forEach((m) => visto(`ventana: ${m.textContent}`));
}).observe(document.body, { childList: true, subtree: true, characterData: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esperar = async (re, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (res.vistos.some((v) => re.test(v))) return true; await sleep(150); } return false; };
const cerrarVentanas = () => document.querySelectorAll('.modal-bg').forEach((m) => m.remove());

const version = window.__SMS_APP__?.version || '';
try {
  if (escenario === 'aldia') localStorage.setItem('act-version-app', '0.0.0');
  else localStorage.setItem('act-version-app', version);
  localStorage.removeItem('act-lista-vista');
} catch { /* nada */ }

// Control (solo informa, no falla): lo que hacía la web hasta ahora, avisar a la app
// con la página aún cargando. Dice si así el evento «load» deja de llegar.
if (escenario === 'control') {
  let llego = false;
  window.addEventListener('load', () => { llego = true; }, { once: true });
  location.href = 'gestiontaller://sesion/abierta';
  await sleep(15_000);
  await fetch('./resultado', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ escenario, control: true, ok: true, comprobaciones: { load_llega_con_el_aviso_temprano: llego }, errores: [], vistos: [] }) });
  throw new Error('fin del control');
}

// Igual que main.js al entrar con una sesión.
sesionAbiertaEnApp(true);
iniciarActualizaciones();
log(`Escenario ${escenario}, app ${version}`);

const comprobaciones = {};
const cargada = new Promise((r) => (document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true })));
comprobaciones.pagina_cargada = await Promise.race([cargada.then(() => true), sleep(20_000).then(() => false)]);

if (escenario === 'aldia') {
  comprobaciones.aviso_actualizada = await esperar(/Actualizada a la versión/, 15_000);
  document.querySelector('#aviso-act [data-cerrar]')?.click();
  buscarActualizaciones();
  comprobaciones.boton_buscando = await esperar(/Buscando actualizaciones/, 3_000);
  comprobaciones.boton_todo_al_dia = await esperar(/Todo al día/, 30_000);
  comprobaciones.sin_fecha = !res.vistos.some((v) => /\d{2}-\d{2}-\d{4}/.test(v));
} else {
  buscarActualizaciones();
  comprobaciones.boton_buscando = await esperar(/Buscando actualizaciones/, 3_000);
  comprobaciones.boton_version_nueva = await esperar(/Disponible/, 30_000);
  cerrarVentanas();
  comprobaciones.descargando = await esperar(/Descargando la versión/, 60_000);
  comprobaciones.lista = await esperar(/Actualización \S+ lista/, 90_000);
}
res.comprobaciones = comprobaciones;
res.ok = Object.values(comprobaciones).every(Boolean) && res.errores.length === 0;
log(JSON.stringify(comprobaciones));
await fetch('./resultado', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(res) });
