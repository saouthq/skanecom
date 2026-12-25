-- =====================================================================
-- Rappeler l'échéance au client professionnel (alpha, clients N080).
--
-- Le constat : Abid doit 1 250 dinars pour le 10 mars. Entre l'e-mail
-- « livrée » et ce jour-là, rien ne le lui rappelle ; passé ce jour,
-- c'est au commerçant de s'en apercevoir et d'écrire.
--
-- Ce qui change : un réglage, ÉTEINT d'office (0), dans Réglages,
-- Paiement : « Rappeler l'échéance par e-mail », tant de jours avant. Un
-- e-mail part ces jours-là avant la date, un autre le lendemain de la
-- date si la commande n'est toujours pas réglée. C'est la tâche de
-- l'heure qui les prépare, comme les retards de livraison, entre 9 h et
-- 18 h ; ils partent par la file des e-mails de commande.
--
-- Les gardes :
--   · jamais deux fois le même : un rappel est attaché à SA date. Si
--     l'échéance change, la nouvelle date se rappelle ;
--   · jamais pour une commande réglée, déduite, annulée ou pas livrée. Et
--     on le revérifie au moment d'envoyer : un règlement noté pendant que
--     l'e-mail attendait l'arrête ;
--   · le jour où la boutique allume le réglage, les vieilles échéances ne
--     partent pas d'un coup : trois jours de rattrapage, pas plus ;
--   · livrée depuis moins longtemps que le rappel : le client vient de
--     lire sa date dans l'e-mail de livraison, on ne la lui répète pas ;
--   · sans e-mails au client (commande.courriels_client) ou sans adresse,
--     rien ne part.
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

insert into plateforme.reglages_catalogue (cle, type_valeur, defaut, groupe, module, public, position, libelle_fr, description_fr) values
  ('paiement.rappel_echeance_jours', 'entier', '0', 'paiement', 'comptes_pro', false, 23, 'Rappeler l''échéance par e-mail (jours avant)',
   'Un client professionnel qui règle plus tard reçoit un e-mail tant de jours avant son échéance, et un autre le lendemain si la commande n''est pas réglée. 0 = aucun rappel. Il faut que les e-mails au client soient allumés.');

create function private.valide_reglages_rappel_echeance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.valeur #>> '{}')::integer not between 0 and 30 then
    raise exception 'Rappel de l''échéance : de 0 à 30 jours avant' using errcode = 'check_violation', hint = 'rappel';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_rappel_echeance() from public, anon, authenticated;
create trigger reglages_valide_rappel_echeance before insert or update on public.reglages
  for each row when (new.cle = 'paiement.rappel_echeance_jours') execute function private.valide_reglages_rappel_echeance();

alter table public.courriels_commandes drop constraint courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'avoir', 'appel_manque', 'rendu', 'sav',
                       'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande', 'retard', 'refusee', 'retour_annule', 'echeance_bientot', 'echeance_passee'));

-- Le rappel se dit encore : livrée, pas réglée, et la même date. Demandé pour préparer l'e-mail, puis pour l'envoyer.
create function private.echeance_a_rappeler(p_c public.commandes, p_evenement text, p_echeance date, p_jour date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_c.mode_paiement = 'echeance' and p_c.statut = 'livree' and p_c.echeance_le is not distinct from p_echeance and private.doit_encore(p_c) > 0
         and case p_evenement when 'echeance_bientot' then p_c.echeance_le > p_jour else p_c.echeance_le < p_jour end;
$$;
revoke execute on function private.echeance_a_rappeler(public.commandes, text, date, date) from public, anon, authenticated;

create function public.commandes_echeances_rappeler(p_limite integer default 500, p_maintenant timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jour  date := (p_maintenant at time zone 'Africa/Tunis')::date;
  v_b     uuid;
  v_avant integer;
  v_c     public.commandes;
  v_quoi  text;
  v_n     integer := 0;
begin
  if extract(hour from p_maintenant at time zone 'Africa/Tunis') not between 9 and 17 then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('commandes_echeances_rappeler', 0)) then return 0; end if;
  for v_b in select b.id from plateforme.boutiques b
              where b.statut = 'active' and exists (select 1 from public.reglages r where r.boutique_id = b.id and r.cle = 'paiement.rappel_echeance_jours') order by b.id loop
    v_avant := coalesce((private.reglage(v_b, 'paiement.rappel_echeance_jours') #>> '{}')::integer, 0);
    continue when v_avant <= 0;
    for v_c in
      select c.* from public.commandes c
       where c.boutique_id = v_b and c.statut = 'livree' and c.mode_paiement = 'echeance' and c.echeance_le between v_jour - 3 and v_jour + v_avant
       order by c.echeance_le, c.created_at
    loop
      exit when v_n >= least(greatest(coalesce(p_limite, 500), 1), 5000);
      v_quoi := case when v_c.echeance_le > v_jour then 'echeance_bientot' when v_c.echeance_le < v_jour then 'echeance_passee' end;
      -- Le jour même : ni bientôt, ni passée.
      continue when v_quoi is null or not private.echeance_a_rappeler(v_c, v_quoi, v_c.echeance_le, v_jour) or not private.courriels_allumes(v_c);
      -- Livrée pour une date plus proche que le rappel : il vient de la lire.
      continue when v_quoi = 'echeance_bientot' and private.jour_tunis(v_c.livree_at) > v_c.echeance_le - v_avant;
      -- Cette date-là, déjà rappelée (ou en train de partir).
      continue when exists (select 1 from public.courriels_commandes e where e.commande_id = v_c.id and e.evenement = v_quoi and e.detail -> -1 ->> 'echeance' = v_c.echeance_le::text);
      perform private.courriel_commande(v_b, v_c.id, v_quoi, jsonb_build_object('echeance', v_c.echeance_le));
      v_n := v_n + 1;
    end loop;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.commandes_echeances_rappeler(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.commandes_echeances_rappeler(integer, timestamptz) to service_role;

-- Au moment d'envoyer : réglée, annulée ou déplacée entre-temps, le rappel serait faux. Il ne part pas, et ne compte pas.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$    select * into v_c from public.commandes c where c.id = v_e.commande_id;$a$,
  $b$    select * into v_c from public.commandes c where c.id = v_e.commande_id;
    if v_e.evenement in ('echeance_bientot', 'echeance_passee')
       and not private.echeance_a_rappeler(v_c, v_e.evenement, (v_e.detail -> -1 ->> 'echeance')::date, private.jour_tunis()) then
      delete from public.courriels_commandes where id = v_e.id;
      continue;
    end if;$b$);

-- La fiche dit à la boutique ce que son client a reçu.
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $a$    'reglements', coalesce(($a$,
  $b$    'rappels', coalesce((
      select jsonb_agg(jsonb_build_object('evenement', e.evenement, 'echeance', e.detail -> -1 ->> 'echeance', 'le', e.fait_le) order by e.fait_le)
        from public.courriels_commandes e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.evenement in ('echeance_bientot', 'echeance_passee') and e.etat = 'fait'), '[]'::jsonb),
    'reglements', coalesce(($b$);
