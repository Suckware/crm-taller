-- Correo saliente del taller configurable desde Configuración › Correo.
--
-- El administrador elige el servidor (Gmail, Yahoo, el de su dominio...) y pone
-- el usuario y la contraseña de aplicación. La contraseña se guarda CIFRADA en
-- Supabase Vault y nadie la puede leer desde la app: solo las funciones del
-- servidor (clave de servicio) la usan para enviar.
--
-- Se guarda como en cualquier programa de correo: servidor entrante (POP3 o IMAP)
-- y servidor saliente (SMTP), con puerto y cifrado. Para enviar solo se usa el
-- saliente; el entrante queda guardado para usarlo más adelante (por ejemplo,
-- leer respuestas de clientes).
--
-- Supabase no deja salir por los puertos 25 y 587, así que el saliente va por 465 (SSL) o 2525.

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

create table if not exists privado.correo_smtp (
  id int primary key default 1 check (id = 1),
  host text not null check (host ~ '^[A-Za-z0-9.-]{3,120}$'),
  puerto int not null check (puerto between 1 and 65535 and puerto not in (25, 587)),
  usuario text not null check (length(usuario) between 3 and 200),
  remitente text not null check (remitente ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'),
  nombre text not null default 'Taller' check (length(nombre) between 1 and 80),
  cifrado text not null default 'ssl' check (cifrado in ('ssl', 'starttls')),
  entrante_tipo text check (entrante_tipo in ('imap', 'pop3')),
  entrante_host text check (entrante_host ~ '^[A-Za-z0-9.-]{3,120}$'),
  entrante_puerto int check (entrante_puerto between 1 and 65535),
  entrante_cifrado text check (entrante_cifrado in ('ssl', 'starttls', 'ninguno')),
  clave_id uuid,
  actualizado timestamptz not null default now(),
  actualizado_por uuid
);
alter table privado.correo_smtp enable row level security;
alter table privado.correo_smtp force row level security;
revoke all on privado.correo_smtp from public, anon, authenticated;

-- Lo que ve el administrador (nunca la contraseña).
create or replace function public.correo_config()
returns table (host text, puerto int, cifrado text, usuario text, remitente text, nombre text,
  entrante_tipo text, entrante_host text, entrante_puerto int, entrante_cifrado text, tiene_clave boolean, actualizado timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  return query
    select c.host, c.puerto, c.cifrado, c.usuario, c.remitente, c.nombre,
           c.entrante_tipo, c.entrante_host, c.entrante_puerto, c.entrante_cifrado, c.clave_id is not null, c.actualizado
    from privado.correo_smtp c where c.id = 1;
end $$;

-- Guarda la configuración (p: objeto con los campos). p.clave vacía o ausente = dejar la que había.
create or replace function public.correo_guardar(p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_antes privado.correo_smtp;
  v_nuevo privado.correo_smtp;
  v_clave text := nullif(p ->> 'clave', '');
  v_nombre_usuario text;
  v_campos text[] := '{}';
  v_k text;
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  if (p ->> 'puerto')::int in (25, 587) then
    raise exception 'El servidor de la nube no deja enviar por el puerto %. Usa el 465 (SSL).', p ->> 'puerto';
  end if;
  select * into v_antes from privado.correo_smtp where id = 1;
  v_id := v_antes.clave_id;

  if v_clave is not null then
    if length(v_clave) > 200 then raise exception 'La contraseña es demasiado larga'; end if;
    if v_id is null then
      v_id := vault.create_secret(v_clave, 'correo_smtp_clave', 'Contraseña del correo del taller');
    else
      perform vault.update_secret(v_id, v_clave);
    end if;
  end if;
  if v_id is null then raise exception 'Escribe la contraseña del correo'; end if;

  insert into privado.correo_smtp as c (id, host, puerto, cifrado, usuario, remitente, nombre,
      entrante_tipo, entrante_host, entrante_puerto, entrante_cifrado, clave_id, actualizado, actualizado_por)
  values (1, lower(trim(p ->> 'host')), (p ->> 'puerto')::int, coalesce(nullif(p ->> 'cifrado', ''), 'ssl'),
      trim(p ->> 'usuario'), lower(trim(p ->> 'remitente')), coalesce(nullif(trim(p ->> 'nombre'), ''), 'Taller'),
      nullif(p ->> 'entrante_tipo', ''), nullif(lower(trim(p ->> 'entrante_host')), ''), nullif(p ->> 'entrante_puerto', '')::int,
      nullif(p ->> 'entrante_cifrado', ''), v_id, now(), auth.uid())
  on conflict (id) do update set host = excluded.host, puerto = excluded.puerto, cifrado = excluded.cifrado,
    usuario = excluded.usuario, remitente = excluded.remitente, nombre = excluded.nombre,
    entrante_tipo = excluded.entrante_tipo, entrante_host = excluded.entrante_host,
    entrante_puerto = excluded.entrante_puerto, entrante_cifrado = excluded.entrante_cifrado,
    clave_id = excluded.clave_id, actualizado = excluded.actualizado, actualizado_por = excluded.actualizado_por
  returning * into v_nuevo;

  -- Queda en el registro de cambios (la contraseña, oculta)
  for v_k in select jsonb_object_keys(to_jsonb(v_nuevo)) loop
    if v_k in ('id', 'clave_id', 'actualizado', 'actualizado_por') then continue; end if;
    if v_antes.id is null or (to_jsonb(v_nuevo) -> v_k) is distinct from (to_jsonb(v_antes) -> v_k) then v_campos := v_campos || v_k; end if;
  end loop;
  if v_clave is not null then v_campos := v_campos || 'contraseña'::text; end if;
  select pf.nombre into v_nombre_usuario from public.perfiles pf where pf.id = auth.uid();
  insert into public.registro_cambios (usuario_id, usuario_nombre, tabla, accion, registro_id, referencia, campos, antes, despues, es_linea, precio_cambiado)
  values (auth.uid(), coalesce(v_nombre_usuario, 'Usuario desconocido'), 'correo', case when v_antes.id is null then 'alta' else 'cambio' end, '1',
    'Correo del taller', v_campos,
    case when v_antes.id is null then null else to_jsonb(v_antes) - 'clave_id' - 'actualizado_por' - 'id' end,
    (to_jsonb(v_nuevo) - 'clave_id' - 'actualizado_por' - 'id') || case when v_clave is not null then jsonb_build_object('contraseña', '(oculto)') else '{}'::jsonb end,
    false, false);
end $$;

-- Quita la configuración y borra la contraseña del Vault.
create or replace function public.correo_borrar()
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  delete from privado.correo_smtp where id = 1 returning clave_id into v_id;
  if v_id is not null then delete from vault.secrets where id = v_id; end if;
end $$;

-- Solo para las funciones del servidor (clave de servicio): datos para enviar.
create or replace function public.correo_smtp_servicio()
returns table (host text, puerto int, cifrado text, usuario text, remitente text, nombre text, clave text)
language sql stable security definer set search_path = ''
as $$
  select c.host, c.puerto, c.cifrado, c.usuario, c.remitente, c.nombre, s.decrypted_secret
  from privado.correo_smtp c join vault.decrypted_secrets s on s.id = c.clave_id
  where c.id = 1
$$;

revoke all on function public.correo_config() from public, anon;
revoke all on function public.correo_guardar(jsonb) from public, anon;
revoke all on function public.correo_borrar() from public, anon;
revoke all on function public.correo_smtp_servicio() from public, anon, authenticated;
grant execute on function public.correo_config() to authenticated;
grant execute on function public.correo_guardar(jsonb) to authenticated;
grant execute on function public.correo_borrar() to authenticated;
grant execute on function public.correo_smtp_servicio() to service_role;
