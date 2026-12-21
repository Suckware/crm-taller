-- Seguridad: puntos "a mejorar" de la auditoría del 20-dic-2026.
--   1. Cierre de sesión por inactividad, por usuario (30 min a 5 h, en tramos de media hora).
--   2. Facturas emitidas: ya no se pueden cambiar por la API (número, fecha, cliente...;
--      y nada de nada una vez cobradas o anuladas). Las funciones del propio programa
--      (facturar, rectificar, remesas) siguen pudiendo, porque corren con permisos del sistema.
--   3. Facturar, anular y generar remesas exigen la ventana de Facturación del rol.
--   4. Las ventanas del rol también se aplican en la base de datos al resto de tablas.
--   5. El rol anónimo (sin iniciar sesión) ya no tiene permisos sobre las tablas ni las
--      funciones; search_path fijo en dos funciones.
-- Sin DROP: solo se añaden cosas o se cambian con CREATE OR REPLACE / ALTER.

-- 1. Inactividad ------------------------------------------------------------------
alter table public.perfiles add column if not exists inactividad_min smallint not null default 30;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'perfiles_inactividad_min_check') then
    alter table public.perfiles add constraint perfiles_inactividad_min_check
      check (inactividad_min between 30 and 300 and inactividad_min % 30 = 0);
  end if;
end $$;
comment on column public.perfiles.inactividad_min is 'Minutos sin uso tras los que se cierra la sesión (30 a 300, de 30 en 30)';

-- Nadie se cambia su propio tiempo de inactividad (igual que el rol o los dispositivos)
create or replace function public.tg_perfiles_protege()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and tg_op = 'UPDATE' and new.id = auth.uid() and (
       new.rol is distinct from old.rol or new.activo is distinct from old.activo
    or new.acceso_ios is distinct from old.acceso_ios or new.acceso_android is distinct from old.acceso_android
    or new.acceso_windows is distinct from old.acceso_windows or new.acceso_otros is distinct from old.acceso_otros
    or new.inactividad_min is distinct from old.inactividad_min) then
    raise exception 'No puedes cambiar tu propio rol, acceso, dispositivos ni cierre por inactividad. Pídeselo a otro administrador.';
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.rol = 'admin' and old.activo
     and (tg_op = 'DELETE' or new.rol <> 'admin' or not new.activo)
     and not exists (select 1 from public.perfiles x where x.rol = 'admin' and x.activo and x.id <> old.id) then
    raise exception 'Tiene que quedar al menos un administrador activo';
  end if;
  return coalesce(new, old);
end $$;

-- 2. Facturas emitidas -------------------------------------------------------------
-- Solo se vigilan los cambios hechos por un usuario a través de la API. Las funciones
-- del programa con permisos del sistema (facturar, rectificar, remesas, devolver recibo)
-- corren como su propietario y no pasan por aquí.
create or replace function public.tg_factura_protege()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if new.numero is distinct from old.numero or new.fecha is distinct from old.fecha
     or new.cliente_id is distinct from old.cliente_id or new.tipo is distinct from old.tipo
     or new.rectifica_id is distinct from old.rectifica_id or new.reparacion_id is distinct from old.reparacion_id
     or new.periodo_desde is distinct from old.periodo_desde or new.periodo_hasta is distinct from old.periodo_hasta
     or new.motivo_rectificacion is distinct from old.motivo_rectificacion
     or new.created_at is distinct from old.created_at or new.uid is distinct from old.uid then
    raise exception 'Una factura emitida no se puede cambiar (número, fecha, cliente...). Si hay un error, anúlala con una rectificativa.';
  end if;

  if old.estado <> 'pendiente' then
    if new.estado is distinct from old.estado or new.base is distinct from old.base or new.cuota is distinct from old.cuota
       or new.total is distinct from old.total or new.impuesto_nombre is distinct from old.impuesto_nombre
       or new.impuesto_pct is distinct from old.impuesto_pct or new.forma_pago is distinct from old.forma_pago
       or new.cobrada_en is distinct from old.cobrada_en then
      raise exception 'Esta factura ya está % y no se puede cambiar.', old.estado;
    end if;
  elsif new.estado not in ('pendiente', 'cobrada') then
    raise exception 'Para anular una factura usa "Anular (rectificativa)".';
  end if;
  return new;
