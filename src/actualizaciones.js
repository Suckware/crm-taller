// Actualizaciones sin molestar.
//   · El programa (esta web) se publica en GitHub Pages: quien abre la app ya recibe
//     la última versión. Si alguien la tiene abierta muchas horas, aquí se mira cada
//     30 minutos el fichero version.json y, si hay una publicación nueva, se avisa con
//     un botón «Actualizar» (recarga la página). Nunca se recarga sola.
//   · La app de Windows se actualiza a sí misma (ver apps/windows/src-tauri/src/main.rs):
//     descarga la versión nueva en segundo plano y la instala al cerrarse. Manda el
//     estado con el evento "sms-actualizacion" y aquí se enseñan los avisos.
//   · «Buscar actualizaciones» (menú lateral, bajo el usuario) lo comprueba al momento.
import { VERSION_WEB } from './version.js';
import { esc, modal } from './lib.js';

const CADA_CUANTO = 30 * 60_000;
const appWindows = () => window.__SMS_APP__?.actualiza === true;
let esperandoManual = false;
let avisoWebCerrado = 0;
let lista = ''; // versión de la app ya descargada, que se instalará al cerrar

// Para el aviso del aspa: «Al salir se instalará la versión…».
export const versionLista = () => lista;

// Pide algo a la app de Windows (solo enlaces fijos, sin parámetros).
function pedirApp(que) { if (appWindows()) location.href = `gestiontaller://actualizacion/${que}`; }

async function versionPublicada() {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const v = (await r.json())?.version;
    return typeof v === 'string' && v.length < 60 ? v : null;
  } catch { return null; }
}
const hayWebNueva = async () => { const v = await versionPublicada(); return !!v && v !== VERSION_WEB && VERSION_WEB !== 'desarrollo'; };

