-- Ejecutar antes de desplegar la gestión de recompensas.
begin;

alter table public.rewards add column if not exists active boolean not null default true;

drop policy if exists "members update available rewards" on public.rewards;
drop policy if exists "members delete available rewards" on public.rewards;
create policy "members update available rewards" on public.rewards for update to authenticated
  using (public.is_member() and status = 'AVAILABLE')
  with check (public.is_member() and status = 'AVAILABLE');
create policy "members delete available rewards" on public.rewards for delete to authenticated
  using (public.is_member() and status = 'AVAILABLE');
grant update, delete on public.rewards to authenticated;

create or replace function public.redeem_reward(p_reward_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_reward public.rewards; v_total int;
begin
  if not public.is_member() then raise exception 'No autorizado'; end if;
  select * into v_reward from public.rewards where id = p_reward_id and status = 'AVAILABLE' and active for update;
  if not found then raise exception 'La recompensa ya no está disponible'; end if;
  update public.shared_points set total_points = total_points - v_reward.points_cost, updated_at = now()
    where total_points >= v_reward.points_cost returning total_points into v_total;
  if not found then raise exception 'Puntos insuficientes'; end if;
  update public.rewards set status = 'PENDING', redeemed_by = auth.uid(), redeemed_at = now() where id = p_reward_id;
  insert into public.point_transactions (user_id, amount, reason, type)
    values (auth.uid(), -v_reward.points_cost, 'Canje: ' || v_reward.title, 'REDEEM');
  return v_total;
end $$;

commit;
