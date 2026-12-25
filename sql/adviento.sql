-- =====================================================================
-- Calendario de Adviento 2026 · Rare Candy!
-- ---------------------------------------------------------------------
-- Cómo instalarlo en Supabase (SQL Editor), en este orden:
--   1. Este archivo completo (adviento.sql).
--   2. adviento-especies.sql (lista de especies de PokeAPI).
--   3. Añade a los admins:   insert into public.advent_admins (user_id) values ('<uuid>');
-- Se puede volver a ejecutar sin perder datos (la bolsa de regalos se reescribe
-- con la lista de este archivo).
--
-- Reglas:
--   · 31 prompts, uno por día. Se pueden registrar en cualquier orden entre el 1 y
--     el 31 de diciembre. En los días 1-24 y 26-30, al aprobarse el prompt se abre
--     un regalo al azar de la bolsa (35 papeletas; ninguna sale dos veces a la
--     misma persona). Los prompts 25 y 31 cuentan para el total, pero su regalo es
--     el especial de ese día.
--   · Se aceptan narrativas y dibujos (máximo 7 dibujos por participante); no edits.
--   · 3 fragmentos de Ditto = un Ditto en la caja (se entrega al salir el tercero).
--   · 25 de diciembre: un Pokémon baby a elección para todos, más un legendario
--     o mítico a elección para quien tenga 15 prompts aprobados.
--   · 31 de diciembre: un Pokémon shiny a elección para todos. Solo Pokémon base: sin
--     evoluciones, legendarios, míticos, Ultraentes, Paradoja ni Hisui.
--   · Los regalos del 25 y del 31 solo se reclaman ese mismo día.
--
-- Todo pasa por advent_state() y advent_action(); las tablas no se leen
-- directamente desde la web (RLS activado y sin políticas).
-- =====================================================================

-- ---------- Configuración ----------

-- Zona horaria del evento: decide cuándo empieza "el 25" y "el 31".
create or replace function public.advent_tz() returns text
language sql immutable as $$ select 'America/Mexico_City' $$;

create or replace function public.advent_year() returns int
language sql immutable as $$ select 2026 $$;

-- Días con prompt: los 31.
create or replace function public.advent_prompt_days() returns int[]
language sql immutable as $$ select array(select d from generate_series(1, 31) d) $$;

-- Días cuyo regalo sale de la bolsa: 1-30 excepto el 25 (el 25 y el 31 son regalos para todos).
create or replace function public.advent_pool_days() returns int[]
language sql immutable as $$ select array(select d from generate_series(1, 30) d where d <> 25) $$;

-- Máximo de dibujos por participante (los rechazados no cuentan). Los edits no se aceptan.
create or replace function public.advent_max_drawings() returns int
language sql immutable as $$ select 7 $$;

create table if not exists public.advent_admins (
  user_id uuid primary key
);

-- Ajustes sueltos. 'fecha_prueba' (AAAA-MM-DD) hace que SOLO los admins vean
-- el evento como si fuera ese día, para probar el 25 o el 31 antes de tiempo.
-- Bórrala al terminar:  delete from public.advent_settings where key = 'fecha_prueba';
create table if not exists public.advent_settings (
  key text primary key,
  value text not null
);

-- ---------- Datos ----------

create table if not exists public.advent_species (
  id int primary key,
  name text not null,
  types text[] not null default '{}',
  gender_rate int not null default 4,   -- -1 sin género; 0-8 = octavos de probabilidad de hembra
  baby boolean not null default false,  -- pool de Huevo Baby de la guardería
  legendary boolean not null default false,
  mythical boolean not null default false,
  hisui boolean not null default false,
  clase text not null default 'Común'
);
-- Elegibles para el shiny del 31 (lo rellena adviento-especies.sql).
alter table public.advent_species add column if not exists base_shiny boolean not null default false;

-- Bolsa de regalos de los días con prompt. Cada fila es una papeleta: los objetos
-- repetidos (2 Master Balls, 5 fragmentos de Ditto…) son filas distintas.
-- section indica qué se entrega:
--   items / balls / economy → se suma qty a trainer_inventory.inventory.<section>.<inv_key>
--   xp     → se suma qty a inventory.xp (experiencia del entrenador)
--   fossil → un fósil clásico al azar (items.fossilXxx)
--   typed  → un Pokémon común y base de un tipo al azar (sin evoluciones ni babies), a la caja
--   ditto  → un fragmento de Ditto; al juntar 3 llega un Ditto a la caja
create table if not exists public.advent_gift_pool (
  id text primary key,
  name text not null,
  description text not null default '',
  image text not null default '',
  section text not null,
  inv_key text not null check (inv_key ~ '^[A-Za-z0-9_]{1,40}$'),
  qty int not null default 1 check (qty > 0),
  active boolean not null default true
);
alter table public.advent_gift_pool drop constraint if exists advent_gift_pool_section_check;
alter table public.advent_gift_pool add constraint advent_gift_pool_section_check
  check (section in ('items', 'balls', 'economy', 'xp', 'fossil', 'typed', 'ditto'));

