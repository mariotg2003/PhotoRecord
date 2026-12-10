-- Ejecutar antes de desplegar la versión con fotos retro.
-- Los recuerdos existentes no se modifican ni se vuelven a puntuar.
begin;

alter table public.memories add column if not exists is_retro boolean not null default false;
alter table public.memories drop constraint if exists memories_retro_photo_check;
alter table public.memories add constraint memories_retro_photo_check
  check (not is_retro or (collage is null and (photo_path is not null or photo_url is not null)));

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
revoke execute on function public.credit_memory_points() from public, anon, authenticated;

commit;
