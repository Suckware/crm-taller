import { sb, state, esc, ok, money, ftime, fdatel, chip, ESTADOS_CITA, ESTADOS_REP, nombreTecnico, colorTecnico, puedeFacturar, today } from '../lib.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const euros = (n) => `${Math.round(n).toLocaleString('es-ES')} €`;

// Grupos del anillo de reparaciones (colores que se distinguen también por claridad)
const GRUPOS = [
  ['En el taller', 'var(--accent)', ['recibida', 'diagnostico', 'en_reparacion']],
  ['Esperando piezas', '#C2410C', ['esperando_piezas']],
  ['Esperando aprobación', '#94A3B8', ['esperando_aprobacion']],
  ['Listas para recoger', '#0F766E', ['lista']],
];

function anillo(R) {
  const tot = R.length; const r = 56; const C = 2 * Math.PI * r;
  let off = 0;
  const partes = GRUPOS.map(([t, c, est]) => {
    const n = R.filter((x) => est.includes(x.estado)).length;
    const largo = tot ? (n / tot) * C : 0;
    const arco = n ? `<circle cx="75" cy="75" r="${r}" stroke="${c}" stroke-dasharray="${Math.max(largo - 4, 0.01)} ${C}" stroke-dashoffset="${-off}"/>` : '';
    off += largo;
    return { t, c, n, arco };
  });
  return `<div class="anillo">
    <svg width="150" height="150" viewBox="0 0 150 150" role="img" aria-label="${tot} reparaciones en curso">
      <circle cx="75" cy="75" r="${r}" fill="none" stroke="rgba(15,23,42,.07)" stroke-width="16"/>
      <g transform="rotate(-90 75 75)" fill="none" stroke-width="16" stroke-linecap="round">${partes.map((p) => p.arco).join('')}</g>
      <text x="75" y="78" text-anchor="middle" font-size="30" font-weight="800" fill="currentColor">${tot}</text>
      <text x="75" y="97" text-anchor="middle" font-size="11" fill="#5B6474">en curso</text>
    </svg>
    <div class="leyenda">${partes.map((p) => `<span><i style="background:${p.c}"></i><em>${esc(p.t)}</em><b>${p.n}</b></span>`).join('')}</div>
  </div>`;
}

function barras(dias, hoyIdx) {
  const max = Math.max(...dias.map((d) => d.v), 1);
  const w = 30, gap = 14, h = 96;
  const nombres = ['L', 'M', 'X', 'J', 'V', 'S'];
  return `<svg class="barras" viewBox="0 0 ${6 * w + 5 * gap} ${h + 18}" role="img" aria-label="Facturado cada día de esta semana: ${dias.map((d, i) => `${nombres[i]} ${euros(d.v)}`).join(', ')}">
    ${dias.map((d, i) => { const bh = Math.max((d.v / max) * h, 6); const x = i * (w + gap); return `<rect x="${x}" y="${h - bh}" width="${w}" height="${bh}" rx="9" class="${i === hoyIdx ? 'hoy' : ''}"/><text x="${x + w / 2}" y="${h + 15}" text-anchor="middle" font-size="10" fill="#5B6474">${nombres[i]}</text>`; }).join('')}
  </svg>`;
}