create table if not exists public.advent_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  prompt int not null check (prompt between 1 and 31),
  format text not null check (format in ('narrativa', 'edit', 'dibujo')),
  url text not null check (url ~* '^https?://' and length(url) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  unique (user_id, prompt)
);
-- Cuándo se pagó la recompensa del prompt aprobado (₽120 y 60 XP, igual que Promptober).
alter table public.advent_submissions add column if not exists rewarded_at timestamptz;
create index if not exists advent_submissions_status_idx on public.advent_submissions (status, updated_at);

-- Regalos abiertos o reclamados. kind: 'pool' (días con prompt), 'baby' y 'legendary' (25), 'shiny' (31).
create table if not exists public.advent_gifts (
  user_id uuid not null,
  day int not null check (day between 1 and 31),
  kind text not null check (kind in ('pool', 'baby', 'legendary', 'shiny')),
  gift_id text references public.advent_gift_pool (id),
  pokemon jsonb,
  opened_at timestamptz not null default now(),
  primary key (user_id, day, kind)
);
-- Lo que tocó en concreto (qué fósil, qué Pokémon, cuántos fragmentos): name/image/description.
alter table public.advent_gifts add column if not exists detail jsonb;

-- Idempotencia: si la respuesta se pierde, reenviar el mismo request_id
-- devuelve el mismo resultado en vez de volver a sortear.
create table if not exists public.advent_requests (
  request_id uuid primary key,
  user_id uuid not null,
  action text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.advent_admins      enable row level security;
alter table public.advent_settings    enable row level security;
alter table public.advent_species     enable row level security;
alter table public.advent_gift_pool   enable row level security;
alter table public.advent_submissions enable row level security;
alter table public.advent_gifts       enable row level security;
alter table public.advent_requests    enable row level security;

-- Bolsa de regalos: 35 papeletas. Para cambiarla, edita esta lista y vuelve a ejecutar
-- el archivo. Las papeletas que ya no estén en la lista se desactivan (no se borran,
-- porque los regalos ya abiertos las referencian).
insert into public.advent_gift_pool (id, name, description, image, section, inv_key, qty) values
  ('poke-1', 'Poké Ball', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/poke-ball.png', 'balls', 'poke', 1),
  ('super-1', 'Super Ball', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/great-ball.png', 'balls', 'super', 1),
  ('ultra-1', 'Ultra Ball', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/ultra-ball.png', 'balls', 'ultra', 1),
  ('master-1', 'Master Ball', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/master-ball.png', 'balls', 'master', 1),
  ('master-2', 'Master Ball', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/master-ball.png', 'balls', 'master', 1),
  ('shiny-1', 'Ticket Shiny', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/mysticticket.png', 'items', 'shinyTicket', 1),
  ('shiny-2', 'Ticket Shiny', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/mysticticket.png', 'items', 'shinyTicket', 1),
  ('egg-1', 'Huevo Pokémon', 'Llévalo a la guardería.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/mystery-egg.png', 'items', 'egg', 1),
  ('refresco-1', 'Refresco', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/soda-pop.png', 'items', 'refresco', 1),
  ('refresco-2', 'Refresco', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/soda-pop.png', 'items', 'refresco', 1),
  ('fossil-1', 'Fósil aleatorio', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/helix-fossil.png', 'fossil', 'fossil', 1),
  ('typed-1', 'Pokémon de tipo', 'Llegó a tu caja Pokémon.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/poke-ball.png', 'typed', 'pokemon', 1),
  ('rainbow-1', 'Fragmento Arcoíris', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/comet-shard.png', 'items', 'rainbowShard', 1),
  ('rainbow-2', 'Fragmento Arcoíris', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/comet-shard.png', 'items', 'rainbowShard', 1),
  ('rainbow-3', 'Fragmento Arcoíris', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/comet-shard.png', 'items', 'rainbowShard', 1),
  ('ditto-1', 'Fragmento de Ditto', 'Junta 3 fragmentos y obtendrás un Ditto.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/132.png', 'ditto', 'fragment', 1),
  ('ditto-2', 'Fragmento de Ditto', 'Junta 3 fragmentos y obtendrás un Ditto.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/132.png', 'ditto', 'fragment', 1),
  ('ditto-3', 'Fragmento de Ditto', 'Junta 3 fragmentos y obtendrás un Ditto.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/132.png', 'ditto', 'fragment', 1),
  ('ditto-4', 'Fragmento de Ditto', 'Junta 3 fragmentos y obtendrás un Ditto.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/132.png', 'ditto', 'fragment', 1),
  ('ditto-5', 'Fragmento de Ditto', 'Junta 3 fragmentos y obtendrás un Ditto.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/132.png', 'ditto', 'fragment', 1),
  ('coins-50', '50 Pokécoins', 'Se suman a tus ahorros.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/amulet-coin.png', 'economy', 'savings', 50),
  ('coins-100', '100 Pokécoins', 'Se suman a tus ahorros.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/nugget.png', 'economy', 'savings', 100),
  ('coins-300', '300 Pokécoins', 'Se suman a tus ahorros.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/relic-gold.png', 'economy', 'savings', 300),
  ('xp-50', '+50 XP', 'Se suman a tu experiencia de entrenador.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/exp-candy-s.png', 'xp', 'xp', 50),
  ('xp-100', '+100 XP', 'Se suman a tu experiencia de entrenador.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/lucky-egg.png', 'xp', 'xp', 100),
  ('passport-1', 'Pasaporte Regional', 'Se suma a tu mochila.', 'https://i.ibb.co/R4HdLphw/eon-ticket.png', 'items', 'passport', 1),
  ('friendship-1', 'Pulsera Amistad', 'Se suma a tu mochila.', 'https://i.ibb.co/QF4xxhVY/Cascabel-alivio.png', 'items', 'friendship', 1),
  ('evostone-1', 'Piedra Evolución', 'Se suma a tu mochila.', 'https://i.ibb.co/Lyh4XR3/shiny-stone.png', 'items', 'evoStone', 1),
  ('star-1', 'Cristal Estelar', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/star-piece.png', 'items', 'starCrystal', 1),
  ('trade-1', 'Ticket de Intercambio', 'Se suma a tu mochila.', 'https://i.ibb.co/0yTnfxPN/Iris-ticket.png', 'items', 'tradeToken', 1),
  ('safaripass-1', 'Entrada Safari', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/tri-pass.png', 'items', 'safariPass', 1),
  ('safariball-1', 'Safari Ball extra', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/safari-ball.png', 'items', 'safariBall', 1),
  ('poketoy-1', 'Poké Juguete', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/poke-toy.png', 'items', 'pokeToy', 1),
  ('lure-1', 'Cebo', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/lure.png', 'items', 'lure', 1),
  ('repel-1', 'Repelente', 'Se suma a tu mochila.', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/repel.png', 'items', 'repel', 1)
on conflict (id) do update set name = excluded.name, description = excluded.description, image = excluded.image,
  section = excluded.section, inv_key = excluded.inv_key, qty = excluded.qty, active = true;
update public.advent_gift_pool set active = false
 where id not in ('poke-1', 'super-1', 'ultra-1', 'master-1', 'master-2', 'shiny-1', 'shiny-2', 'egg-1', 'refresco-1', 'refresco-2', 'fossil-1', 'typed-1', 'rainbow-1', 'rainbow-2', 'rainbow-3', 'ditto-1', 'ditto-2', 'ditto-3', 'ditto-4', 'ditto-5', 'coins-50', 'coins-100', 'coins-300', 'xp-50', 'xp-100', 'passport-1', 'friendship-1', 'evostone-1', 'star-1', 'trade-1', 'safaripass-1', 'safariball-1', 'poketoy-1', 'lure-1', 'repel-1');

-- ---------- Ayudantes internos ----------

create or replace function public.advent_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.advent_admins where user_id = auth.uid())
$$;

-- "Hoy" en la zona del evento. Los admins pueden simular otra fecha con 'fecha_prueba'.
create or replace function public.advent_today() returns date
language plpgsql stable security definer set search_path = public as $$
declare v_test text;
begin
  if public.advent_is_admin() then
    select value into v_test from public.advent_settings where key = 'fecha_prueba';
    if v_test ~ '^\d{4}-\d{2}-\d{2}$' then return v_test::date; end if;
  end if;
  return (now() at time zone public.advent_tz())::date;
end $$;

create or replace function public.advent_fail(p_message text) returns void
language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = p_message;
end $$;

-- Construye un Pokémon con la misma forma que usa la caja (ver guarderia.js).
create or replace function public.advent_make_pokemon(p_species int, p_shiny boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  s public.advent_species;
  natures text[] := array['Fuerte','Huraño','Valiente','Firme','Travieso','Osado','Dócil','Relajado','Agitado','Flojo',
    'Miedoso','Serio','Alegre','Ingenuo','Modesto','Afable','Manso','Alocado','Excéntrico','Sereno','Amable','Descarado',
    'Cauto','Tímido','Impaciente'];
  v_gender text;
begin
  select * into s from public.advent_species where id = p_species;
  if not found then perform public.advent_fail('Ese Pokémon no existe.'); end if;
  v_gender := case
    when s.gender_rate < 0 then 'Sin género'
    when random() < s.gender_rate / 8.0 then 'Hembra'
    else 'Macho' end;
  return jsonb_build_object(
    'id', s.id,
    'numero', '#' || lpad(s.id::text, 3, '0'),
    'nombre', s.name,
    'tipos', to_jsonb(s.types),
    'sprite', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/home/'
              || case when p_shiny then 'shiny/' else '' end || s.id || '.png',
    'apodo', '',
    'nivel', 1,
    'personalidad', natures[1 + floor(random() * array_length(natures, 1))::int],
    'clase', s.clase,
    'capturadoComo', s.name,
    'isShiny', p_shiny,
    'gender', v_gender,
    'storedXP', 0,
    'notes', '',
    'activity', 'adviento',
    'pokeball', null,
    'registrationDate', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end $$;

-- Mete el Pokémon en el primer hueco libre de la caja (o en una caja nueva de 32).
create or replace function public.advent_add_to_box(p_user uuid, p_poke jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_data jsonb; v_boxes jsonb; v_names jsonb; v_box jsonb;
  i int; j int; v_placed boolean := false;
begin
  select box_data into v_data from public.user_game_data where id = p_user for update;
  if not found then perform public.advent_fail('No encontramos tu caja Pokémon. Ábrela una vez y vuelve a intentarlo.'); end if;
  v_data  := coalesce(v_data, '{}'::jsonb);
  v_boxes := case when jsonb_typeof(v_data -> 'boxes') = 'array' then v_data -> 'boxes' else '[]'::jsonb end;
  v_names := case when jsonb_typeof(v_data -> 'boxNames') = 'array' then v_data -> 'boxNames' else '[]'::jsonb end;

  for i in 0 .. jsonb_array_length(v_boxes) - 1 loop
    v_box := v_boxes -> i;
    continue when jsonb_typeof(v_box) <> 'array';
    for j in 0 .. jsonb_array_length(v_box) - 1 loop
      if jsonb_typeof(v_box -> j) = 'null' then
        v_boxes := jsonb_set(v_boxes, array[i::text, j::text], p_poke);
        v_placed := true;
        exit;
      end if;
    end loop;
    exit when v_placed;
  end loop;

  if not v_placed then
    v_box := jsonb_build_array(p_poke) || (select jsonb_agg(null::jsonb) from generate_series(1, 31));
    v_boxes := v_boxes || jsonb_build_array(v_box);
  end if;
  while jsonb_array_length(v_names) < jsonb_array_length(v_boxes) loop
    v_names := v_names || 'null'::jsonb;
  end loop;

  update public.user_game_data
     set box_data = v_data || jsonb_build_object('boxes', v_boxes, 'boxNames', v_names)
   where id = p_user;
end $$;

-- Suma un objeto del inventario (trainer_inventory.inventory.<section>.<key>).
create or replace function public.advent_add_item(p_user uuid, p_section text, p_key text, p_qty int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_inv jsonb; v_sec jsonb;
begin
  select inventory into v_inv from public.trainer_inventory where user_id = p_user for update;
  if not found then perform public.advent_fail('No encontramos tu mochila. Ábrela una vez y vuelve a intentarlo.'); end if;
  v_inv := coalesce(v_inv, '{}'::jsonb);
  v_sec := case when jsonb_typeof(v_inv -> p_section) = 'object' then v_inv -> p_section else '{}'::jsonb end;
  v_sec := v_sec || jsonb_build_object(p_key, coalesce((v_sec ->> p_key)::numeric, 0) + p_qty);
  update public.trainer_inventory set inventory = v_inv || jsonb_build_object(p_section, v_sec) where user_id = p_user;
end $$;

-- Suma experiencia de entrenador (trainer_inventory.inventory.xp).
create or replace function public.advent_add_xp(p_user uuid, p_qty int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_inv jsonb;
begin
  select inventory into v_inv from public.trainer_inventory where user_id = p_user for update;
  if not found then perform public.advent_fail('No encontramos tu mochila. Ábrela una vez y vuelve a intentarlo.'); end if;
  v_inv := coalesce(v_inv, '{}'::jsonb);
  update public.trainer_inventory
     set inventory = v_inv || jsonb_build_object('xp', coalesce(case when jsonb_typeof(v_inv -> 'xp') = 'number' then (v_inv ->> 'xp')::numeric end, 0) + p_qty)
   where user_id = p_user;
end $$;

-- Registro de un regalo abierto (tipo 'adviento_regalo'): se ve en la bitácora, el perfil y el admin,
-- pero no en Actividades. Ahí solo aparece "Prompt (#)" (tipo 'adviento'), que se registra cuando un admin
-- aprueba el prompt. Si falla, no bloquea la entrega del regalo.
create or replace function public.advent_log(p_user uuid, p_text text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  insert into public.trainer_log (user_id, activity_type, activity_name, money_reward, xp_reward)
  values (p_user, 'adviento_regalo', p_text, 0, 0);
exception when others then
  null;
end $$;

-- Recompensa de un prompt aprobado, igual que Promptober: ₽120 a los ingresos del bimestre,
-- 60 XP y el registro "Prompt (#)" en el Diario de Actividades. Paga una sola vez por prompt.
-- Si el jugador todavía no tiene mochila, no paga y queda pendiente para la próxima vez que se corra este archivo.
create or replace function public.advent_reward_prompt(p_sub uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare v_sub public.advent_submissions; v_inv jsonb; v_eco jsonb;
begin
  select * into v_sub from public.advent_submissions where id = p_sub and status = 'approved' and rewarded_at is null for update;
  if not found then return false; end if;
  select inventory into v_inv from public.trainer_inventory where user_id = v_sub.user_id for update;
  if not found then return false; end if;
  v_inv := coalesce(v_inv, '{}'::jsonb);
  v_eco := case when jsonb_typeof(v_inv -> 'economy') = 'object' then v_inv -> 'economy' else '{"biIncome":0,"savings":0,"spent":0}'::jsonb end;
  v_eco := v_eco || jsonb_build_object('biIncome', coalesce(case when jsonb_typeof(v_eco -> 'biIncome') = 'number' then (v_eco ->> 'biIncome')::numeric end, 0) + 120);
  update public.trainer_inventory
     set inventory = v_inv || jsonb_build_object('economy', v_eco,
           'xp', coalesce(case when jsonb_typeof(v_inv -> 'xp') = 'number' then (v_inv ->> 'xp')::numeric end, 0) + 60)
   where user_id = v_sub.user_id;
  insert into public.trainer_log (user_id, activity_type, activity_name, money_reward, xp_reward)
  values (v_sub.user_id, 'adviento', 'Prompt (' || v_sub.prompt || ')', 120, 60);
  update public.advent_submissions set rewarded_at = now() where id = v_sub.id;
  return true;
end $$;

-- Prompts aprobados: los únicos que cuentan para el legendario del 25.
create or replace function public.advent_approved(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.advent_submissions where user_id = p_user and status = 'approved'
$$;

-- Prompts registrados (pendientes o aprobados): solo para mostrar el avance.
create or replace function public.advent_registered(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.advent_submissions where user_id = p_user and status <> 'rejected'
$$;

-- ---------- API pública ----------

create or replace function public.advent_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_admin boolean := public.advent_is_admin();
begin
  if uid is null then perform public.advent_fail('Inicia sesión para participar.'); end if;
  return jsonb_build_object(
    'today', public.advent_today(),
    'year', public.advent_year(),
    'prompt_days', to_jsonb(public.advent_prompt_days()),
    'max_drawings', public.advent_max_drawings(),
    'pool_days', to_jsonb(public.advent_pool_days()),
    'admin', v_admin,
    'registered', public.advent_registered(uid),
    'approved', public.advent_approved(uid),
    'pool_size', (select count(*) from public.advent_gift_pool where active),
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'prompt', prompt, 'format', format, 'url', url,
               'status', status, 'note', note, 'updated_at', updated_at) order by prompt)
        from public.advent_submissions where user_id = uid), '[]'::jsonb),
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object('day', g.day, 'kind', g.kind, 'opened_at', g.opened_at, 'pokemon', g.pokemon,
               'gift', case when p.id is null then null else jsonb_build_object(
                 'name', coalesce(g.detail ->> 'name', p.name), 'image', coalesce(g.detail ->> 'image', p.image),
                 'description', coalesce(g.detail ->> 'description', p.description)) end)
               order by g.day)
        from public.advent_gifts g left join public.advent_gift_pool p on p.id = g.gift_id
       where g.user_id = uid), '[]'::jsonb),
    'choices', jsonb_build_object(
      'baby', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'types', types) order by id)
                          from public.advent_species where baby), '[]'::jsonb),
      'legendary', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'types', types) order by id)
                          from public.advent_species where legendary or mythical), '[]'::jsonb)),
    'feed', coalesce((
      select jsonb_agg(f) from (
        select s.prompt, s.format, s.url, s.reviewed_at, s.user_id, coalesce(u.trainer_name, 'Entrenador') as trainer_name
          from public.advent_submissions s left join public.user_game_data u on u.id = s.user_id
         where s.status = 'approved' order by s.reviewed_at desc nulls last limit 20) f), '[]'::jsonb),
    'pending', case when v_admin then coalesce((
      select jsonb_agg(p order by p.updated_at) from (
        select s.id, s.prompt, s.format, s.url, s.updated_at, coalesce(u.trainer_name, 'Entrenador') as trainer_name
          from public.advent_submissions s left join public.user_game_data u on u.id = s.user_id
         where s.status = 'pending') p), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

-- Lista completa de especies elegibles para el shiny del 31 (se pide aparte porque es larga).
create or replace function public.advent_shiny_choices() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'types', types) order by id), '[]'::jsonb)
    from public.advent_species where base_shiny
$$;

create or replace function public.advent_action(p_action text, p_payload jsonb, p_request_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_today date;
  v_year int := public.advent_year();
  v_result jsonb;
  v_prompt int; v_day int; v_format text; v_url text; v_note text; v_decision text; v_kind text; v_species int;
  v_sub public.advent_submissions;
  v_gift public.advent_gift_pool;
  v_sp public.advent_species;
  v_poke jsonb;
  v_detail jsonb; v_type text; v_count int;
begin
  if uid is null then perform public.advent_fail('Inicia sesión para participar.'); end if;
  if p_request_id is null then perform public.advent_fail('Falta el identificador de la operación.'); end if;

  -- Una operación a la vez por participante; después, comprobar si ya se resolvió.
  perform pg_advisory_xact_lock(hashtextextended('advent:' || uid::text, 0));
  select result into v_result from public.advent_requests where request_id = p_request_id and user_id = uid;
  if found then return v_result; end if;

  v_today := public.advent_today();
  p_payload := coalesce(p_payload, '{}'::jsonb);

  if p_action = 'submit' then
    v_prompt := (p_payload ->> 'prompt')::int;
    v_format := p_payload ->> 'format';
    v_url    := btrim(coalesce(p_payload ->> 'url', ''));
    if v_today < make_date(v_year, 12, 1) or v_today > make_date(v_year, 12, 31) then
      perform public.advent_fail('Los prompts se registran del 1 al 31 de diciembre.');
    end if;
    if v_prompt is null or not (v_prompt = any (public.advent_prompt_days())) then
      perform public.advent_fail('Ese número no tiene prompt.');
    end if;
    if v_format is null or v_format not in ('narrativa', 'dibujo') then perform public.advent_fail('Elige narrativa o dibujo.'); end if;
    if v_format = 'dibujo' and (select count(*) from public.advent_submissions
         where user_id = uid and format = 'dibujo' and status <> 'rejected') >= public.advent_max_drawings() then
      perform public.advent_fail('Ya registraste ' || public.advent_max_drawings() || ' dibujos, que es el máximo. Este prompt debe ser narrativa.');
    end if;
    if v_url !~* '^https?://[^\s]+$' or length(v_url) > 2000 then perform public.advent_fail('El enlace no es válido.'); end if;

    select * into v_sub from public.advent_submissions where user_id = uid and prompt = v_prompt;
    if found and v_sub.status <> 'rejected' then
      perform public.advent_fail('Ya registraste el prompt ' || v_prompt || '.');
    elsif found then
      update public.advent_submissions
         set format = v_format, url = v_url, status = 'pending', note = null, updated_at = now(), reviewed_at = null, reviewed_by = null
       where id = v_sub.id;
    else
      insert into public.advent_submissions (user_id, prompt, format, url) values (uid, v_prompt, v_format, v_url);
    end if;
    v_result := jsonb_build_object('message', 'Prompt ' || v_prompt || ' enviado a revisión.' ||
      case when v_prompt = any (public.advent_pool_days()) then ' Cuando se apruebe podrás abrir su regalo.' else '' end);

  elsif p_action = 'open' then
    v_day := (p_payload ->> 'day')::int;
    if v_day is null or not (v_day = any (public.advent_pool_days())) then perform public.advent_fail('Ese regalo no existe.'); end if;
    if not exists (select 1 from public.advent_submissions where user_id = uid and prompt = v_day and status = 'approved') then
      perform public.advent_fail('El regalo ' || v_day || ' se abre cuando se aprueba su prompt.');
    end if;
    if exists (select 1 from public.advent_gifts where user_id = uid and day = v_day and kind = 'pool') then
      perform public.advent_fail('Ya abriste el regalo ' || v_day || '.');
    end if;
    -- Sorteo sin repetir objeto mientras queden distintos en la bolsa.
    select * into v_gift from public.advent_gift_pool p
     where p.active and not exists (select 1 from public.advent_gifts g where g.user_id = uid and g.kind = 'pool' and g.gift_id = p.id)
     order by random() limit 1;
    if not found then
      select * into v_gift from public.advent_gift_pool where active order by random() limit 1;
    end if;
    if not found then perform public.advent_fail('La bolsa de regalos aún no está lista. Avisa a un poke-guía.'); end if;

    v_detail := null; v_poke := null;
    if v_gift.section in ('items', 'balls', 'economy') then
      perform public.advent_add_item(uid, v_gift.section, v_gift.inv_key, v_gift.qty);
    elsif v_gift.section = 'xp' then
      perform public.advent_add_xp(uid, v_gift.qty);
    elsif v_gift.section = 'fossil' then
      -- Uno de los fósiles clásicos al azar (mismas claves que la mochila y Promptober).
      select jsonb_build_object('key', f.k, 'name', f.n,
               'image', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items/' || f.img || '.png',
               'description', '¡Era un ' || f.n || '! Llévalo con un poke-guía para revivir al Pokémon que guarda.')
        into v_detail
        from (values ('fossilHelix','Fósil Hélix','helix-fossil'), ('fossilDome','Fósil Domo','dome-fossil'), ('oldAmber','Ámbar Viejo','old-amber'),
                     ('fossilRoot','Fósil Raíz','root-fossil'), ('fossilClaw','Fósil Garra','claw-fossil'), ('fossilSkull','Fósil Cráneo','skull-fossil'),
                     ('fossilArmor','Fósil Coraza','armor-fossil'), ('fossilCover','Fósil Tapa','cover-fossil'), ('fossilPlume','Fósil Pluma','plume-fossil'),
                     ('fossilJaw','Fósil Mandíbula','jaw-fossil'), ('fossilSail','Fósil Aleta','sail-fossil')) as f(k, n, img)
       order by random() limit 1;
      perform public.advent_add_item(uid, 'items', v_detail ->> 'key', v_gift.qty);
      v_detail := v_detail - 'key';
    elsif v_gift.section = 'typed' then
      -- Primero el tipo al azar (todos con la misma probabilidad) y luego un Pokémon común de ese tipo: solo base, sin evolución ni baby (nunca shiny).
      -- Si el tipo no tiene comunes así (dragón), sale cualquier otro Pokémon base de ese tipo.
      select t into v_type from (select distinct unnest(types) t from public.advent_species
        where base_shiny and not (legendary or mythical or baby or hisui)) x order by random() limit 1;
      select * into v_sp from public.advent_species
       where base_shiny and not (legendary or mythical or baby or hisui) and v_type = any (types)
       order by (clase = 'Común') desc, random() limit 1;
      v_poke := public.advent_make_pokemon(v_sp.id, false);
      perform public.advent_add_to_box(uid, v_poke);
      v_detail := jsonb_build_object('name', 'Pokémon de tipo ' || initcap(v_type) || ': ' || v_sp.name,
        'image', v_poke ->> 'sprite', 'description', '¡' || v_sp.name || ' llegó a tu caja Pokémon!');
    elsif v_gift.section = 'ditto' then
      v_count := 1 + (select count(*) from public.advent_gifts g join public.advent_gift_pool p on p.id = g.gift_id
                       where g.user_id = uid and g.kind = 'pool' and p.section = 'ditto');
      if v_count % 3 = 0 then
        v_poke := public.advent_make_pokemon(132, false);
        perform public.advent_add_to_box(uid, v_poke);
        v_detail := jsonb_build_object('name', 'Fragmento de Ditto (3/3)',
          'description', '¡Juntaste 3 fragmentos! Ditto llegó a tu caja Pokémon.');
      else
        v_detail := jsonb_build_object('name', 'Fragmento de Ditto (' || v_count % 3 || '/3)',
          'description', 'Llevas ' || v_count % 3 || ' de 3. Con 3 fragmentos obtienes un Ditto.');
      end if;
    end if;

    insert into public.advent_gifts (user_id, day, kind, gift_id, pokemon, detail) values (uid, v_day, 'pool', v_gift.id, v_poke, v_detail);
    perform public.advent_log(uid, 'Calendario de Adviento · Regalo ' || v_day || ': ' || coalesce(v_detail ->> 'name', v_gift.name));
    v_result := jsonb_build_object('message', '¡Abriste el regalo ' || v_day || '!', 'day', v_day,
      'gift', jsonb_build_object('name', coalesce(v_detail ->> 'name', v_gift.name), 'image', coalesce(v_detail ->> 'image', v_gift.image),
                                 'description', coalesce(v_detail ->> 'description', v_gift.description)));

  elsif p_action = 'claim' then
    v_kind := p_payload ->> 'kind';
    v_species := (p_payload ->> 'species')::int;
    select * into v_sp from public.advent_species where id = v_species;
    if not found then perform public.advent_fail('Elige un Pokémon de la lista.'); end if;

    if v_kind = 'baby' then
      v_day := 25;
      if v_today <> make_date(v_year, 12, 25) then perform public.advent_fail('El regalo del 25 solo se abre el 25 de diciembre.'); end if;
      if not v_sp.baby then perform public.advent_fail('Ese Pokémon no es un baby de la lista.'); end if;
    elsif v_kind = 'legendary' then
      v_day := 25;
      if v_today <> make_date(v_year, 12, 25) then perform public.advent_fail('El regalo del 25 solo se abre el 25 de diciembre.'); end if;
      if public.advent_approved(uid) < 15 then
        perform public.advent_fail('El legendario es para quien tiene 15 prompts aprobados. Llevas ' || public.advent_approved(uid) || '.');
      end if;
      if not (v_sp.legendary or v_sp.mythical) then perform public.advent_fail('Ese Pokémon no es legendario ni mítico.'); end if;
    elsif v_kind = 'shiny' then
      v_day := 31;
      if v_today <> make_date(v_year, 12, 31) then perform public.advent_fail('El regalo del 31 solo se abre el 31 de diciembre.'); end if;
      if not v_sp.base_shiny then perform public.advent_fail('Elige un Pokémon base: sin evoluciones, legendarios, míticos ni Pokémon de Hisui.'); end if;
    else
      perform public.advent_fail('Regalo desconocido.');
    end if;
    if exists (select 1 from public.advent_gifts where user_id = uid and day = v_day and kind = v_kind) then
      perform public.advent_fail('Ya reclamaste este regalo.');
    end if;

    v_poke := public.advent_make_pokemon(v_sp.id, v_kind = 'shiny');
    perform public.advent_add_to_box(uid, v_poke);
    insert into public.advent_gifts (user_id, day, kind, pokemon) values (uid, v_day, v_kind, v_poke);
    perform public.advent_log(uid, 'Calendario de Adviento · ' || v_sp.name || case when v_kind = 'shiny' then ' ✨' else '' end || ' (regalo del ' || v_day || ')');
    v_result := jsonb_build_object('message', '¡' || v_sp.name || case when v_kind = 'shiny' then ' shiny' else '' end || ' llegó a tu caja Pokémon!',
      'day', v_day, 'pokemon', v_poke);

  elsif p_action = 'review' then
    if not public.advent_is_admin() then perform public.advent_fail('Solo los admins pueden revisar.'); end if;
    v_decision := p_payload ->> 'decision';
    v_note := nullif(left(btrim(coalesce(p_payload ->> 'note', '')), 500), '');
    if v_decision not in ('approved', 'rejected') then perform public.advent_fail('Decisión no válida.'); end if;
    if v_decision = 'rejected' and v_note is null then perform public.advent_fail('Escribe el motivo del rechazo.'); end if;
    update public.advent_submissions
       set status = v_decision, note = v_note, reviewed_at = now(), reviewed_by = uid, updated_at = now()
     where id = (p_payload ->> 'id')::uuid and status = 'pending'
     returning * into v_sub;
    if not found then perform public.advent_fail('Esa participación ya fue revisada.'); end if;
    if v_decision = 'approved' then
      v_result := jsonb_build_object('message', 'Prompt ' || v_sub.prompt || case when public.advent_reward_prompt(v_sub.id)
        then ' aprobado: ₽120 y 60 XP para ' else ' aprobado. No se pudo pagar la recompensa porque no encontramos la mochila de ' end
        || coalesce((select trainer_name from public.user_game_data where id = v_sub.user_id), 'el jugador') || '.');
    else
      v_result := jsonb_build_object('message', 'Prompt ' || v_sub.prompt || ' devuelto para corregir.');
    end if;

  else
    perform public.advent_fail('Acción desconocida.');
  end if;

  insert into public.advent_requests (request_id, user_id, action, result) values (p_request_id, uid, p_action, v_result);
  return v_result;
end $$;

-- Solo las dos funciones públicas son invocables desde la web.
revoke all on function public.advent_make_pokemon(int, boolean), public.advent_add_to_box(uuid, jsonb),
  public.advent_add_item(uuid, text, text, int), public.advent_add_xp(uuid, int), public.advent_log(uuid, text), public.advent_registered(uuid), public.advent_approved(uuid), public.advent_reward_prompt(uuid),
  public.advent_today(), public.advent_is_admin(), public.advent_fail(text) from public, anon, authenticated;
revoke all on function public.advent_state(), public.advent_shiny_choices(), public.advent_action(text, jsonb, uuid) from public, anon;
grant execute on function public.advent_state(), public.advent_shiny_choices(), public.advent_action(text, jsonb, uuid) to authenticated;

-- Paga la recompensa de los prompts que se aprobaron antes de que existiera (o que quedaron pendientes
-- por no tener mochila). Es seguro volver a correrlo: cada prompt se paga una sola vez.
select public.advent_reward_prompt(id) from public.advent_submissions where status = 'approved' and rewarded_at is null;

-- Los regalos abiertos antes de separar los tipos quedaron como 'adviento': se pasan a 'adviento_regalo'.
update public.trainer_log set activity_type = 'adviento_regalo'
 where activity_type = 'adviento' and activity_name like 'Calendario de Adviento · %';