// Tarjeta fija abajo a la derecha (una sola a la vez).
function tarjeta(html, cls = '') {
  let el = document.getElementById('aviso-act');
  if (!html) { el?.remove(); return null; }
  if (!el) { el = document.createElement('div'); el.id = 'aviso-act'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.className = `aviso-act no-print ${cls}`;
  el.innerHTML = html;
  return el;
}
const icono = (txt, cls = '') => `<span class="ico ${cls}" aria-hidden="true">${txt}</span>`;

function avisoWebNueva() {
  if (Date.now() - avisoWebCerrado < 60 * 60_000) return; // «Luego»: no se repite en una hora
  const el = tarjeta(`<div class="fila">${icono('↻')}<div class="txt"><b>Hay mejoras nuevas en el programa</b><span>Termina lo que estés haciendo y pulsa Actualizar. Tarda unos segundos y no se pierde nada guardado.</span></div></div>
    <div class="botones"><button type="button" class="btn" data-luego>Luego</button><button type="button" class="btn pri" data-recargar>Actualizar</button></div>`, 'ancho');
  el.querySelector('[data-luego]').addEventListener('click', () => { avisoWebCerrado = Date.now(); tarjeta(''); });
  el.querySelector('[data-recargar]').addEventListener('click', () => location.reload());
}

function ventanaAlDia(textoVersion) {
  modal('Buscar actualizaciones', `<div class="act-aldia"><span class="ok" aria-hidden="true">✓</span><h3>Todo al día</h3><p>Tienes la última versión${textoVersion ? `: ${esc(textoVersion)}` : ''}.</p></div>`, { cancelText: 'Cerrar' });
}

function ventanaDisponible(d) {
  const notas = String(d.notas || '').split('\n').map((l) => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean).slice(0, 8);
  modal('Buscar actualizaciones', `<div class="act-versiones"><div><small>Tienes</small><b>App ${esc(d.actual || window.__SMS_APP__?.version || '')}</b></div><div class="nueva"><small>Disponible</small><b>App ${esc(d.version)}</b></div></div>
    ${notas.length ? `<h3 class="act-h">Novedades</h3><ul class="act-notas">${notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <p class="muted small">La app se cerrará unos segundos y volverá a abrirse sola.</p>`,
  { cancelText: 'Más tarde', okText: 'Actualizar ahora', onOk: () => { pedirApp('instalar'); } });
}

// Avisos que manda la app de Windows.
function alAviso(d) {
  if (!d || typeof d !== 'object') return;
  const v = esc(String(d.version || ''));
  const manual = esperandoManual;
  if (d.estado === 'descargando') {
    const pct = Math.max(0, Math.min(100, Number(d.pct) || 0));
    tarjeta(`<div class="fila">${icono('↓')}<div class="txt"><b>Descargando la versión ${v}</b><span>Puedes seguir trabajando con normalidad</span></div><b class="pct">${pct} %</b></div><div class="barra"><i style="width:${pct}%"></i></div>`);
  } else if (d.estado === 'lista') {
    esperandoManual = false;
    lista = String(d.version || '').slice(0, 30);
    let visto = '';
    try { visto = localStorage.getItem('act-lista-vista') || ''; } catch { /* sin almacenamiento */ }
    if (manual || d.manual) { tarjeta(''); ventanaDisponible({ ...d, actual: window.__SMS_APP__?.version }); return; }
    if (visto === String(d.version)) { tarjeta(''); return; } // se avisa una vez por versión
    const el = tarjeta(`<div class="fila">${icono('✓', 'verde')}<div class="txt"><b>Actualización ${v} lista</b><span>Se instalará sola cuando cierres la app. No tienes que hacer nada.</span></div></div>
      <div class="botones"><button type="button" class="btn" data-vale>Entendido</button><button type="button" class="btn pri" data-ya>Reiniciar ahora</button></div>`);
    const marcar = () => { try { localStorage.setItem('act-lista-vista', String(d.version)); } catch { /* nada */ } tarjeta(''); };
    el.querySelector('[data-vale]').addEventListener('click', marcar);
    el.querySelector('[data-ya]').addEventListener('click', () => { marcar(); pedirApp('instalar'); });
  } else if (d.estado === 'disponible') {
    esperandoManual = false;
    ventanaDisponible(d);
  } else if (d.estado === 'aldia') {
    if (!manual) return;
    esperandoManual = false;
    // La app está al día: queda mirar si hay una publicación nueva del programa.
    hayWebNueva().then((nueva) => (nueva ? avisoWebNueva() : ventanaAlDia(`App ${d.version}`)));
  } else if (d.estado === 'instalando') {
    tarjeta(`<div class="fila">${icono('↻')}<div class="txt"><b>Instalando la versión ${v}…</b><span>La app se cerrará y volverá a abrirse sola.</span></div></div>`);
  } else if (d.estado === 'error') {
    if (!manual && !/instalar|descargar/.test(String(d.texto))) return;
    esperandoManual = false;
    // La app 1.4.0 culpaba siempre a internet; el fallo puede ser del servidor de actualizaciones.
    const texto = /comprobar/.test(String(d.texto)) ? 'No se pudo comprobar si hay actualizaciones. Inténtalo más tarde.' : String(d.texto || 'No se pudo actualizar');
    tarjeta(`<div class="fila">${icono('!', 'rojo')}<div class="txt"><b>${esc(texto)}</b></div><button type="button" class="btn sm" data-cerrar>Cerrar</button></div>`)
      .querySelector('[data-cerrar]').addEventListener('click', () => tarjeta(''));
  }
}

// Botón «Buscar actualizaciones».
export async function buscarActualizaciones() {
  if (appWindows()) { esperandoManual = true; pedirApp('buscar'); return; }
  if (await hayWebNueva()) avisoWebNueva();
  else ventanaAlDia('');
}

// Tras actualizar la app de Windows, al volver a abrirla se avisa una vez.
function avisoTrasActualizar() {
  const v = window.__SMS_APP__?.version;
  if (!appWindows() || !v) return;
  let antes = '';
  try { antes = localStorage.getItem('act-version-app') || ''; localStorage.setItem('act-version-app', v); } catch { return; }
  if (!antes || antes === v) return;
  const el = tarjeta(`<div class="fila">${icono('✓', 'verde')}<div class="txt"><b>Actualizada a la versión ${esc(v)}</b><span>Tus datos y tu sesión siguen igual.</span></div><button type="button" class="btn sm" data-cerrar>Cerrar</button></div>`);
  el.querySelector('[data-cerrar]').addEventListener('click', () => tarjeta(''));
  setTimeout(() => { if (el.isConnected && el.querySelector('[data-cerrar]')) tarjeta(''); }, 12_000);
}

export function iniciarActualizaciones() {
  window.addEventListener('sms-actualizacion', (e) => alAviso(e.detail));
  avisoTrasActualizar();
  pedirApp('estado'); // si ya estaba descargando o lista, que lo vuelva a contar
  setInterval(async () => { if (await hayWebNueva()) avisoWebNueva(); }, CADA_CUANTO);
}
