import { sb, state, esc, attr, ok, ftime, fdatel, cap, isoDay, today, chip, ESTADOS_CITA, nombreTecnico, colorTecnico, modal, opt, toast, fail, tecnicoOpts, esEscritorio, confirmar, puedeVentana } from '../lib.js';
import { I } from '../icons.js';
import { botonesAviso } from '../avisos.js';
import { pintarAvisoSync } from '../sync.js';

const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return isoDay(x); };
// La semana del taller es de lunes a sábado: el domingo muestra la semana siguiente
const lunes = (d) => { const x = new Date(d + 'T12:00:00'); if (x.getDay() === 0) x.setDate(x.getDate() + 1); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return isoDay(x); };
const pad = (n) => String(n).padStart(2, '0');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const VISTAS = { dia: 'Día', semana: 'Semana', mes: 'Mes', anio: 'Año' };
// Semana del año (ISO 8601: la semana 1 es la que tiene el primer jueves de enero)
const lunesIso = (y, n) => { const x = new Date(y, 0, 4, 12); x.setDate(x.getDate() - ((x.getDay() + 6) % 7) + (n - 1) * 7); return isoDay(x); };
const semanaIso = (d) => { const x = new Date(lunes(d) + 'T12:00:00'); x.setDate(x.getDate() + 3); const y = x.getFullYear(); return { y, n: 1 + Math.round((x - new Date(lunesIso(y, 1) + 'T12:00:00')) / 6048e5) - 0 }; };
const semanasDe = (y) => semanaIso(`${y}-12-28`).n;
const sumarMeses = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(1); x.setMonth(x.getMonth() + n); return isoDay(x); };
const fcorta = (d) => new Date(d + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');

// Trae todas las filas aunque pasen de 1.000 (límite de cada consulta)
async function todas(consulta) {
  const filas = [];
  for (let i = 0; ; i += 1000) {
    const parte = ok(await consulta().range(i, i + 999));
    filas.push(...parte);
    if (parte.length < 1000) return filas;
  }
}

export async function render(el, params) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(params.d || '') ? params.d : today();
  const vista = VISTAS[params.v] ? params.v : (esEscritorio() ? 'semana' : 'dia');
  const tec = params.t || '';
  const Y = Number(d.slice(0, 4)), Mi = Number(d.slice(5, 7)) - 1;
  const mes1 = `${Y}-${pad(Mi + 1)}-01`;
  // Rango de fechas que se ve en pantalla
  let desde, hasta;
  if (vista === 'semana') { desde = lunes(d); hasta = addDays(desde, 7); }
  else if (vista === 'mes') { desde = lunes(mes1) > mes1 ? addDays(lunes(mes1), -7) : lunes(mes1); hasta = sumarMeses(mes1, 1); }
  else if (vista === 'anio') { desde = `${Y}-01-01`; hasta = `${Y + 1}-01-01`; }
  else { desde = d; hasta = addDays(d, 1); }
  const iso = (x) => new Date(x + 'T00:00:00').toISOString();
  const verRep = puedeVentana('rep');
  const colsCita = vista === 'anio' ? 'id,inicio,estado,tecnico_id' : '*,clientes(id,nombre,telefono,email),motos(id,marca,modelo,matricula)';
  const [citas, reps] = await Promise.all([
    todas(() => { let q = sb.from('citas').select(colsCita).gte('inicio', iso(desde)).lt('inicio', iso(hasta)).order('inicio'); if (tec) q = q.eq('tecnico_id', tec); return q; }),
    // Lo que se hizo en el taller: motos que entraron y reparaciones que se terminaron en esas fechas
    verRep ? todas(() => {
      let q = sb.from('reparaciones').select(vista === 'anio' ? 'id,estado,fecha_entrada,fecha_fin,tecnico_id' : 'id,numero,estado,fecha_entrada,fecha_fin,tecnico_id,motivo,clientes(nombre),motos(marca,modelo,matricula)')
        .or(`and(fecha_entrada.gte.${iso(desde)},fecha_entrada.lt.${iso(hasta)}),and(fecha_fin.gte.${iso(desde)},fecha_fin.lt.${iso(hasta)})`).order('fecha_entrada');
      if (tec) q = q.eq('tecnico_id', tec); return q;
    }).catch(() => []) : Promise.resolve([]),
  ]);
  const enRango = (f) => f && isoDay(f) >= desde && isoDay(f) < hasta;
  const entradas = reps.filter((r) => enRango(r.fecha_entrada));
  const terminadas = reps.filter((r) => enRango(r.fecha_fin));
  const porDia = (lista, campo) => { const m = {}; lista.forEach((x) => { const k = isoDay(x[campo]); (m[k] ||= []).push(x); }); return m; };
  const citasDia = porDia(citas, 'inicio'), entDia = porDia(entradas, 'fecha_entrada'), finDia = porDia(terminadas, 'fecha_fin');
  const activas = (cs) => (cs || []).filter((c) => c.estado !== 'cancelada');

  const link = (o) => '#/agenda?' + new URLSearchParams({ d, v: vista, ...(tec ? { t: tec } : {}), ...o }).toString();
  const sem = semanaIso(d);
  const anterior = { dia: addDays(d, -1), semana: addDays(d, -7), mes: sumarMeses(mes1, -1), anio: `${Y - 1}-${d.slice(5, 7)}-01` }[vista];
  const siguiente = { dia: addDays(d, 1), semana: addDays(d, 7), mes: sumarMeses(mes1, 1), anio: `${Y + 1}-${d.slice(5, 7)}-01` }[vista];
  const periodo = { dia: 'este día', semana: 'esta semana', mes: 'este mes', anio: 'este año' }[vista];

  // Selectores para ir directamente a una semana, un mes o un año
  const yHoy = new Date().getFullYear();
  const anios = []; for (let a = Math.max(yHoy, Y) + 1; a >= Math.min(yHoy, Y) - 5; a--) anios.push(a);
  const selAnio = `<select class="inp" aria-label="Año" data-ir="anio">${anios.map((a) => opt(a, a, vista === 'semana' ? sem.y : Y)).join('')}</select>`;
  const selMes = `<select class="inp" aria-label="Mes" data-ir="mes">${MESES.map((m, i) => opt(i, cap(m), Mi)).join('')}</select>`;
  const semanas = []; for (let n = 1; n <= semanasDe(sem.y); n++) { const l = lunesIso(sem.y, n); semanas.push(opt(n, `Semana ${n} · ${fcorta(l)} al ${fcorta(addDays(l, 5))}`, sem.n)); }
  const selSemana = `<select class="inp" aria-label="Semana del año" data-ir="semana">${semanas.join('')}</select>`;
  const selectores = {
    dia: `<input class="inp" type="date" value="${attr(d)}" aria-label="Ir a fecha" data-fecha>`,
    semana: selSemana + selAnio,
    mes: selMes + selAnio,
    anio: selAnio,
  }[vista];

  const citaBtn = (c) => `<button type="button" class="cita ${c.estado === 'cancelada' ? 'cancelada' : ''}" data-cita="${c.id}" style="--c:${attr(colorTecnico(c.tecnico_id))}">
      <b>${ftime(c.inicio)} · ${esc(c.clientes?.nombre || 'Sin cliente')}</b>
      <span>${esc(c.servicio)}</span>${c.motos ? `<span class="muted"> · ${esc(c.motos.marca + ' ' + c.motos.modelo)}</span>` : ''}
      <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="small muted">${esc(nombreTecnico(c.tecnico_id))}</span>${chip(ESTADOS_CITA, c.estado)}</div>
    </button>`;
  const motoDe = (r) => (r.motos ? `${r.motos.marca} ${r.motos.modelo}${r.motos.matricula ? ' · ' + r.motos.matricula : ''}` : '');
  const repLink = (r, tipo) => `<a class="ag-rep ${tipo}" href="#/reparacion/${r.id}" title="${attr(r.motivo || '')}">
      <b>${tipo === 'fin' ? '✓ Terminada' : '↘ Entra'} · ${esc(r.numero || 'Orden')}</b>
      <span>${esc(r.clientes?.nombre || '')}${r.motos ? ` · ${esc(motoDe(r))}` : ''}</span></a>`;
  const repsDia = (dia) => (entDia[dia] || []).map((r) => repLink(r, 'ent')).join('') + (finDia[dia] || []).map((r) => repLink(r, 'fin')).join('');
  const domingoConAlgo = (dias) => dias.some((x) => new Date(x + 'T12:00:00').getDay() === 0 && (citasDia[x] || entDia[x] || finDia[x]));

  let cuerpo;
  if (vista === 'semana') {
    const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(desde, i));
    const ver = domingoConAlgo(dias) ? dias : dias.slice(0, 6);
    cuerpo = `<div class="week" style="--dias:${ver.length}">` + ver.map((dia) => {
      const f = new Date(dia + 'T12:00:00');
      const cs = citasDia[dia] || [];
      const extra = repsDia(dia);
      return `<div class="wday ${dia === today() ? 'today' : ''}">
        <h3><a href="${link({ v: 'dia', d: dia })}" class="ag-ir">${esc(cap(f.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })))}</a><a href="#/cita/nueva?d=${dia}" aria-label="Nueva cita el ${attr(dia)}">+</a></h3>
        ${cs.map(citaBtn).join('')}${extra}${!cs.length && !extra ? '<span class="muted small">Libre</span>' : ''}
      </div>`;
    }).join('') + '</div>';
  } else if (vista === 'mes') {
    const dias = []; for (let x = desde; x < hasta || new Date(x + 'T12:00:00').getDay() !== 1; x = addDays(x, 1)) dias.push(x);
    const siete = domingoConAlgo(dias);
    const ver = siete ? dias : dias.filter((x) => new Date(x + 'T12:00:00').getDay() !== 0);
    cuerpo = `<div class="ag-mes" style="--dias:${siete ? 7 : 6}">
      ${DIAS.slice(0, siete ? 7 : 6).map((n) => `<div class="ag-dsem">${n}</div>`).join('')}
      ${ver.map((dia) => {
        const fuera = dia.slice(0, 7) !== mes1.slice(0, 7);
        const cs = citasDia[dia] || [], en = entDia[dia] || [], fi = finDia[dia] || [];
        return `<div class="ag-celda ${fuera ? 'fuera' : ''} ${dia === today() ? 'today' : ''}">
          <div class="ag-cab"><a class="ag-num" href="${link({ v: 'dia', d: dia })}" aria-label="Ver el ${attr(fdatel(dia + 'T12:00:00'))}">${Number(dia.slice(8))}</a>
          <a class="ag-mas" href="${link({ v: 'dia', d: dia })}" title="Ver todas las citas del día" hidden></a>
          ${en.length || fi.length ? `<a class="ag-res" href="${link({ v: 'dia', d: dia })}" title="${en.length} ${en.length === 1 ? 'moto entró' : 'motos entraron'} · ${fi.length} ${fi.length === 1 ? 'reparación terminada' : 'reparaciones terminadas'}">${en.length ? `<span class="ent">↘ ${en.length}<em> ${en.length === 1 ? 'entrada' : 'entradas'}</em></span>` : ''}${fi.length ? `<span class="fin">✓ ${fi.length}<em> ${fi.length === 1 ? 'terminada' : 'terminadas'}</em></span>` : ''}</a>` : ''}</div>
          <div class="ag-lista">${cs.map((c) => `<button type="button" class="ag-mini ${c.estado === 'cancelada' ? 'cancelada' : ''}" data-cita="${c.id}" style="--c:${attr(colorTecnico(c.tecnico_id))}">${ftime(c.inicio)} ${esc(c.clientes?.nombre || c.servicio || 'Cita')}</button>`).join('')}</div>
          ${activas(cs).length ? `<span class="ag-nc">${activas(cs).length} ${activas(cs).length === 1 ? 'cita' : 'citas'}</span>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  } else if (vista === 'anio') {
    const nivel = (n) => (n <= 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 9 ? 3 : 4);
    cuerpo = `<div class="ag-anio">${MESES.map((m, i) => {
      const m1 = `${Y}-${pad(i + 1)}-01`, fin = sumarMeses(m1, 1);
      const dentro = (k) => k >= m1 && k < fin;
      const nCitas = activas(citas.filter((c) => dentro(isoDay(c.inicio)))).length;
      const nEnt = entradas.filter((r) => dentro(isoDay(r.fecha_entrada))).length;
      const nFin = terminadas.filter((r) => dentro(isoDay(r.fecha_fin))).length;
      const hueco = (new Date(m1 + 'T12:00:00').getDay() + 6) % 7;
      const celdas = [];
      for (let k = 0; k < hueco; k++) celdas.push('<span></span>');
      for (let x = m1; x < fin; x = addDays(x, 1)) {
        const n = activas(citasDia[x]).length + (entDia[x] || []).length + (finDia[x] || []).length;
        celdas.push(`<a href="${link({ v: 'dia', d: x })}" class="n${nivel(n)} ${x === today() ? 'today' : ''}" title="${attr(fdatel(x + 'T12:00:00'))}: ${n ? n + ' movimientos' : 'sin movimientos'}">${Number(x.slice(8))}</a>`);
      }
      return `<div class="ag-mesmini ${m1.slice(0, 7) === today().slice(0, 7) ? 'actual' : ''}">
        <a class="ag-mesnom" href="${link({ v: 'mes', d: m1 })}">${cap(m)}</a>
        <div class="ag-tot small" title="${nCitas} ${nCitas === 1 ? 'cita' : 'citas'}${verRep ? ` · ${nEnt} ${nEnt === 1 ? 'moto entró' : 'motos entraron'} · ${nFin} ${nFin === 1 ? 'reparación terminada' : 'reparaciones terminadas'}` : ''}"><span><b>${nCitas}</b> ${nCitas === 1 ? 'cita' : 'citas'}</span>${verRep ? `<span class="ent">↘ <b>${nEnt}</b></span><span class="fin">✓ <b>${nFin}</b></span>` : ''}</div>
        <div class="ag-cal">${DIAS.map((n) => `<i>${n[0]}</i>`).join('')}${celdas.join('')}</div>
      </div>`;
    }).join('')}</div>
    <div class="ag-ley small muted">${verRep ? '↘ motos que entraron · ✓ reparaciones terminadas. ' : ''}Menos <span class="n0"></span><span class="n1"></span><span class="n2"></span><span class="n3"></span><span class="n4"></span> Más movimientos (citas, entradas y reparaciones terminadas). Pulsa un día para verlo o un mes para abrirlo.</div>`;
  } else {
    const horas = [];
    for (let h = 9; h < 19; h++) if (h !== 14) horas.push(h);
    const extra = repsDia(d);
    cuerpo = `${extra ? `<div class="card ag-hecho"><h2>En el taller este día</h2><div class="ag-hecho-l">${extra}</div></div>` : ''}
    <div class="card daylist"><div class="list">${horas.map((h) => {
      const cs = citas.filter((c) => new Date(c.inicio).getHours() === h || (h === 9 && new Date(c.inicio).getHours() < 9) || (h === 18 && new Date(c.inicio).getHours() > 18) || (h === 13 && new Date(c.inicio).getHours() === 14));
      return `<div style="align-items:flex-start"><b class="num" style="width:50px;padding-top:10px">${pad(h)}:00</b>
        <div class="grow" style="gap:8px">${cs.map(citaBtn).join('')}
        <a class="small" href="#/cita/nueva?d=${d}&h=${pad(h)}:00" style="padding:10px 0">+ Añadir cita</a></div></div>`;
    }).join('')}</div></div>`;
  }

  const nCitas = activas(citas).length;
  const resumen = `${nCitas} ${nCitas === 1 ? 'cita' : 'citas'} ${periodo}` + (verRep && (entradas.length || terminadas.length) ? ` · ${entradas.length} ${entradas.length === 1 ? 'moto entró' : 'motos entraron'} · ${terminadas.length} ${terminadas.length === 1 ? 'reparación terminada' : 'reparaciones terminadas'}` : '');
  el.innerHTML = `
  <div class="head"><div class="t"><h1>Agenda</h1><div class="muted">${esc(resumen)}</div></div>
    <div class="actions"><a class="btn pri" href="#/cita/nueva?d=${vista === 'dia' || vista === 'semana' ? d : (today() >= desde && today() < hasta ? today() : d)}">${I.plus} Nueva cita</a></div></div>
  <div class="ag-top">
    <nav class="tabs" aria-label="Vista">${Object.entries(VISTAS).map(([k, t]) => `<a href="${link({ v: k })}" class="${vista === k ? 'on' : ''}">${t}</a>`).join('')}</nav>
    <div class="agenda-bar">
      <a class="btn sm" href="${link({ d: anterior })}" aria-label="Anterior">${I.left}</a>
      ${vista === 'dia' ? `<span class="day">${esc(fdatel(d + 'T12:00:00'))}</span>` : `<span class="ag-sel">${selectores}</span>`}
      <a class="btn sm" href="${link({ d: siguiente })}" aria-label="Siguiente">${I.right}</a>
      <a class="btn sm" href="${link({ d: today() })}">Hoy</a>
      ${vista === 'dia' ? selectores : ''}
      <select class="inp" aria-label="Técnico" data-tec>${opt('', 'Todo el equipo', tec)}${state.perfiles.filter((p) => p.activo).map((p) => opt(p.id, p.nombre, tec)).join('')}</select>
    </div>
  </div>
  <div data-sync></div>
  ${cuerpo}`;
  pintarAvisoSync(el.querySelector('[data-sync]'), tec ? nombreTecnico(tec) : '');

  if (vista === 'mes') ajustarMes(el);
  el.querySelector('[data-fecha]')?.addEventListener('change', (e) => { if (e.target.value) location.hash = link({ d: e.target.value }); });
  el.querySelectorAll('[data-ir]').forEach((s) => s.addEventListener('change', () => {
    const v = (k) => el.querySelector(`[data-ir="${k}"]`)?.value;
    let nd;
    if (s.dataset.ir === 'semana') nd = lunesIso(sem.y, Number(v('semana')));
    else if (vista === 'semana') { const a = Number(v('anio')); nd = lunesIso(a, Math.min(sem.n, semanasDe(a))); }
    else nd = `${v('anio')}-${pad(Number(v('mes') ?? Mi) + 1)}-01`;
    location.hash = link({ d: nd });
  }));
  el.querySelector('[data-tec]').addEventListener('change', (e) => { location.hash = '#/agenda?' + new URLSearchParams({ d, v: vista, ...(e.target.value ? { t: e.target.value } : {}) }); });
  el.querySelectorAll('[data-cita]').forEach((b) => b.addEventListener('click', () => abrirCita(citas.find((c) => c.id == b.dataset.cita), () => render(el, params))));
  if (params.c) { const c = citas.find((x) => x.id == params.c); if (c && vista !== 'anio') abrirCita(c, () => render(el, params)); }
}

// Vista Mes en ordenador: el calendario ocupa justo el alto que queda en la pantalla
// (sin scroll) y cada día enseña las citas que caben; las demás, en "+N más".
let ajusteMes = null;
function ajustarMes(el) {
  const grid = el.querySelector('.ag-mes');
  if (!grid) return;
  const ajustar = () => {
    if (!grid.isConnected) { window.removeEventListener('resize', ajusteMes); ajusteMes = null; return; }
    const movil = window.matchMedia('(max-width: 720px)').matches;
    const filas = grid.querySelectorAll('.ag-celda').length / (Number(getComputedStyle(grid).getPropertyValue('--dias')) || 6);
    if (movil) { grid.style.height = ''; grid.style.gridTemplateRows = ''; }
    else {
      const main = grid.closest('.main');
      const abajo = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 14;
      const libre = window.innerHeight - grid.getBoundingClientRect().top - window.scrollY - abajo - 2;
      grid.style.height = Math.max(libre, 22 + filas * 48) + 'px';
      grid.style.gridTemplateRows = `auto repeat(${filas}, minmax(0, 1fr))`;
      // Lo que aún sobresalga por abajo (márgenes del marco), se le quita al calendario
      const sobra = document.documentElement.scrollHeight - window.innerHeight;
      if (sobra > 0 && libre > 22 + filas * 48) grid.style.height = Math.max(libre - sobra, 22 + filas * 48) + 'px';
    }
    grid.querySelectorAll('.ag-celda').forEach((c) => {
      const mas = c.querySelector('.ag-mas');
      const lista = c.querySelector('.ag-lista');
      if (!mas || !lista) return;
      let ocultas = 0;
      [...lista.children].forEach((b) => {
        const fuera = !movil && (b.offsetLeft > 4 || b.offsetTop + b.offsetHeight > lista.clientHeight + 1);
        b.style.visibility = fuera ? 'hidden' : '';
        if (fuera) ocultas++;
      });
      mas.hidden = !ocultas;
      mas.innerHTML = `+${ocultas}<em> más</em>`;
    });
  };
  if (ajusteMes) window.removeEventListener('resize', ajusteMes);
  ajusteMes = ajustar;
  window.addEventListener('resize', ajusteMes);
  ajustar();
  document.fonts?.ready.then(ajustar); // con la letra ya cargada, los días miden distinto
}

export function abrirCita(c, recargar) {
  const ini = new Date(c.inicio);
  const body = `
    <p style="margin:0"><b>${esc(c.clientes?.nombre || 'Sin cliente')}</b>${c.clientes?.telefono ? ` · <a href="tel:${attr(c.clientes.telefono)}">${esc(c.clientes.telefono)}</a>` : ''}<br>
    <span class="muted">${c.motos ? esc(`${c.motos.marca} ${c.motos.modelo} · ${c.motos.matricula || ''}`) : 'Sin moto'}</span></p>
    <div class="form">
      <div class="field"><label for="c-fecha">Fecha</label><input id="c-fecha" type="date" name="fecha" value="${isoDay(ini)}"></div>
      <div class="field"><label for="c-hora">Hora</label><input id="c-hora" type="time" step="900" name="hora" value="${ftime(ini)}"></div>
      <div class="field"><label for="c-dur">Duración (min)</label><input id="c-dur" type="number" min="10" max="600" step="5" name="duracion_min" value="${c.duracion_min}"></div>
      <div class="field"><label for="c-serv">Servicio</label><input id="c-serv" name="servicio" maxlength="120" value="${attr(c.servicio)}"></div>
      <div class="field"><label for="c-tec">Técnico</label><select id="c-tec" name="tecnico_id">${tecnicoOpts(c.tecnico_id)}</select></div>
      <div class="field"><label for="c-est">Estado</label><select id="c-est" name="estado">${Object.entries(ESTADOS_CITA).map(([k, [t]]) => opt(k, t, c.estado)).join('')}</select></div>
      <div class="field full"><label for="c-notas">Notas</label><textarea id="c-notas" name="notas" maxlength="1000">${esc(c.notas || '')}</textarea></div>
    </div>
    <div class="actions">
      <a class="btn" href="#/recepcion?cita=${c.id}">Recibir moto (hoja de autorización)</a>
      ${c.clientes ? `<a class="btn" href="#/cliente/${c.clientes.id}">Ficha del cliente</a>` : ''}
      <button type="button" class="btn danger" data-borrar>Eliminar cita</button>
    </div>
    ${c.clientes && c.estado !== 'cancelada' ? botonesAviso(new Date(c.inicio) > new Date() ? 'recordatorio' : 'confirmacion', c, c.clientes, c.motos) : ''}`;
  const m = modal('Cita', body, {
    onOk: async (root) => {
      const f = Object.fromEntries([...root.querySelectorAll('[name]')].map((e) => [e.name, e.value.trim()]));
      if (!f.fecha || !f.hora) throw new Error('Indica fecha y hora');
      const upd = {
        inicio: new Date(`${f.fecha}T${f.hora}:00`).toISOString(), duracion_min: Number(f.duracion_min) || 60,
        servicio: f.servicio || 'Cita', tecnico_id: f.tecnico_id || null, estado: f.estado, notas: f.notas || null,
      };
      ok(await sb.from('citas').update(upd).eq('id', c.id));
      toast('Cita guardada');
      recargar();
    },
  });
  m.querySelector('[data-borrar]').addEventListener('click', async () => {
    if (!(await confirmar('¿Eliminar esta cita? Si solo se ha anulado, mejor marca el estado "Cancelada".', 'Eliminar'))) return;
    try { ok(await sb.from('citas').delete().eq('id', c.id)); m.remove(); toast('Cita eliminada'); recargar(); } catch (e) { fail(e); }
  });
}
