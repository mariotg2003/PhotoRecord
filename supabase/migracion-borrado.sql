-- Ejecutar antes de desplegar la versión con copias PNG y borrado.
begin;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'photos') then
    raise exception 'No existe el bucket photos. Ejecuta primero schema.sql';
  end if;
end $$;
update storage.buckets set file_size_limit = 8388608,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
  where id = 'photos';

create table if not exists public.photo_cleanup (
  path text primary key,
  created_at timestamptz not null default now()
);
alter table public.photo_cleanup enable row level security;
drop policy if exists "members read photo cleanup" on public.photo_cleanup;
drop policy if exists "members delete photo cleanup" on public.photo_cleanup;
create policy "members read photo cleanup" on public.photo_cleanup for select to authenticated using (public.is_member());
create policy "members delete photo cleanup" on public.photo_cleanup for delete to authenticated using (public.is_member());
grant select, delete on public.photo_cleanup to authenticated;

create or replace function public.require_collage_snapshot()
returns trigger language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('photorecord-memory-deletion'));
  if new.collage is not null and new.photo_path is null and new.photo_url is null then
    raise exception 'El collage necesita una copia de imagen. Actualiza la aplicación.';
  end if;
  return new;
end $$;
drop trigger if exists collage_snapshot on public.memories;
create trigger collage_snapshot before insert or update of collage, photo_path, photo_url on public.memories
  for each row execute function public.require_collage_snapshot();

create or replace function public.delete_memories(p_ids uuid[], p_album_id text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'No autorizado'; end if;
  perform pg_advisory_xact_lock(hashtext('photorecord-memory-deletion'));
  if p_ids is null or cardinality(p_ids) = 0 or array_position(p_ids, null) is not null or
    (select count(distinct id) from unnest(p_ids) as u(id)) <> cardinality(p_ids) then
    raise exception 'Lista de recuerdos no válida';
  end if;
  if exists (select 1 from unnest(p_ids) as u(id) left join public.memories m on m.id = u.id where m.id is null) then
    raise exception 'Los recuerdos han cambiado. Recarga antes de borrar';
  end if;
  if p_album_id is not null and (
    not exists (select 1 from public.albums where id = p_album_id) or
    exists (select 1 from public.memories where id = any(p_ids) and to_char(date, 'YYYY-MM') <> p_album_id) or
    exists (select 1 from public.memories where to_char(date, 'YYYY-MM') = p_album_id and not (id = any(p_ids)))
  ) then raise exception 'El álbum ha cambiado. Recarga antes de borrar'; end if;
  if exists (
    select 1 from public.memories m where not (m.id = any(p_ids)) and m.collage is not null
      and m.photo_path is null and m.photo_url is null
      and case when jsonb_typeof(m.collage->'photoIds') = 'array'
        then exists (select 1 from jsonb_array_elements_text(m.collage->'photoIds') as source(id) where source.id = any(p_ids::text[]))
        else true end
  ) then raise exception 'Hay collages sin copia de imagen. No se ha borrado ningún recuerdo'; end if;

  insert into public.photo_cleanup (path)
    select distinct m.photo_path from public.memories m
      where m.id = any(p_ids) and m.photo_path is not null
        and not exists (select 1 from public.memories other where other.photo_path = m.photo_path and not (other.id = any(p_ids)))
    on conflict (path) do nothing;
  update public.albums set cover_id = null where cover_id = any(p_ids);
  delete from public.memories where id = any(p_ids);
  if p_album_id is not null then delete from public.albums where id = p_album_id; end if;
end $$;

revoke delete on public.memories, public.albums from authenticated;
revoke execute on function public.delete_memories(uuid[], text) from public, anon, authenticated;
grant execute on function public.delete_memories(uuid[], text) to authenticated;

commit;
