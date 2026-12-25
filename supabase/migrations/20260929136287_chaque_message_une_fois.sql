-- =====================================================================
-- Chaque message part une fois, à chacun, et aucun ne se perd en route.
--
-- 1. Une seconde demande arrive pendant que l'e-mail de la première part
--    (le client écrit au suivi, puis depuis son compte ; la boutique change
--    deux fois la commande) : elle s'ajoute à la ligne, l'envoyeur d'à côté
--    renvoyait la première avec, ou le premier envoyeur, revenu, rayait la
--    ligne : la seconde n'était jamais dite. La file garde ce qu'elle a
--    donné (pris, pris_le) ; une ligne remplie pendant l'envoi attend qu'il
--    finisse, et ne garde alors que ce qui n'est pas parti.
-- 2. Un e-mail de l'équipe va à chaque propriétaire et administrateur. Une
--    adresse refusée, et il repartait à tous, jusqu'à cinq fois : la file
--    garde qui l'a reçu (deja_recu_par).
--
-- Une ligne remplie pendant l'envoi : tous ceux qui l'écrivent remettent
-- ses essais à zéro, la file l'avait mis à un.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

alter table public.courriels_commandes add column pris_le timestamptz, add column pris jsonb, add column deja_recu_par text[] not null default '{}';
alter table public.messages_commandes add column pris_le timestamptz, add column pris jsonb;
comment on column public.courriels_commandes.pris_le is 'En train de partir depuis cette heure ; vide une fois le résultat noté.';
comment on column public.courriels_commandes.pris is 'Ce que la file a donné à envoyer (detail à ce moment-là) : ce qui s''y est ajouté depuis n''est pas parti.';
comment on column public.courriels_commandes.deja_recu_par is 'Parti pour ces adresses, refusé pour une autre : le nouvel essai ne leur écrit plus.';
comment on column public.messages_commandes.pris_le is 'En train de partir depuis cette heure ; vide une fois le résultat noté.';
comment on column public.messages_commandes.pris is 'Ce que la file a donné à envoyer (detail à ce moment-là).';

-- Prise par un autre tour il y a moins de deux minutes, et remplie depuis : elle attend qu'il ait fini.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$     where e.etat = 'a_envoyer' and e.prochain_essai <= now()
$a$, $b$     where e.etat = 'a_envoyer' and e.prochain_essai <= now()
       and (e.essais > 0 or e.pris_le is null or e.pris_le not between now() - interval '2 minutes' and now() - interval '1 microsecond')
$b$,
  $a$    if coalesce(cardinality(v_a), 0) = 0 then$a$,
  $b$    -- Un nouvel essai de ce même e-mail : à ceux qui ne l'ont pas. Rempli depuis : à tous.
    if v_e.essais > 0 and cardinality(v_e.deja_recu_par) > 0 then
      v_a := array(select a from unnest(v_a) a where a <> all (v_e.deja_recu_par));
      if cardinality(v_a) = 0 then
        update public.courriels_commandes set etat = 'fait', fait_le = now(), erreur = null, deja_recu_par = '{}' where id = v_e.id;
        continue;
      end if;
    end if;
    if coalesce(cardinality(v_a), 0) = 0 then$b$,
  $a$    update public.courriels_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_e.id;$a$,
  $b$    update public.courriels_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes', pris_le = now(), pris = detail,
           deja_recu_par = case when v_e.essais > 0 then deja_recu_par else '{}' end where id = v_e.id;$b$);

select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$     where m.etat = 'a_envoyer' and m.prochain_essai <= now()
$a$, $b$     where m.etat = 'a_envoyer' and m.prochain_essai <= now()
       and (m.essais > 0 or m.pris_le is null or m.pris_le not between now() - interval '2 minutes' and now() - interval '1 microsecond')
$b$,
  $a$    update public.messages_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_m.id;$a$,
  $b$    update public.messages_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes', pris_le = now(), pris = detail where id = v_m.id;$b$);

-- Rend vrai quand la ligne s'est remplie pendant l'envoi : l'envoyeur refait un tour. L'application d'avant ne passe pas p_partis et ne lit pas la réponse.
drop function public.courriels_commandes_noter(bigint, boolean, text);
create function public.courriels_commandes_noter(p_id bigint, p_ok boolean, p_erreur text default null, p_partis text[] default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e public.courriels_commandes;
  v_n integer;
begin
  select * into v_e from public.courriels_commandes e where e.id = p_id for update;
  if not found then return false; end if;
  if v_e.etat = 'a_envoyer' and v_e.essais = 0 and v_e.pris_le is not null then
    -- Remplie pendant l'envoi : ce qui est parti s'en va, le reste part à son tour.
    v_n := coalesce(jsonb_array_length(v_e.pris), 0);
    if p_ok and v_n > 0 and jsonb_array_length(v_e.detail) > v_n
       and (select jsonb_agg(x order by n) from jsonb_array_elements(v_e.detail) with ordinality t(x, n) where n <= v_n) = v_e.pris then
      v_e.detail := (select jsonb_agg(x order by n) from jsonb_array_elements(v_e.detail) with ordinality t(x, n) where n > v_n);
    end if;
    update public.courriels_commandes set detail = v_e.detail, pris_le = null, pris = null, deja_recu_par = '{}', prochain_essai = now() where id = p_id;
    return true;
  end if;
  update public.courriels_commandes e
     set etat = case when p_ok then 'fait' when e.essais >= 5 then 'refuse' else 'a_envoyer' end,
         fait_le = case when p_ok or e.essais >= 5 then now() end,
         erreur = case when p_ok then null else left(p_erreur, 600) end,
         prochain_essai = case when p_ok then e.prochain_essai else now() + make_interval(mins => 5 * e.essais) end,
         deja_recu_par = case when p_ok or e.essais >= 5 then '{}' else e.deja_recu_par || coalesce(p_partis, '{}') end,
         pris_le = null, pris = null
   where e.id = p_id;
  return false;
end;
$$;
revoke all on function public.courriels_commandes_noter(bigint, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.courriels_commandes_noter(bigint, boolean, text, text[]) to service_role;

drop function public.messages_commandes_noter(bigint, boolean, text);
create function public.messages_commandes_noter(p_id bigint, p_ok boolean, p_erreur text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m    public.messages_commandes;
  v_deja text;
begin
  select * into v_m from public.messages_commandes m where m.id = p_id for update;
  if not found then return false; end if;
  if v_m.etat = 'a_envoyer' and v_m.essais = 0 and v_m.pris_le is not null then
    v_deja := (v_m.pris ->> 'reponse') || E'\n';
    if p_ok and starts_with(v_m.detail ->> 'reponse', v_deja) then
      v_m.detail := v_m.detail || jsonb_build_object('reponse', substr(v_m.detail ->> 'reponse', length(v_deja) + 1));
    end if;
    update public.messages_commandes set detail = v_m.detail, pris_le = null, pris = null, prochain_essai = now() where id = p_id;
    return true;
  end if;
  update public.messages_commandes m
     set etat = case when p_ok then 'fait' when m.essais >= 5 then 'refuse' else 'a_envoyer' end,
         fait_le = case when p_ok or m.essais >= 5 then now() end,
         erreur = case when p_ok then null else left(p_erreur, 600) end,
         prochain_essai = case when p_ok then m.prochain_essai else now() + make_interval(mins => 5 * m.essais) end,
         pris_le = null, pris = null
   where m.id = p_id;
  return false;
end;
$$;
revoke all on function public.messages_commandes_noter(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.messages_commandes_noter(bigint, boolean, text) to service_role;