end $$;

create or replace trigger factura_protege before update on public.facturas
  for each row execute function public.tg_factura_protege();

-- 3. Facturar y remesas exigen la ventana de Facturación ----------------------------
-- Se añade la comprobación al principio de cada función, sin tocar el resto.
do $$
declare
  f text; def text; nuevo text;
  chequeo constant text := E'begin\n  if not public.puede_ventana(''fact'') then raise exception ''Tu rol no tiene la ventana de Facturación''; end if;';
begin
  foreach f in array array['facturar_reparacion', 'facturar_albaranes', 'rectificar_factura', 'crear_remesa'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p
     where p.proname = f and p.pronamespace = 'public'::regnamespace;
    if def is null then raise exception 'No existe la función %', f; end if;
    continue when position('puede_ventana(''fact'')' in def) > 0; -- ya hecho
    nuevo := regexp_replace(def, '\mbegin\M', chequeo);              -- solo el primer begin
    if nuevo = def then raise exception 'No se ha podido modificar %', f; end if;
    execute nuevo;
  end loop;
end $$;

-- 4. Ventanas del rol en el resto de tablas ----------------------------------------
-- Política restrictiva: además de lo que ya exige cada tabla, el rol tiene que tener
-- alguna de las ventanas que usan esa tabla. Hoy todos los roles tienen todas las
-- ventanas (salvo Facturación para el mecánico), así que nadie nota el cambio; protege
-- los roles que se creen con menos ventanas.
do $$
declare
  t record;
  cond text;
begin
  for t in select * from (values
    ('clientes',          array['clientes', 'agenda', 'rep', 'fact']),
    ('contactos',         array['clientes', 'agenda', 'rep', 'fact']),
    ('motos',             array['clientes', 'agenda', 'rep', 'fact']),
    ('citas',             array['agenda', 'rep', 'clientes']),
    ('reparaciones',      array['rep', 'agenda', 'clientes', 'fact']),
    ('reparacion_horas',  array['rep', 'fact']),
    ('reparacion_piezas', array['rep', 'almacen', 'clientes', 'fact']),
    ('piezas',            array['almacen', 'rep', 'clientes', 'fact']),
    ('proveedores',       array['almacen', 'clientes', 'rep', 'fact']),
    ('movimientos_stock', array['almacen', 'rep', 'clientes'])
  ) as x(tabla, ventanas) loop
    select string_agg(format('(select public.puede_ventana(%L))', v), ' or ') into cond from unnest(t.ventanas) v;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t.tabla and policyname = 'ventana_rol') then
      execute format('alter policy ventana_rol on public.%I using (%s) with check (%s)', t.tabla, cond, cond);
    else
      execute format('create policy ventana_rol on public.%I as restrictive for all to authenticated using (%s) with check (%s)', t.tabla, cond, cond);
    end if;
  end loop;
end $$;

-- 5. Recortar la API ---------------------------------------------------------------
-- Sin sesión no se usa nada del esquema public (la recuperación de contraseña va por
-- una función con la clave de servicio).
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- Funciones: quien ya podía usarlas (usuarios con sesión, servicio) lo conserva con
-- un permiso propio; se quita el permiso general y el de anon.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as fn,
                  has_function_privilege('authenticated', p.oid, 'execute') as auth,
                  has_function_privilege('service_role', p.oid, 'execute') as serv
           from pg_proc p
           left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
           where p.pronamespace = 'public'::regnamespace and d.objid is null loop
    if r.auth then execute format('grant execute on function %s to authenticated', r.fn); end if;
    if r.serv then execute format('grant execute on function %s to service_role', r.fn); end if;
    execute format('revoke execute on function %s from public, anon', r.fn);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;

alter function public.sesion_minutos_caducidad() set search_path = public;
alter function public.plataforma_permitida(public.perfiles, text) set search_path = public;
