-- Marcos de perfil · Rare Candy!
-- Ejecutar en Supabase DESPUÉS de adviento.sql. Se puede repetir sin perder datos.
--   bruja  → al menos 1 prompt aprobado en Promptober
--   corona → al menos 1 prompt aprobado en el Calendario de Adviento
-- Los jugadores no leen ni escriben las tablas directamente: solo usan las funciones públicas.

create table if not exists public.profile_frames (
  user_id uuid primary key,
  frame text not null,
  updated_at timestamptz not null default now()
);
alter table public.profile_frames enable row level security;
revoke all on table public.profile_frames from public, anon, authenticated;

-- Avisos de "ganaste un marco" que el jugador ya vio.
create table if not exists public.frame_notices (
  user_id uuid not null,
  frame text not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, frame)
);
alter table public.frame_notices enable row level security;
revoke all on table public.frame_notices from public, anon, authenticated;

-- Marcos que ganó un jugador.
create or replace function public.frames_owned(p_user uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when exists (select 1 from public.promptober_submissions where user_id = p_user and status = 'approved') then 'bruja' end,
    case when exists (select 1 from public.advent_submissions where user_id = p_user and status = 'approved') then 'corona' end
  ], null)
$$;

-- Marcos que se ganaron (solo los míos) y el marco puesto de cada jugador.
create or replace function public.frames_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception using errcode = 'P0001', message = 'Inicia sesión.'; end if;
  return jsonb_build_object(
    'owned', to_jsonb(public.frames_owned(auth.uid())),
    'unseen', coalesce((select jsonb_agg(f) from unnest(public.frames_owned(auth.uid())) f
                        where not exists (select 1 from public.frame_notices n where n.user_id = auth.uid() and n.frame = f)), '[]'::jsonb),
    'frames', coalesce((select jsonb_object_agg(user_id, frame) from public.profile_frames), '{}'::jsonb));
end $$;

-- Ponerse un marco ganado, o quitarlo con null.
create or replace function public.frames_select(p_frame text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception using errcode = 'P0001', message = 'Inicia sesión.'; end if;
  if p_frame is null or p_frame = '' then
    delete from public.profile_frames where user_id = auth.uid();
    return;
  end if;
  if not (p_frame = any (public.frames_owned(auth.uid()))) then
    raise exception using errcode = 'P0001', message = 'Todavía no ganaste ese marco.';
  end if;
  insert into public.profile_frames (user_id, frame) values (auth.uid(), p_frame)
  on conflict (user_id) do update set frame = excluded.frame, updated_at = now();
end $$;

-- Marcar como visto el aviso de un marco ganado.
create or replace function public.frames_ack(p_frame text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception using errcode = 'P0001', message = 'Inicia sesión.'; end if;
  if p_frame = any (public.frames_owned(auth.uid())) then
    insert into public.frame_notices (user_id, frame) values (auth.uid(), p_frame) on conflict do nothing;
  end if;
end $$;

revoke all on function public.frames_owned(uuid) from public, anon, authenticated;
revoke all on function public.frames_state(), public.frames_select(text), public.frames_ack(text) from public, anon;
grant execute on function public.frames_state(), public.frames_select(text), public.frames_ack(text) to authenticated;
