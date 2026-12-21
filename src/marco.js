// Protección contra "clickjacking": GitHub Pages no deja enviar la cabecera que lo
// impide, así que la propia web se niega a funcionar dentro de un marco (iframe) de
// otra página. Se importa lo primero: si salta, la aplicación no llega a arrancar.
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location.replace(window.self.location.href); } catch { /* el otro sitio no deja: se queda en blanco */ }
  throw new Error('La aplicación no se puede abrir dentro de otra página');
}
