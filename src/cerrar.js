// Cerrar sesión siempre con un aviso Sí/No.
//   · «Cerrar sesión» (menú lateral) y «Salir» (barra del móvil): «¿Cerrar sesión?».
//     Con Sí se cierra la sesión y se vuelve a la pantalla de entrada.
//   · App de Windows 1.4.2 o posterior (window.__SMS_APP__.cierre): el aspa de la
//     ventana y Alt+F4 no cierran directamente. La app manda el evento "sms-cerrar"
//     y aquí se pregunta «¿Cerrar sesión y salir?». Con Sí se cierra la sesión (queda
//     libre al momento para otro dispositivo) y luego la ventana. Sin sesión abierta
//     (pantalla de entrada) el aspa cierra al momento, sin preguntar.
// La web avisa a la app con enlaces fijos, sin parámetros:
//   gestiontaller://sesion/abierta     → hay sesión: el aspa debe preguntar
//   gestiontaller://sesion/cerrada     → sin sesión: el aspa cierra sin más
//   gestiontaller://sesion/preguntando → el aviso ya se ve (si no llega, un segundo
//                                        clic en el aspa cierra igualmente)
//   gestiontaller://sesion/salir       → ya se cerró la sesión: cerrar la ventana
import { esc, modal } from './lib.js';
import { versionLista } from './actualizaciones.js';

const appCierre = () => window.__SMS_APP__?.cierre === true;

// Los avisos a la app van de uno en uno: dos enlaces seguidos podrían pisarse.
const cola = [];
let enviando = false;
function avisarApp(que) {
  if (!appCierre()) return;
  cola.push(que);
  if (enviando) return;
  enviando = true;
  const siguiente = () => {
    const q = cola.shift();
    if (!q) { enviando = false; return; }
    location.href = `gestiontaller://sesion/${q}`;
    setTimeout(siguiente, 60);
  };
  siguiente();
}

let ultimoEstado = null;
export function sesionAbiertaEnApp(abierta) {
  const e = abierta ? 'abierta' : 'cerrada';
  if (e === ultimoEstado) return;
  ultimoEstado = e;
  avisarApp(e);
}

// Ventana abierta (ficha, alta…) que se perdería al salir.
function ventanaAbierta() {
  const m = [...document.querySelectorAll('.modal-bg:not(.aviso-salir) .modal')].pop();
  return m?.querySelector('.mhead h2')?.textContent?.trim() || '';
}

let abierto = null;
function preguntar({ titulo, texto, okText, cancelText, alAceptar }) {
  if (abierto?.isConnected) abierto.remove(); // un aviso cada vez: el último manda
  const ventana = ventanaAbierta();
  const v = versionLista();
  const html = `<p style="margin:0 0 10px">${texto}</p>`
    + (ventana ? `<div class="aviso-salir-nota warn"><span aria-hidden="true">!</span><span>Tienes abierta la ventana <b>${esc(ventana)}</b>. Lo que no hayas guardado se perderá.</span></div>` : '')
    + (v && alAceptar.saleDeLaApp ? `<div class="aviso-salir-nota"><span aria-hidden="true">↻</span><span>Al salir se instalará la versión ${esc(v)}. Tarda unos segundos.</span></div>` : '');
  const bg = modal(titulo, html, { okText, cancelText, onOk: alAceptar });
  bg.classList.add('aviso-salir');
  bg.querySelector('.modal').classList.add('modal-salir');
  // Marcado de serie «No»: un Intro sin querer no cierra nada.
  bg.querySelector('.foot [data-x]')?.focus();
  abierto = bg;
  return bg;
}

// «Cerrar sesión» / «Salir».
export function preguntarCerrarSesion(salir, nombreActual) {
  const nombre = esc(nombreActual() || '');
  const ok = async () => { await salir(); };
  preguntar({
    titulo: '¿Cerrar sesión?',
    texto: `Se cerrará la sesión${nombre ? ` de <b>${nombre}</b>` : ''} y volverás a la pantalla de entrada.${appCierre() ? ' La ventana sigue abierta para que entre otra persona.' : ''}`,
    okText: 'Sí, cerrar sesión',
    cancelText: 'No',
    alAceptar: ok,
  });
}

// Aspa de la ventana (lo pide la app de Windows).
export function iniciarCierreApp(salir, nombreActual) {
  if (!appCierre()) return;
  window.addEventListener('sms-cerrar', () => {
    const nombre = esc(nombreActual() || '');
    if (!nombre) { avisarApp('salir'); return; } // sin sesión: se cierra sin preguntar
    const ok = async () => {
      try { await salir(); } finally { avisarApp('salir'); }
    };
    ok.saleDeLaApp = true;
    preguntar({
      titulo: '¿Cerrar sesión y salir?',
      texto: `Se cerrará la sesión de <b>${nombre}</b> y la ventana de Gestión de Taller.`,
      okText: 'Sí, cerrar y salir',
      cancelText: 'No, seguir aquí',
      alAceptar: ok,
    });
    avisarApp('preguntando');
  });
}
