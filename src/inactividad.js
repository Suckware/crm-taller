// Cierre de sesión por inactividad.
// Cada usuario tiene su tiempo (perfiles.inactividad_min: de 30 min a 5 h, en tramos
// de media hora; lo elige el administrador en Configuración › Usuarios).
// La última actividad se guarda en el equipo: así, si se cierra la app o se apaga el
// ordenador con la sesión abierta, al volver a abrirla pasado ese tiempo hay que entrar
// otra vez. Un minuto antes de cerrar se avisa, por si la persona sigue delante.

const CLAVE = 'sms-ultima-actividad';
const EVENTOS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
const AVISO_MS = 60_000;

let limiteMs = 0;
let timer = null;
let alCaducar = null;
let ultimaEscrita = 0;

const ahora = () => Date.now();
function leer() {
  try { const v = Number(localStorage.getItem(CLAVE)); return Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; }
}
function escribir(t) {
  ultimaEscrita = t;
  try { localStorage.setItem(CLAVE, String(t)); } catch { /* sin almacenamiento: solo cuenta esta pestaña */ }
}
// Minutos válidos: múltiplo de 30 entre 30 y 300 (lo mismo que exige la base de datos)
export function minutosValidos(m) {
  const n = Number(m);
  return Number.isInteger(n) && n >= 30 && n <= 300 && n % 30 === 0 ? n : 30;
}
export const OPCIONES_INACTIVIDAD = Array.from({ length: 10 }, (_, i) => (i + 1) * 30);
export function textoMinutos(m) {
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} min`;
  return `${h} h${r ? ` ${r} min` : ''}`;
}

// true si la última actividad guardada en este equipo es más antigua que el límite.
export function caducada(minutos) {
  const t = leer();
  return t > 0 && ahora() - t > minutosValidos(minutos) * 60_000;
}

// Se llama al entrar o al iniciar sesión: apunta actividad ahora.
export function marcarActividad() { escribir(ahora()); quitarAviso(); }

function actividad() {
  const t = ahora();
  quitarAviso();
  if (t - ultimaEscrita > 10_000) escribir(t); // no escribir en cada tecla
}

function quitarAviso() { document.getElementById('aviso-inactividad')?.remove(); }
function avisar(segundos) {
  let b = document.getElementById('aviso-inactividad');
  if (!b) {
    b = document.createElement('div'); b.id = 'aviso-inactividad'; b.setAttribute('role', 'alert');
    document.body.append(b);
  }
  b.textContent = `Por inactividad, la sesión se cerrará en ${segundos} s. Toca la pantalla o pulsa una tecla para seguir.`;
}

function mirar() {
  if (!limiteMs) return;
  // Otra pestaña del mismo equipo puede haber tenido actividad más reciente
  const ult = Math.max(leer(), ultimaEscrita);
  const resta = ult + limiteMs - ahora();
  if (resta <= 0) { const f = alCaducar; vigilarInactividad(null); f?.(); return; }
  if (resta <= AVISO_MS) avisar(Math.ceil(resta / 1000)); else quitarAviso();
}
function alVolver() { if (document.visibilityState === 'visible') mirar(); }

// minutos = null para dejar de vigilar (al cerrar sesión).
export function vigilarInactividad(minutos, caducar) {
  clearInterval(timer); timer = null;
  EVENTOS.forEach((e) => removeEventListener(e, actividad, true));
  document.removeEventListener('visibilitychange', alVolver);
  quitarAviso();
  limiteMs = 0; alCaducar = null;
  if (minutos == null) return;
  limiteMs = minutosValidos(minutos) * 60_000;
  alCaducar = caducar;
  ultimaEscrita = leer() || ahora();
  EVENTOS.forEach((e) => addEventListener(e, actividad, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', alVolver);
  timer = setInterval(mirar, 5_000);
}
