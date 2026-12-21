-- IBAN de los clientes cifrado en la base de datos.
--
-- La clave está en Supabase Vault (secreto "iban_clave", creada aquí al azar: nadie la ve).
-- El IBAN se cifra al guardarlo (trigger) y en las tablas solo queda:
--   iban_cifrado  el IBAN cifrado (pgp_sym_encrypt, AES)
--   iban_oculto   para enseñarlo en pantalla: "ES12 •••• 1234"
--   iban          vacío siempre (la web y el importador siguen mandándolo aquí al guardar)
-- Solo se descifra dentro de la base de datos: al crear una remesa y al descargar su
-- fichero SEPA (función sepa_recibos, solo administrador).
-- Sin DROP.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'iban_clave') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'iban_clave',
      'Clave para cifrar los IBAN de los clientes. No borrar: sin ella no se pueden leer.');
  end if;
end $$;

create or replace function privado.iban_clave()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'iban_clave'
$$;

create or replace function privado.cifrar_iban(p text)
returns text language sql stable security definer set search_path = '' as $$
  select case when p is null then null
    else encode(extensions.pgp_sym_encrypt(p, privado.iban_clave(), 'cipher-algo=aes256'), 'base64') end
$$;

create or replace function privado.descifrar_iban(p text)
returns text language sql stable security definer set search_path = '' as $$
  select case when p is null then null
    else extensions.pgp_sym_decrypt(decode(p, 'base64'), privado.iban_clave()) end
$$;

create or replace function privado.ocultar_iban(p text)
returns text language sql immutable set search_path = '' as $$
  select case when p is null then null when length(p) > 8 then left(p, 4) || ' •••• ' || right(p, 4) else p end
$$;

revoke all on all functions in schema privado from public, anon, authenticated;

-- Columnas nuevas
alter table public.datos_bancarios add column if not exists iban_cifrado text;
alter table public.datos_bancarios add column if not exists iban_oculto text;
alter table public.remesa_recibos add column if not exists iban_cifrado text;

-- Al guardar: se cifra lo que llegue en "iban" y se deja vacío. Si no llega IBAN, el
-- cifrado no se toca (así guardar el titular o el banco no lo borra).
create or replace function public.tg_cifrar_iban()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.iban is not null then
    new.iban_cifrado := privado.cifrar_iban(new.iban);
    if tg_table_name = 'datos_bancarios' then new.iban_oculto := privado.ocultar_iban(new.iban); end if;
    new.iban := case when tg_table_name = 'remesa_recibos' then privado.ocultar_iban(new.iban) else null end;
  end if;
  return new;
end $$;
revoke all on function public.tg_cifrar_iban() from public, anon, authenticated;

-- Para quitar el IBAN de un cliente a propósito
create or replace function public.quitar_iban(p_cliente bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador'; end if;
  update datos_bancarios set iban_cifrado = null, iban_oculto = null where cliente_id = p_cliente;
end $$;
revoke all on function public.quitar_iban(bigint) from public, anon;
grant execute on function public.quitar_iban(bigint) to authenticated;

-- Los que ya están guardados (antes de crear el trigger, para no cifrarlos dos veces)
update public.datos_bancarios
   set iban_cifrado = privado.cifrar_iban(iban), iban_oculto = privado.ocultar_iban(iban), iban = null
 where iban is not null;
update public.remesa_recibos
   set iban_cifrado = privado.cifrar_iban(iban), iban = privado.ocultar_iban(iban)
 where iban is not null and iban_cifrado is null;

create or replace trigger cifrar_iban before insert or update on public.datos_bancarios
  for each row execute function public.tg_cifrar_iban();
create or replace trigger cifrar_iban before insert or update on public.remesa_recibos
  for each row execute function public.tg_cifrar_iban();

-- La remesa lee el IBAN cifrado del cliente y lo descifra solo para copiarlo al recibo
-- (el trigger del recibo lo vuelve a cifrar al momento).
do $$
declare def text; nuevo text;
begin
  select pg_get_functiondef('public.crear_remesa(bigint[], date, text)'::regprocedure) into def;
  if position('iban_cifrado' in def) > 0 then return; end if;
  nuevo := replace(def, 'if b.iban is null or', 'if b.iban_cifrado is null or');
  nuevo := replace(nuevo, 'coalesce(nullif(b.titular, ''''), cli.nombre), b.iban,',
                          'coalesce(nullif(b.titular, ''''), cli.nombre), privado.descifrar_iban(b.iban_cifrado),');
  if nuevo = def or position('privado.descifrar_iban' in nuevo) = 0 or position('b.iban_cifrado is null' in nuevo) = 0 then
    raise exception 'No se ha podido adaptar crear_remesa';
  end if;
  execute nuevo;
end $$;

-- Recibos de una remesa con el IBAN completo, para el fichero SEPA. Solo administrador.
create or replace function public.sepa_recibos(p_remesa bigint)
returns setof public.remesa_recibos language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() or not public.puede_ventana('fact') then raise exception 'Solo el administrador'; end if;
  return query
    select (jsonb_populate_record(r, jsonb_build_object('iban', privado.descifrar_iban(r.iban_cifrado)))).*
    from remesa_recibos r
    where r.remesa_id = p_remesa and r.estado in ('incluido', 'cobrado', 'devuelto')
    order by r.id;
end $$;
revoke all on function public.sepa_recibos(bigint) from public, anon;
grant execute on function public.sepa_recibos(bigint) to authenticated;

-- En el registro de cambios, el IBAN cifrado y el oculto también salen como "(oculto)"
create or replace trigger registro_cambios after insert or update or delete on public.datos_bancarios
  for each row execute function public.tg_registro_cambios('updated_at', '', '', 'titular,iban,bic,banco,mandato_sepa,fecha_mandato,iban_cifrado,iban_oculto');
