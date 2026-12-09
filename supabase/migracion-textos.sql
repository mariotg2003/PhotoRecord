-- Ejecutar antes de desplegar la personalización de textos.
begin;

create table if not exists public.appearance (
  id boolean primary key default true check (id),
  revision bigint not null default 0,
  brand text not null default 'PhotoRecord',
  header_subtitle text not null default 'TU DIARIO DE MOMENTOS',
  eyebrow text not null default 'TU RINCÓN ESPECIAL',
  heading text not null default 'La vida está hecha de',
  heading_highlight text not null default 'momentos.',
  intro text not null default 'Guarda las pequeñas historias que merecen quedarse contigo para siempre.'
);
insert into public.appearance (id) values (true) on conflict (id) do nothing;
alter table public.appearance enable row level security;
drop policy if exists "members read appearance" on public.appearance;
drop policy if exists "members update appearance" on public.appearance;
create policy "members read appearance" on public.appearance for select to authenticated using (public.is_member());
create policy "members update appearance" on public.appearance for update to authenticated using (public.is_member()) with check (public.is_member());
grant select, update on public.appearance to authenticated;
create or replace function public.advance_appearance_revision() returns trigger
language plpgsql set search_path = public as $$
begin
  new.revision := old.revision + 1;
  return new;
end $$;
drop trigger if exists appearance_revision on public.appearance;
create trigger appearance_revision before update on public.appearance
  for each row execute function public.advance_appearance_revision();

commit;
