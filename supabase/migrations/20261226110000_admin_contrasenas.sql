-- 1.4.3 · El administrador pone contraseñas, quita o da acceso y crea usuarios.
--
-- La contraseña la cambia la función Edge "admin-usuarios" (necesita la clave de
-- servicio). Lo que toca la base de datos va por estas funciones, que se llaman
-- con la sesión del propio administrador: así es_admin() decide quién puede, y el
-- Registro de cambios apunta quién lo hizo (nunca la contraseña).

alter table public.perfiles
  add column if not exists debe_cambiar_clave boolean not null default false,
  add column if not exists clave_cambiada_en timestamptz;

comment on column public.perfiles.debe_cambiar_clave is 'El administrador le puso una contraseña provisional: al entrar tiene que poner la suya';
comment on column public.perfiles.clave_cambiada_en is 'Última vez que el administrador le puso contraseña';

-- Después de poner la contraseña: se apunta, se marca si la tiene que cambiar
-- al entrar y se cierran sus sesiones en todos los equipos.
create or replace function public.admin_tras_poner_clave(p_user uuid, p_cambiar boolean)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  if p_user = auth.uid() then raise exception 'Tu propia contraseña se cambia en Mi perfil'; end if;
  update public.perfiles
     set debe_cambiar_clave = coalesce(p_cambiar, false), clave_cambiada_en = now()
   where id = p_user;
  if not found then raise exception 'Ese usuario no existe'; end if;
  delete from public.sesiones where user_id = p_user;
  delete from auth.sessions where user_id = p_user; -- la contraseña antigua y sus sesiones dejan de valer
end;
$$;

-- Alta del perfil de un usuario nuevo (la cuenta de acceso la crea antes la función Edge).
create or replace function public.admin_alta_usuario(
  p_id uuid, p_usuario text, p_nombre text, p_rol text, p_color text, p_precio_hora numeric,
  p_ios boolean, p_android boolean, p_windows boolean, p_otros boolean, p_cambiar boolean, p_correo text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare v_correo text := lower(trim(coalesce(p_correo, '')));
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  if p_usuario !~ '^[a-z0-9._-]{2,40}$' then raise exception 'Usuario no válido'; end if;
  if length(trim(coalesce(p_nombre, ''))) = 0 or length(p_nombre) > 80 then raise exception 'Escribe el nombre'; end if;
  if not exists (select 1 from public.roles where clave = p_rol) then raise exception 'Ese rol no existe'; end if;
  if exists (select 1 from public.perfiles where lower(usuario) = p_usuario) then raise exception 'Ya hay un usuario con ese nombre de usuario'; end if;
  if not (p_ios or p_android or p_windows or p_otros) then raise exception 'Marca al menos un dispositivo'; end if;
  if v_correo <> '' and (length(v_correo) > 120 or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'El correo no es válido'; end if;
  insert into public.perfiles (id, usuario, nombre, rol, color, precio_hora, activo,
                               acceso_ios, acceso_android, acceso_windows, acceso_otros, debe_cambiar_clave, clave_cambiada_en)
  values (p_id, p_usuario, trim(p_nombre), p_rol,
          case when p_color ~ '^#[0-9A-Fa-f]{6}$' then p_color else '#1F3A6E' end,
          greatest(coalesce(p_precio_hora, 0), 0), true,
          p_ios, p_android, p_windows, p_otros, coalesce(p_cambiar, false), now());
  if v_correo <> '' then
    insert into public.usuarios_correo (user_id, correo) values (p_id, v_correo)
    on conflict (user_id) do update set correo = excluded.correo;
  end if;
end;
$$;

-- El propio usuario ya ha puesto su contraseña: deja de pedírsela al entrar.
create or replace function public.clave_puesta_por_mi()
returns void
language sql volatile security definer set search_path = public
as $$
  update public.perfiles set debe_cambiar_clave = false where id = auth.uid() and debe_cambiar_clave
$$;

revoke all on function public.admin_tras_poner_clave(uuid, boolean) from public, anon;
revoke all on function public.admin_alta_usuario(uuid, text, text, text, text, numeric, boolean, boolean, boolean, boolean, boolean, text) from public, anon;
revoke all on function public.clave_puesta_por_mi() from public, anon;
grant execute on function public.admin_tras_poner_clave(uuid, boolean) to authenticated;
grant execute on function public.admin_alta_usuario(uuid, text, text, text, text, numeric, boolean, boolean, boolean, boolean, boolean, text) to authenticated;
grant execute on function public.clave_puesta_por_mi() to authenticated;