export async function render(el) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
  // Lunes de esta semana y de la anterior
  const lunes = new Date(d0); lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  const lunesAnt = new Date(lunes); lunesAnt.setDate(lunesAnt.getDate() - 7);
  const factura = puedeFacturar();
  const [citas, reps, piezas, pend, semana] = await Promise.all([
    sb.from('citas').select('id,inicio,servicio,estado,tecnico_id,clientes(nombre),motos(marca,modelo,matricula)').gte('inicio', d0.toISOString()).lt('inicio', d1.toISOString()).order('inicio'),
    sb.from('reparaciones').select('id,numero,estado,firma,motivo,clientes(nombre),motos(marca,modelo,matricula)').neq('estado', 'entregada').order('fecha_entrada', { ascending: false }),
    sb.from('piezas').select('*').order('stock'),
    factura ? sb.from('facturas').select('total,estado,fecha').eq('estado', 'pendiente') : Promise.resolve({ data: [] }),
    factura ? sb.from('facturas').select('total,fecha,estado').gte('fecha', iso(lunesAnt)).lt('fecha', iso(d1)).neq('estado', 'anulada') : Promise.resolve({ data: [] }),
  ]);
  const C = ok(citas), R = ok(reps), P = ok(piezas).filter((p) => p.inventariable !== false && p.stock <= p.stock_minimo), F = ok(pend), S = ok(semana);
  const sinConfirmar = C.filter((c) => c.estado === 'pendiente').length;
  const listas = R.filter((r) => r.estado === 'lista').length;
  const sinFirma = R.filter((r) => !r.firma).length;
  const accion = R.filter((r) => ['esperando_aprobacion', 'lista', 'esperando_piezas'].includes(r.estado) || !r.firma).slice(0, 5);
  const pendCobro = F.reduce((s, f) => s + Number(f.total), 0);
  const masAntigua = F.reduce((m, f) => (!m || f.fecha < m ? f.fecha : m), '');
  const diasAntigua = masAntigua ? Math.round((d0 - new Date(masAntigua + 'T00:00:00')) / 864e5) : 0;
  const hora = new Date().getHours();
  const saludo = hora < 13 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
  const nombre = esc(state.perfil.nombre.split(' ')[0]);

  // Facturación por día (lunes a sábado) y comparación con la semana anterior hasta el mismo día
  const dias = Array.from({ length: 6 }, (_, i) => { const d = new Date(lunes); d.setDate(d.getDate() + i); return { f: iso(d), v: 0 }; });
  let estaSemana = 0, anterior = 0, cobrada = 0;
  const hoyIdx = Math.min((d0.getDay() + 6) % 7, 5);
  const limiteAnt = new Date(lunesAnt); limiteAnt.setDate(limiteAnt.getDate() + ((d0.getDay() + 6) % 7));
  for (const f of S) {
    const t = Number(f.total) || 0;
    const dia = dias.find((d) => d.f === f.fecha);
    if (dia) dia.v += t;
    if (f.fecha >= iso(lunes)) { estaSemana += t; if (f.estado !== 'pendiente') cobrada += t; } else if (f.fecha <= iso(limiteAnt)) anterior += t;
  }
  const pctCobrado = estaSemana ? Math.round((cobrada / estaSemana) * 100) : 0;
  const variacion = anterior ? Math.round(((estaSemana - anterior) / anterior) * 100) : null;
  const chipVar = variacion === null ? '' : `<span class="chip ${variacion >= 0 ? 'ok' : 'warn'}">${variacion >= 0 ? '+' : ''}${variacion} %</span>`;

  const frase = C.length || listas
    ? `Hoy ${C.length === 1 ? 'hay 1 cita' : `hay ${C.length} citas`} y ${listas === 1 ? '1 moto lista' : `${listas} motos listas`} para entregar`
    : 'Hoy no hay citas ni motos listas para entregar';

  el.innerHTML = `
  <div class="pn-top">
    <div class="t"><span>${esc(fdatel(new Date()))}</span><h1>Panel</h1></div>
    <form class="pn-buscar" role="search" style="display:contents"><input class="search" type="search" name="q" placeholder="Buscar cliente, teléfono o NIF" aria-label="Buscar cliente"></form>
  </div>
  <div class="pn">
    <section class="pn-hero">
      <span class="hola">${saludo}, ${nombre}</span>
      <h1>${esc(frase)}</h1>
      <div class="nums">
        <a href="#/agenda"><b>${C.length}</b><span>${sinConfirmar ? `citas · ${sinConfirmar} sin confirmar` : 'citas hoy'}</span></a>
        <a href="#/reparaciones"><b>${R.length}</b><span>en el taller</span></a>
        <a href="#/reparaciones"><b>${sinFirma}</b><span>hojas sin firmar</span></a>
      </div>
      <div class="acc">
        <a class="pill blanca" href="#/cita/nueva?d=${today()}">+ Nueva cita</a>
        <a class="pill vidrio" href="#/recepcion">Recibir moto</a>
      </div>
    </section>
    ${factura ? `
    <section class="card">
      <div class="cab"><h2>Facturado esta semana</h2>${chipVar}</div>
      <span class="big">${money(estaSemana)}</span>
      ${barras(dias, hoyIdx)}
    </section>
    <section class="card">
      <div class="cab"><h2>Pendiente de cobro</h2><a href="#/facturacion">Ver</a></div>
      <span class="big">${money(pendCobro)}</span>
      <span class="muted small">${F.length === 1 ? '1 factura' : `${F.length} facturas`}${F.length ? ` · la más antigua hace ${diasAntigua} ${diasAntigua === 1 ? 'día' : 'días'}` : ''}</span>
      ${estaSemana ? `<div class="cobrado"><span class="muted small">Cobrado de lo facturado esta semana</span><b>${pctCobrado} %</b></div>
      <div class="barra" role="img" aria-label="Cobrado ${pctCobrado} % de lo facturado esta semana"><i style="width:${pctCobrado}%"></i></div>` : ''}
    </section>` : `
    <section class="card">
      <div class="cab"><h2>Stock bajo</h2><a href="#/almacen">Almacén</a></div>
      <span class="big">${P.length}</span>
      <span class="muted small">${P.length === 1 ? 'pieza por debajo del mínimo' : 'piezas por debajo del mínimo'}</span>
    </section>
    <section class="card">
      <div class="cab"><h2>Listas para recoger</h2><a href="#/reparaciones">Tablero</a></div>
      <span class="big">${listas}</span>
      <span class="muted small">avisa al cliente para que pase a recogerla</span>
    </section>`}

    <section class="card span2 pn-citas">
      <div class="cab"><h2>Citas de hoy</h2><a href="#/agenda">Abrir agenda</a></div>
      <div class="list">${C.length ? C.map((c) => `
        <a href="#/agenda?d=${today()}&c=${c.id}">
          <b class="num" style="width:46px">${ftime(c.inicio)}</b>
          <span class="ini hide-movil">${esc(iniciales(c.clientes?.nombre))}</span>
          <span class="grow"><b>${esc(c.clientes?.nombre || 'Sin cliente')}</b><span class="muted small">${esc(c.servicio)}${c.motos ? ' · ' + esc(c.motos.marca + ' ' + c.motos.modelo) : ''} · <span style="color:${esc(colorTecnico(c.tecnico_id))}">${esc(nombreTecnico(c.tecnico_id))}</span></span></span>
          ${chip(ESTADOS_CITA, c.estado)}
        </a>`).join('') : '<div class="empty">No hay citas hoy. <a href="#/cita/nueva">Crear una</a></div>'}
      </div>
    </section>
    <section class="card">
      <div class="cab"><h2>Reparaciones</h2><a href="#/reparaciones">Tablero</a></div>
      ${anillo(R)}
    </section>
    <section class="card">
      <div class="cab"><h2>Requieren acción</h2>${accion.length ? `<span class="chip warn">${accion.length}</span>` : ''}</div>
      <div class="list pn-accion">${accion.length ? accion.map((r) => `
        <a href="#/reparacion/${r.id}"><span class="grow"><b>${esc(r.numero)} · ${esc(r.motos ? r.motos.marca + ' ' + r.motos.modelo : '')}</b><span class="muted small">${esc(r.clientes?.nombre)}${!r.firma ? ' · falta firma' : ''}</span></span>${chip(ESTADOS_REP, r.estado)}</a>`).join('') : '<div class="empty">Todo al día</div>'}
      </div>
    </section>
    ${factura ? `
    <section class="card span2 pn-stock">
      <div class="cab"><h2>Stock bajo</h2><a href="#/almacen?t=compras">Registrar compra</a></div>
      <div class="list">${P.length ? P.slice(0, 5).map((p) => `
        <a href="#/almacen?q=${encodeURIComponent(p.referencia)}"><span class="grow"><b>${esc(p.nombre)}</b><span class="muted small">${esc(p.referencia)}</span></span><b style="color:var(--bad)">Quedan ${p.stock}</b></a>`).join('') : '<div class="empty">Stock correcto</div>'}
      </div>
    </section>` : ''}
  </div>`;

  el.querySelector('.pn-buscar').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    location.hash = q ? `#/clientes?q=${encodeURIComponent(q)}` : '#/clientes';
  });
}
