-- =====================================================================
-- Promptober 2026 · Cambio de dulces por tickets (2 dulces = 1 ticket)
-- ---------------------------------------------------------------------
-- Cómo instalarlo: pega este archivo completo en el SQL Editor de Supabase
-- y ejecútalo. Reemplaza promptober_action con la misma función de antes
-- más la acción nueva 'convert' (busca "CAMBIO DE DULCES"). No toca datos.
--
-- Reglas de 'convert' (payload: { "tickets": n }):
--   · n entero entre 1 y 100000.
--   · Cuesta 2·n dulces; no hay reserva para el Pokémon Fantasma.
--   · Igual que las demás acciones: queda en el historial y un reintento
--     con el mismo request_id no cobra dos veces.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.promptober_action(p_action text, p_payload jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 uid uuid:=auth.uid(); target uuid; player public.promptober_players;
 submission public.promptober_submissions; product public.promptober_catalog; ghost public.promptober_ghosts;
 old_request public.promptober_requests; gift public.promptober_codes;
 result jsonb; reward jsonb:='{}'; description text; amount integer; roll integer; house integer;
 code_value text; decision text; url_value text; count_bought integer; milestone text; pokemon jsonb; gender text;
 fossil_key text; fossil_name text;
begin
 if uid is null then raise exception 'Inicia sesión para participar.'; end if;
 if p_request_id is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Solicitud inválida.'; end if;
 -- Retries of the same request return the persisted result, even after closure.
 perform pg_advisory_xact_lock(hashtextextended(uid::text||p_request_id::text,0));
 select * into old_request from public.promptober_requests where user_id=uid and request_id=p_request_id;
 if found then
   if old_request.action<>p_action or old_request.payload<>p_payload then raise exception 'La solicitud ya se utilizó para otra operación.'; end if;
   return old_request.result;
 end if;
 target:=uid;
 if p_action in ('review','create_code','toggle_code') and not public.promptober_is_admin() then raise exception 'Solo administración puede realizar esta operación.'; end if;
 if p_action='review' then
   select user_id into target from public.promptober_submissions where id=(p_payload->>'id')::uuid;
   if target is null then raise exception 'Participación no encontrada.'; end if;
 end if;
 -- All mutations for a participant, including admin approvals, share this lock.
 insert into public.promptober_players(user_id) values(target) on conflict do nothing;
 select * into player from public.promptober_players where user_id=target for update;

 if p_action='submit' then
   if coalesce((p_payload->>'prompt')::integer,0) not between 1 and 31
      or coalesce(p_payload->>'format','') not in ('narrativa','edit','dibujo') then raise exception 'Número o modalidad inválidos.'; end if;
   url_value:=trim(coalesce(p_payload->>'url',''));
   if length(url_value)>2000 or url_value !~* '^https?://[^[:space:]]+$' then raise exception 'Escribe un enlace http o https válido.'; end if;
   select * into submission from public.promptober_submissions where user_id=uid and prompt=(p_payload->>'prompt')::integer for update;
   if found and submission.status<>'rejected' then raise exception 'Este prompt ya está pendiente o aprobado.'; end if;
   if exists(select 1 from public.promptober_submissions where user_id=uid and url=url_value and prompt<>(p_payload->>'prompt')::integer) then raise exception 'Ya registraste ese enlace en otro prompt.'; end if;
   insert into public.promptober_submissions(user_id,prompt,format,url)
   values(uid,(p_payload->>'prompt')::integer,p_payload->>'format',url_value)
   on conflict(user_id,prompt) do update set format=excluded.format,url=excluded.url,status='pending',note='',
     submitted_at=now(),reviewed_at=null,reviewed_by=null,revision=public.promptober_submissions.revision+1;
   description:='Prompt '||(p_payload->>'prompt')||' enviado a revisión.';
 elsif p_action='review' then
   select * into submission from public.promptober_submissions where id=(p_payload->>'id')::uuid for update;
   if submission.status<>'pending' or submission.revision<>coalesce((p_payload->>'revision')::integer,0) then raise exception 'La participación cambió. Actualiza la lista.'; end if;
   decision:=p_payload->>'decision';
   if coalesce(decision,'') not in ('approved','rejected') then raise exception 'Decisión inválida.'; end if;
   if decision='rejected' and length(trim(coalesce(p_payload->>'note','')))=0 then raise exception 'Indica qué debe corregirse.'; end if;
   update public.promptober_submissions set status=decision,note=left(coalesce(p_payload->>'note',''),500),reviewed_by=uid,reviewed_at=now() where id=submission.id;
   if decision='approved' then
     update public.promptober_players set approved=approved+1,tokens=tokens+3,tickets=tickets+10 where user_id=target;
     reward:=jsonb_build_object('tokens',3,'tickets',10);
   end if;
   description:='Prompt '||submission.prompt||case when decision='approved' then ' aprobado: +3 fichas y +10 tickets.' else ' rechazado; puedes corregirlo.' end;
 elsif p_action='visit' then
   house:=coalesce((p_payload->>'house')::integer,0);
   if house not between 1 and 6 then raise exception 'Elige una de las seis casas.'; end if;
   if player.tokens<1 then raise exception 'No tienes fichas. Registra un prompt y espera su aprobación.'; end if;
   roll:=floor(random()*100)::integer;
   amount:=case when roll<20 then 0 when roll<35 then 1 when roll<50 then 2 when roll<65 then 3
     when roll<75 then 4 when roll<85 then 5 when roll<90 then 6 when roll<94 then 7 when roll<97 then 8 when roll<99 then 9 else 10 end;
   update public.promptober_players set tokens=tokens-1,visits=visits+1,candies=candies+amount,
     houses=case when house=any(houses) then houses else array_append(houses,house) end where user_id=uid;
   milestone:=case player.visits+1 when 9 then 'poke' when 21 then 'super' when 36 then 'ultra' else null end;
   if milestone is not null then perform public.promptober_add_item(uid,'balls',milestone,2); end if;
   reward:=jsonb_build_object('candies',amount,'house',house,'milestone',milestone);
   description:='Casa '||house||case when amount=0 then ': ¡Truco! No pierdes dulces.' else ': +'||amount||' dulces.' end;
   if milestone is not null then description:=description||' Hito alcanzado: 2 Balls añadidas a tu inventario.'; end if;
 elsif p_action='gift' then
   code_value:=upper(trim(coalesce(p_payload->>'code','')));
   -- Row lock: two people redeeming a unique code at the same moment cannot both win it.
   select * into gift from public.promptober_codes where code=code_value for update;
   if not found or not gift.enabled or now()>=gift.expires_at then raise exception 'El código no existe, venció o está desactivado.'; end if;
   if exists(select 1 from public.promptober_redemptions where user_id=uid and code=code_value) then raise exception 'Ya abriste esta canasta. Su resultado quedó guardado.'; end if;
   if gift.single_use and exists(select 1 from public.promptober_redemptions where code=code_value) then
     raise exception 'Alguien más ya canjeó este código único.'; end if;
   roll:=floor(random()*100)::integer;
   amount:=case when roll<10 then 0 else 1+(roll-10)/18 end;
   insert into public.promptober_redemptions(user_id,code,candies) values(uid,code_value,amount);
   update public.promptober_players set candies=candies+amount where user_id=uid;
   reward:=jsonb_build_object('candies',amount);
   description:='Canasta '||code_value||case when amount=0 then ': ¡Truco! 0 dulces.' else ': +'||amount||' dulces.' end;
 elsif p_action='buy' then
   if player.approved<15 then raise exception 'La tienda se abre con 15 prompts aprobados.'; end if;
   select * into product from public.promptober_catalog where id=p_payload->>'id' and enabled for share;
   if not found then raise exception 'Ese objeto no está disponible.'; end if;
   count_bought:=coalesce((player.purchases->>product.id)::integer,0);
   if product.max_per_user is not null and count_bought>=product.max_per_user then raise exception 'Ya alcanzaste el límite de este objeto.'; end if;
   if player.tickets<product.price then raise exception 'No tienes suficientes tickets.'; end if;
   update public.promptober_players set tickets=tickets-product.price,
     purchases=jsonb_set(purchases,array[product.id],to_jsonb(count_bought+1),true) where user_id=uid;
   if product.category='fossil' then
     -- Fósil Extraño: uno de los fósiles clásicos al azar, guardado como objeto propio.
     select f.k,f.n into fossil_key,fossil_name from (values ('fossilHelix','Fósil Hélix'),('fossilDome','Fósil Domo'),('oldAmber','Ámbar Viejo'),
       ('fossilRoot','Fósil Raíz'),('fossilClaw','Fósil Garra'),('fossilSkull','Fósil Cráneo'),('fossilArmor','Fósil Coraza'),
       ('fossilCover','Fósil Tapa'),('fossilPlume','Fósil Pluma'),('fossilJaw','Fósil Mandíbula'),('fossilSail','Fósil Aleta')) as f(k,n)
       order by random() limit 1;
     perform public.promptober_add_item(uid,'items',fossil_key,product.quantity);
     reward:=jsonb_build_object('item',product.id,'fossil',fossil_key,'quantity',product.quantity,'tickets',-product.price);
     description:=product.name||': ¡era un '||fossil_name||'! Ya está en tu inventario (−'||product.price||' tickets).';
   elsif product.category='notes' then
     perform public.promptober_add_note(uid,case when product.quantity>1 then product.quantity||' × ' else '' end||product.item_key||' (Promptober)');
     reward:=jsonb_build_object('item',product.id,'quantity',product.quantity,'tickets',-product.price);
     description:=product.quantity||' × '||product.name||' anotado en las notas de tu inventario (−'||product.price||' tickets).';
   else
     perform public.promptober_add_item(uid,product.category,product.item_key,product.quantity);
     reward:=jsonb_build_object('item',product.id,'quantity',product.quantity,'tickets',-product.price);
     description:=product.quantity||' × '||product.name||' en tu inventario (−'||product.price||' tickets).';
   end if;
 elsif p_action='ghost' then
   if player.ghost_id is not null then raise exception 'Ya canjeaste tu Pokémon Fantasma.'; end if;
   if player.candies<200 then raise exception 'Necesitas 200 dulces para este canje.'; end if;
   select * into ghost from public.promptober_ghosts where id=p_payload->>'id' and enabled for share;
   if not found then raise exception 'Elige un Pokémon del catálogo.'; end if;
   -- Same rules as eggs from the incubator: random gender (unless genderless) and nature.
   gender:=case when coalesce((ghost.pokemon->>'genderless')::boolean,false) then 'Sin género'
     when random()<0.5 then 'Macho' else 'Hembra' end;
   pokemon:=(ghost.pokemon-'genderless')||jsonb_build_object('apodo','','nivel',1,
      'personalidad',(array['Fuerte','Huraño','Valiente','Firme','Travieso','Osado','Dócil','Relajado','Agitado',
        'Flojo','Miedoso','Serio','Alegre','Ingenuo','Modesto','Afable','Manso','Alocado','Excéntrico','Sereno',
        'Amable','Descarado','Cauto','Tímido','Impaciente'])[1+floor(random()*25)::integer],
      'capturadoComo',ghost.name,'isShiny',false,'gender',gender,'storedXP',0,'notes','Premio de Promptober 2026',
      'activity','Promptober 2026','pokeball',null,'registrationDate',now());
   perform public.promptober_add_pokemon(uid,pokemon);
   update public.promptober_players set candies=candies-200,ghost_id=ghost.id where user_id=uid;
   -- Shows up in Perfil and Plaza Sorelle like any other box arrival.
   insert into public.trainer_log(user_id,activity_type,activity_name,money_reward,xp_reward)
   values(uid,'box_add',ghost.name||' (Promptober)',0,0);
   reward:=jsonb_build_object('pokemon',ghost.id,'candies',-200,'gender',gender,'nature',pokemon->>'personalidad');
   description:='¡'||ghost.name||case gender when 'Macho' then ' ♂' when 'Hembra' then ' ♀' else '' end||
     ' llegó a tu caja Pokémon! −200 dulces.';
 -- ---------- CAMBIO DE DULCES (nuevo): 2 dulces = 1 ticket ----------
 elsif p_action='convert' then
   -- Solo enteros positivos de hasta 6 cifras: evita decimales, textos y desbordes al multiplicar.
   if jsonb_typeof(p_payload->'tickets') is distinct from 'number' or (p_payload->>'tickets') !~ '^[0-9]{1,6}$' then
     raise exception 'Indica cuántos tickets quieres (número entero).'; end if;
   amount:=(p_payload->>'tickets')::integer;
   if amount<1 or amount>100000 then raise exception 'Indica cuántos tickets quieres (número entero).'; end if;
   if player.candies<amount*2 then raise exception 'No tienes suficientes dulces: necesitas % y tienes %.',amount*2,player.candies; end if;
   update public.promptober_players set candies=candies-amount*2,tickets=tickets+amount where user_id=uid;
   reward:=jsonb_build_object('candies',-amount*2,'tickets',amount);
   description:='Cambiaste '||amount*2||' dulces por '||amount||case when amount=1 then ' ticket.' else ' tickets.' end;
 elsif p_action='create_code' then
   code_value:=upper(trim(coalesce(p_payload->>'code','')));
   if code_value !~ '^[A-Z0-9-]{4,40}$' then raise exception 'Usa de 4 a 40 letras, números o guiones.'; end if;
   if (p_payload->>'expires_at') is null or (p_payload->>'expires_at')::timestamptz<=now()
     then raise exception 'El vencimiento debe ser una fecha futura.'; end if;
   if exists(select 1 from public.promptober_codes where code=code_value) then raise exception 'Ese código ya existe.'; end if;
   if jsonb_typeof(p_payload->'single_use') is distinct from 'boolean' then raise exception 'Elige si el código es público o único.'; end if;
   insert into public.promptober_codes(code,expires_at,single_use,created_by)
   values(code_value,(p_payload->>'expires_at')::timestamptz,(p_payload->>'single_use')::boolean,uid);
   description:='Código '||case when (p_payload->>'single_use')::boolean then 'único ' else 'público ' end||code_value||' creado.';
 elsif p_action='toggle_code' then
   if jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then raise exception 'Estado inválido.'; end if;
   update public.promptober_codes set enabled=(p_payload->>'enabled')::boolean where code=p_payload->>'code';
   if not found then raise exception 'Código no encontrado.'; end if;
   description:='Estado del código actualizado.';
 else raise exception 'Operación desconocida.';
 end if;
 result:=jsonb_build_object('message',description,'reward',reward);
 insert into public.promptober_history(user_id,actor,action,description,reward) values(target,uid,p_action,description,reward);
 insert into public.promptober_requests(user_id,request_id,action,payload,result) values(uid,p_request_id,p_action,p_payload,result);
 return result;
end; $function$;
