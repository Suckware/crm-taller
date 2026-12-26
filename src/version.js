/* global __VERSION_WEB__ */
// Qué versión se está usando: la de la web (cambia con cada publicación) y, si se
// entra desde una app instalada, la del instalador.
//   · App de Windows: la propia app deja window.__SMS_APP__ = { so, version }.
//   · Apps del móvil: añaden "SMSTaller/x.y.z" al final del User-Agent.
export const VERSION_WEB = typeof __VERSION_WEB__ === 'string' ? __VERSION_WEB__ : 'desarrollo';

export function versionApp() {
  const a = window.__SMS_APP__;
  if (a && typeof a.version === 'string') return `App ${a.so || 'Windows'} ${a.version}`;
  const m = /SMSTaller\/([0-9.]{1,20})/.exec(navigator.userAgent);
  if (m) return `App ${/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iOS' : 'Android'} ${m[1]}`;
  return '';
}

// Lo que ve el usuario: solo el número de la app instalada («Versión 1.4.2»).
// Nunca la fecha de la web (Felix 26-dic): VERSION_WEB queda solo para
// detectar publicaciones nuevas. En el navegador no se enseña nada.
export function numeroApp() {
  const a = window.__SMS_APP__;
  if (a && typeof a.version === 'string') return a.version;
  const m = /SMSTaller\/([0-9.]{1,20})/.exec(navigator.userAgent);
  return m ? m[1] : '';
}

export function textoVersion() {
  const n = numeroApp();
  return n ? `Versión ${n}` : '';
}
