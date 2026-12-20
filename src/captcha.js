// Antibots en la entrada y en "He olvidado mi contraseña" (Cloudflare Turnstile).
//
// Casi nunca se ve: Cloudflare comprueba en segundo plano que hay una persona y
// solo enseña una casilla si duda. El código que da (token) sirve una sola vez y
// lo comprueban en el servidor Supabase Auth (al entrar) y la función
// recuperar-clave (al pedir el enlace), con la clave secreta que solo está allí.
//
// La clave de sitio es pública por diseño. Mientras esté vacía, el antibots está
// apagado y la entrada funciona como antes.
export const TURNSTILE_SITEKEY = '1x00000000000000000000AA';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let cargando = null;

export const captchaActivo = () => Boolean(TURNSTILE_SITEKEY);

function cargarScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (cargando) return cargando;
  cargando = new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = SCRIPT; s.async = true; s.defer = true;
    s.addEventListener('load', () => (window.turnstile ? ok(window.turnstile) : mal(new Error('antibots'))));
    s.addEventListener('error', () => { cargando = null; s.remove(); mal(new Error('antibots')); });
    document.head.appendChild(s);
  });
  return cargando;
}

// Pone el antibots dentro de `caja` y devuelve { token(), reiniciar(), quitar() }.
// token() espera a que Cloudflare dé el código (máximo 30 s) y lanza un error si no llega.
export function montarCaptcha(caja, accion) {
  if (!captchaActivo()) return { token: async () => undefined, reiniciar() {}, quitar() {} };
  let id = null; let actual = null; let esperando = [];
  const avisar = (t, e) => { const l = esperando; esperando = []; l.forEach((w) => (e ? w.mal(e) : w.ok(t))); };
  const listo = cargarScript().then((ts) => {
    if (!caja.isConnected) return;
    id = ts.render(caja, {
      sitekey: TURNSTILE_SITEKEY,
      action: accion,
      language: 'es',
      appearance: 'interaction-only', // solo se ve si Cloudflare necesita que marques la casilla
      'refresh-expired': 'auto',
      callback: (t) => { actual = t; avisar(t); },
      'expired-callback': () => { actual = null; },
      'error-callback': () => { actual = null; avisar(null, new Error('antibots')); return true; },
    });
  });
  return {
    async token() {
      await listo;
      if (actual) return actual;
      return new Promise((ok, mal) => {
        const w = { ok, mal };
        esperando.push(w);
        setTimeout(() => { esperando = esperando.filter((x) => x !== w); mal(new Error('antibots')); }, 30_000);
      });
    },
    // Cada código vale para un intento: tras usarlo se pide otro.
    reiniciar() { actual = null; if (id !== null && window.turnstile) window.turnstile.reset(id); },
    quitar() { if (id !== null && window.turnstile) { try { window.turnstile.remove(id); } catch { /* ya no está */ } } id = null; },
  };
}

export const MENSAJE_CAPTCHA = 'No se ha podido comprobar que eres una persona. Revisa la conexión a internet y vuelve a intentarlo.';
