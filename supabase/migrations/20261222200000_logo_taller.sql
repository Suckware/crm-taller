-- Logo del taller configurable (Configuración › Logo y colores).
-- El logo se guarda en un único archivo público: marca/logo.png (cualquiera puede
-- verlo, como el de la web, porque sale en la pantalla de entrada). Solo el
-- administrador puede subirlo, cambiarlo o quitarlo. config.logo_version cambia en
-- cada subida para que los equipos no se queden con el logo viejo en caché.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marca', 'marca', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy marca_admin_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'marca' and name = 'logo.png' and (select public.es_admin()));
create policy marca_admin_cambia on storage.objects for update to authenticated
  using (bucket_id = 'marca' and (select public.es_admin()))
  with check (bucket_id = 'marca' and name = 'logo.png' and (select public.es_admin()));
create policy marca_admin_borra on storage.objects for delete to authenticated
  using (bucket_id = 'marca' and (select public.es_admin()));
-- Para sustituir un archivo (upsert) Supabase también necesita poder leerlo.
create policy marca_admin_lee on storage.objects for select to authenticated
  using (bucket_id = 'marca' and (select public.es_admin()));

alter table public.config add column if not exists logo_version text;
