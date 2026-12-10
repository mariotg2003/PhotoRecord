-- Ejecutar antes de desplegar la versión que no llama a add_points.
-- Los recuerdos existentes no se vuelven a puntuar.
begin;

alter table public.memories add column if not exists is_retro boolean not null default false;
alter table public.memories drop constraint if exists memories_retro_photo_check;
alter table public.memories add constraint memories_retro_photo_check
  check (not is_retro or (collage is null and (photo_path is not null or photo_url is not null)));

alter table public.point_transactions add column if not exists source_memory_id uuid;
create unique index if not exists point_transactions_memory_once on public.point_transactions (source_memory_id) where source_memory_id is not null;

create or replace function public.credit_memory_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_amount int; v_reason text;
begin
  if not public.is_member() then raise exception 'No autorizado'; end if;
  v_amount := case when new.collage is not null then 15 when new.is_retro then 20 else 10 end;
  v_reason := case when new.collage is not null then 'Collage creado' when new.is_retro then 'Recuerdo con cámara retro' else 'Recuerdo guardado' end;
  update public.shared_points set total_points = total_points + v_amount, updated_at = now()
    where id = (select id from public.shared_points limit 1);
  if not found then raise exception 'No existe el saldo compartido'; end if;
  insert into public.point_transactions (user_id, amount, reason, type, source_memory_id)
    values (auth.uid(), v_amount, v_reason, 'EARN', new.id);
  return new;
end $$;

drop trigger if exists memory_points on public.memories;
create trigger memory_points after insert on public.memories
  for each row execute function public.credit_memory_points();
revoke execute on function public.credit_memory_points() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('public.add_points(integer,text,text)') is not null then
    revoke execute on function public.add_points(int, text, text) from public, anon, authenticated;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and
    not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shared_points') then
    alter publication supabase_realtime add table public.shared_points;
  end if;
end $$;

commit;
