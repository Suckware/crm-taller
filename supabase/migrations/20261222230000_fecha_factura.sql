-- Elegir la fecha de la factura al facturar (Felix, 22-dic-2026).
-- Al facturar sale la fecha de hoy y se puede cambiar (por ejemplo, facturar el día 2
-- con fecha del día 1). Vale para la factura de una orden y para las agrupadas.
-- Si la fecha queda antes que la última factura, la pantalla avisa y deja seguir.
--
-- Las dos funciones reciben un parámetro nuevo, p_fecha, que es opcional: si no llega
-- (versiones anteriores de la app), la factura sale con la fecha de hoy, como antes.
-- No se permite una fecha posterior a hoy.

drop function if exists public.facturar_reparacion(bigint, integer);
drop function if exists public.facturar_albaranes(bigint[], integer);

-- Comprueba la fecha elegida y la devuelve (hoy si no se eligió ninguna)
create or replace function public._fecha_factura(p_fecha date) returns date
language plpgsql stable security definer set search_path = public as $$
begin
  if p_fecha is null then return public.hoy_taller(); end if;
  if p_fecha > public.hoy_taller() then raise exception 'La fecha de la factura no puede ser posterior a hoy'; end if;
  if p_fecha < public.hoy_taller() - 366 then raise exception 'La fecha de la factura no puede ser de hace más de un año'; end if;
  return p_fecha;
end $$;
revoke all on function public._fecha_factura(date) from public, anon, authenticated;

create or replace function public.facturar_reparacion(p_reparacion bigint, p_impuesto integer, p_fecha date default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare r reparaciones%rowtype; imp impuestos%rowtype; fid bigint; v_dia date; v_fecha date;
begin
  if not public.puede_ventana('fact') then raise exception 'Tu rol no tiene la ventana de Facturación'; end if;
  if not public.es_oficina() then raise exception 'No tienes permiso para facturar'; end if;
  v_fecha := public._fecha_factura(p_fecha);
  perform 1 from config where id = 1 for update; -- una facturación a la vez
  select * into r from reparaciones where id = p_reparacion;
  if not found then raise exception 'Reparación no encontrada'; end if;
  if public.reparacion_facturada(p_reparacion) then raise exception 'Esta reparación ya tiene factura'; end if;
  select * into imp from impuestos where id = p_impuesto and activo;
  if not found then select * into imp from impuestos where por_defecto limit 1; end if;
  if imp.id is null then raise exception 'No hay impuesto configurado'; end if;
  v_dia := coalesce(public.dia_taller(r.fecha_fin), public.hoy_taller());
  insert into facturas (numero, fecha, cliente_id, reparacion_id, impuesto_nombre, impuesto_pct, periodo_desde, periodo_hasta)
    values (public._siguiente_factura(), v_fecha, r.cliente_id, r.id, imp.nombre, imp.porcentaje, v_dia, v_dia)
    returning id into fid;
  insert into factura_reparaciones (factura_id, reparacion_id) values (fid, r.id);
  perform public._lineas_reparacion(fid, r.id, 0);
  perform public._cerrar_factura(fid);
  return fid;
end $$;

create or replace function public.facturar_albaranes(p_reparaciones bigint[], p_impuesto integer, p_fecha date default null) returns bigint[]
language plpgsql security definer set search_path = public as $$
declare
  imp impuestos%rowtype; r reparaciones%rowtype; g record; rep record; fid bigint; k integer; v_ids bigint[] := '{}'; v_sel bigint[]; v_fecha date;
begin
  if not public.puede_ventana('fact') then raise exception 'Tu rol no tiene la ventana de Facturación'; end if;
  if not public.es_oficina() then raise exception 'No tienes permiso para facturar'; end if;
  v_fecha := public._fecha_factura(p_fecha);
  select array_agg(distinct x) into v_sel from unnest(p_reparaciones) x where x is not null;
  if coalesce(array_length(v_sel, 1), 0) = 0 then raise exception 'Marca al menos un albarán'; end if;
  if array_length(v_sel, 1) > 2000 then raise exception 'Demasiados albaranes de una vez (máximo 2000)'; end if;
  select * into imp from impuestos where id = p_impuesto and activo;
  if not found then select * into imp from impuestos where por_defecto limit 1; end if;
  if imp.id is null then raise exception 'No hay impuesto configurado'; end if;
  perform 1 from config where id = 1 for update; -- una facturación a la vez: nada se factura dos veces

  -- comprobar cada orden antes de emitir nada (o se hace todo o nada)
  for r in select * from reparaciones where id = any (v_sel) loop
    if r.estado not in ('lista', 'entregada') or r.fecha_fin is null then raise exception 'La orden % todavía no está terminada', r.numero; end if;
    if public.reparacion_facturada(r.id) then raise exception 'La orden % ya está facturada', r.numero; end if;
    if not exists (select 1 from reparacion_horas h where h.reparacion_id = r.id) and not exists (select 1 from reparacion_piezas p where p.reparacion_id = r.id) then
      raise exception 'La orden % no tiene piezas ni horas', r.numero;
    end if;
  end loop;
  if (select count(*) from reparaciones where id = any (v_sel)) <> array_length(v_sel, 1) then raise exception 'Alguna orden no existe'; end if;

  for g in
    select r2.cliente_id, date_trunc('month', public.dia_taller(r2.fecha_fin))::date as mes,
           min(public.dia_taller(r2.fecha_fin)) as desde, max(public.dia_taller(r2.fecha_fin)) as hasta
    from reparaciones r2 where r2.id = any (v_sel) group by 1, 2 order by 1, 2
  loop
    insert into facturas (numero, fecha, cliente_id, reparacion_id, impuesto_nombre, impuesto_pct, periodo_desde, periodo_hasta)
      values (public._siguiente_factura(), v_fecha, g.cliente_id, null, imp.nombre, imp.porcentaje, g.desde, g.hasta)
      returning id into fid;
    k := 0;
    for rep in
      select r2.id from reparaciones r2
      where r2.id = any (v_sel) and r2.cliente_id = g.cliente_id and date_trunc('month', public.dia_taller(r2.fecha_fin))::date = g.mes
      order by r2.fecha_fin, r2.id
    loop
      insert into factura_reparaciones (factura_id, reparacion_id) values (fid, rep.id);
      perform public._lineas_reparacion(fid, rep.id, k * 10);
      k := k + 1;
    end loop;
    -- con una sola orden, queda enlazada como siempre
    if k = 1 then update facturas set reparacion_id = (select reparacion_id from factura_reparaciones where factura_id = fid) where id = fid; end if;
    perform public._cerrar_factura(fid);
    v_ids := v_ids || fid;
  end loop;
  return v_ids;
end $$;

revoke all on function public.facturar_reparacion(bigint, integer, date) from public, anon;
revoke all on function public.facturar_albaranes(bigint[], integer, date) from public, anon;
grant execute on function public.facturar_reparacion(bigint, integer, date), public.facturar_albaranes(bigint[], integer, date) to authenticated;

-- Para el aviso de la pantalla: la última factura ordinaria (por fecha) que hay emitida
create or replace function public.ultima_factura()
returns table (numero text, fecha date)
language sql stable security definer set search_path = public as $$
  select f.numero, f.fecha from facturas f
  where public.es_oficina() and public.puede_ventana('fact') and f.tipo = 'ordinaria'
  order by f.fecha desc, f.id desc limit 1
$$;
revoke all on function public.ultima_factura() from public, anon;
grant execute on function public.ultima_factura() to authenticated;

notify pgrst, 'reload schema';
