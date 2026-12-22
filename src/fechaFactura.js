// Fecha de la factura elegida al facturar (por defecto, hoy).
// Si queda antes que la última factura emitida, se avisa y se deja seguir.
import { sb, fdate, today } from './lib.js';

// Campo de fecha: hoy por defecto y nunca posterior a hoy
export const campoFecha = (id) => {
  const hoy = today();
  return `<div class="field" style="min-width:170px;max-width:220px"><label for="${id}">Fecha de la factura</label><input type="date" id="${id}" class="inp" value="${hoy}" max="${hoy}" required></div>`;
};

// Lee y valida la fecha del campo. Lanza un error con un texto claro si no vale.
export function leerFecha(inp) {
  const v = inp?.value || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Pon la fecha de la factura');
  if (v > today()) throw new Error('La fecha de la factura no puede ser posterior a hoy');
  return v;
}

// Texto del aviso si la fecha elegida es anterior a la última factura; '' si está en orden
export async function avisoOrden(fecha) {
  const { data, error } = await sb.rpc('ultima_factura');
  const u = !error && Array.isArray(data) ? data[0] : null;
  if (!u || !u.fecha || fecha >= u.fecha) return '';
  return `La última factura (${u.numero}) es del ${fdate(u.fecha)}. Si emites esta con fecha ${fdate(fecha)}, los números de factura quedarán desordenados respecto a las fechas.`;
}
