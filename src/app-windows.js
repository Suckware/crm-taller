// Avisos de la web a la app de Windows (enlaces gestiontaller://…, sin parámetros).
//
// Importante: un enlace de estos es una navegación. Si se lanza mientras la página
// aún está cargando, WebView2 corta la carga y el evento «load» no llega nunca:
// entonces la web no se enteraba de nada de lo que le mandaba la app (ni «Todo al
// día», ni «Descargando», ni «lista»). Por eso los avisos esperan a que la página
// haya terminado de cargar y salen de uno en uno, para no pisarse.
let cargada = document.readyState === 'complete';
const pendientes = [];
let enviando = false;

function enviar() {
  if (!cargada || enviando) return;
  const q = pendientes.shift();
  if (!q) return;
  enviando = true;
  location.href = `gestiontaller://${q}`;
  setTimeout(() => { enviando = false; enviar(); }, 80);
}

function yaCargada() {
  if (cargada) return;
  cargada = true;
  enviar();
}
if (!cargada) {
  window.addEventListener('load', yaCargada, { once: true });
  // Por si algún recurso no termina nunca de cargar: no se espera más de 10 s.
  setTimeout(yaCargada, 10_000);
}

// que: 'actualizacion/buscar', 'sesion/abierta'…
export function avisarApp(que) {
  pendientes.push(que);
  enviar();
}

// Ejecuta fn cuando la página ha terminado de cargar (o al momento si ya lo está).
export function trasCargar(fn) {
  if (cargada) { fn(); return; }
  let hecho = false;
  const una = () => { if (!hecho) { hecho = true; fn(); } };
  window.addEventListener('load', una, { once: true });
  setTimeout(una, 10_000);
}
