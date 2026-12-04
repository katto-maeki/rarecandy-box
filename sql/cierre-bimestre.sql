-- =====================================================================
-- Cierre de bimestre desde el panel admin
-- ---------------------------------------------------------------------
-- Cómo instalarlo: pega este archivo completo en el SQL Editor de Supabase
-- y ejecútalo. Solo crea una función; no toca datos.
--
-- Por qué hace falta: las reglas de seguridad no dejan que una cuenta
-- escriba en el historial (trainer_log) de otra. Esta función revisa que
-- quien la llama sea admin (la misma lista de Promptober) y entonces:
--   · pasa el saldo a ahorros y deja ingreso y gastado en 0,
--   · guarda el resumen del cierre en el historial del usuario.
-- Las dos cosas se guardan juntas: si una falla, no se guarda ninguna.
-- =====================================================================

create or replace function public.admin_close_period(p_user_id uuid, p_summary jsonb, p_expected_last_closed text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_inventory jsonb;
  v_economy jsonb;
  v_income numeric;
  v_savings numeric;
  v_closed_at text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if not coalesce(public.promptober_is_admin(), false) then
    raise exception 'Solo administración puede cerrar el bimestre de otros usuarios.';
  end if;
  if p_user_id is null or p_summary is null or jsonb_typeof(p_summary) <> 'object' then
    raise exception 'Solicitud inválida.';
  end if;

  -- "for update" bloquea la fila: nadie más puede cambiarla hasta terminar.
  select inventory into v_inventory from public.trainer_inventory where user_id = p_user_id for update;
  if v_inventory is null then raise exception 'El usuario no tiene inventario.'; end if;

  v_economy := coalesce(v_inventory->'economy', '{}'::jsonb);
  if (v_economy->>'lastClosedAt') is distinct from p_expected_last_closed then
    raise exception 'Ya se cerró mientras tenías esta ventana abierta.';
  end if;

  v_income := coalesce((v_economy->>'biIncome')::numeric, 0);
  v_savings := coalesce((v_economy->>'savings')::numeric, 0) + v_income - coalesce((v_economy->>'spent')::numeric, 0);
  -- El resumen se armó con el saldo que vio el admin: si cambió, no se cierra.
  if (p_summary->>'savings')::numeric is distinct from v_savings
     or (p_summary->>'income')::numeric is distinct from v_income then
    raise exception 'Su saldo cambió durante el cierre; inténtalo de nuevo.';
  end if;

  update public.trainer_inventory
     set inventory = jsonb_set(v_inventory, '{economy}', v_economy || jsonb_build_object(
           'savings', v_savings, 'biIncome', 0, 'spent', 0, 'lastClosedAt', v_closed_at)),
         updated_at = now()
   where user_id = p_user_id;

  insert into public.trainer_log (user_id, activity_type, activity_name, money_reward, xp_reward)
  values (p_user_id, 'bimonthly_close',
          (p_summary || jsonb_build_object('closedAt', v_closed_at, 'closedByAdmin', true))::text, 0, 0);

  return jsonb_build_object('closedAt', v_closed_at);
end $$;

revoke all on function public.admin_close_period(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_close_period(uuid, jsonb, text) to authenticated;
