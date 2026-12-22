// Imprimir una hoja (autorización de reparación, factura, registro de cambios)
// sin el resto de la pantalla: ni menú, ni pestañas, ni «Volver», ni botones.
//
// · En el navegador y en el móvil: se marca la hoja y la hoja de estilos de
//   impresión esconde todo lo demás (ver «.imprimir-solo» en styles.css).
// · En la app de Windows (1.4.0 o posterior, window.__SMS_APP__.imprimir): la hoja
//   se abre en una ventana propia «Imprimir», con la vista previa de Windows dentro.
//   Cerrar esa ventana (su X, Cancelar o al terminar de imprimir) solo cierra la
//   impresión: el programa sigue abierto detrás tal como estaba.
//
// Este módulo no importa nada a propósito: la prueba de Windows en GitHub Actions
// lo inyecta tal cual en la app instalada (apps/windows/capturas-instalador.ps1).

export function imprimir(hoja, titulo = document.title) {
  if (!hoja) { window.print(); return; }
  if (window.__SMS_APP__?.imprimir && enVentana(hoja, titulo)) return;
  enEstaPagina(hoja);
}

function enEstaPagina(hoja) {
  document.body.classList.add('imprimir-solo');
  hoja.classList.add('se-imprime');
  const quitar = () => {
    document.body.classList.remove('imprimir-solo');
    hoja.classList.remove('se-imprime');
    window.removeEventListener('afterprint', quitar);
  };
  window.addEventListener('afterprint', quitar);
  window.print();
  // window.print() espera a que se cierre el cuadro en casi todos los navegadores;
  // por si alguno no avisa con «afterprint», se limpia igual un poco después.
  setTimeout(quitar, 1000);
}

function enVentana(hoja, titulo) {
  const ancho = Math.min(1000, screen.availWidth - 40);
  const alto = Math.min(1100, screen.availHeight - 40);
  const izq = Math.max(0, Math.round(window.screenX + (window.outerWidth - ancho) / 2));
  const arriba = Math.max(0, Math.round(window.screenY + (window.outerHeight - alto) / 2));
  let w = null;
  try { w = window.open('', '_blank', `popup,width=${ancho},height=${alto},left=${izq},top=${arriba}`); } catch { w = null; }
  if (!w) return false; // app antigua o ventana bloqueada: se imprime en la propia página

  const d = w.document;
  d.open();
  d.write('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>');
  d.close();
  const raiz = document.documentElement;
  d.documentElement.className = raiz.className;
  d.documentElement.style.cssText = raiz.style.cssText; // colores elegidos en Configuración
  d.title = `Imprimir · ${titulo}`;
  const base = d.createElement('base');
  base.href = location.href; // imágenes y estilos con rutas relativas
  d.head.append(base);
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => d.head.append(d.importNode(n, true)));
  const estilo = d.createElement('style');
  estilo.textContent = 'body{background:#fff;margin:0}body::before{display:none}.ventana-imprimir{padding:24px;max-width:900px;margin:0 auto}@media print{.ventana-imprimir{padding:0;max-width:none}}';
  d.head.append(estilo);
  d.body.className = 'imprimir-solo';
  const caja = d.createElement('main');
  caja.className = 'main ventana-imprimir';
  const copia = d.importNode(hoja, true);
  // Las imágenes tal como se ven ahora (si el logo subido falló, el de serie).
  const originales = hoja.querySelectorAll('img');
  copia.querySelectorAll('img').forEach((img, i) => { const o = originales[i]; if (o?.currentSrc) img.src = o.currentSrc; });
  copia.classList.add('se-imprime');
  copia.querySelectorAll('.no-print, script').forEach((n) => n.remove());
  caja.append(copia);
  d.body.append(caja);

  // Si el programa se cierra o cambia de pantalla, la ventana de imprimir también.
  const cerrar = () => { try { w.close(); } catch { /* ya cerrada */ } };
  window.addEventListener('pagehide', cerrar, { once: true });
  w.addEventListener('afterprint', () => setTimeout(cerrar, 100));

  // Espera a los estilos, el logo, la firma y las letras antes de abrir la vista previa.
  const listo = (n) => new Promise((r) => {
    if ((n.tagName === 'IMG' && n.complete) || (n.tagName === 'LINK' && n.sheet)) { r(); return; }
    n.addEventListener('load', r, { once: true });
    n.addEventListener('error', r, { once: true });
  });
  const esperas = [...d.images, ...d.querySelectorAll('link[rel="stylesheet"]')].map(listo);
  Promise.race([
    Promise.all(esperas).then(() => d.fonts?.ready),
    new Promise((r) => setTimeout(r, 4000)),
  ]).then(() => {
    if (w.closed) return;
    w.focus();
    w.print();
  });
  return true;
}
