-- =====================================================================
-- Ce que le client joignable seulement par téléphone n'apprenait pas
-- (alpha, clients N063, N071 ; lot « suivi », points 2, 3 et 8).
--
-- Trois réglages, ÉTEINTS dans toutes les boutiques, à côté des messages au
-- client ; ils suivent les voies qu'elle a déjà allumées (e-mail, SMS,
-- WhatsApp), et sans aucune, ne font rien :
-- · commande.prevenir_retard : le lendemain de la date annoncée, un colis
--   encore en route se dit en retard ;
-- · commande.prevenir_echec : un colis qui revient sans avoir été livré, ou
--   perdu ; un remboursement annoncé par e-mail, puis annulé ;
-- · commande.messages_reponse : la réponse de la boutique part aussi sur le
--   téléphone d'un client sans adresse e-mail.
-- Et au moment du geste, sans rien allumer : colis parti, appel manqué,
-- retard, colis revenu, la fiche a le message tout prêt et note qui l'a dit.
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

insert into plateforme.reglages_catalogue (cle, type_valeur, defaut, groupe, public, position, libelle_fr, description_fr) values
  ('commande.prevenir_retard', 'booleen', 'false', 'commande', false, 9, 'Prévenir d''un retard',
   'Oui = le lendemain du dernier jour annoncé, un colis noté « En route » et pas encore livré : le client reçoit un message qui dit le retard et la date. Il part par les voies allumées au-dessus (e-mail, SMS, WhatsApp), entre 9 h et 18 h, une seule fois. Notez « Livrée » le jour même, sinon un client déjà servi le reçoit aussi. Non = rien ne part ; sa page dit le retard.'),
  ('commande.prevenir_echec', 'booleen', 'false', 'commande', false, 10, 'Prévenir quand ça n''a pas marché',
   'Oui = le client reçoit un message quand son colis revient sans avoir été livré (sauf s''il l''a refusé lui-même), quand le livreur l''a perdu, et, par e-mail, quand un remboursement déjà annoncé est annulé. Non = rien ne part : c''est à vous de le lui dire.'),
  ('commande.messages_reponse', 'booleen', 'false', 'commande', false, 11, 'Vos réponses sur son téléphone',
   'Oui = quand vous répondez à un client qui n''a pas donné d''adresse e-mail, votre réponse part aussi par SMS ou WhatsApp, selon la voie choisie au-dessus. Au-delà de 200 caractères, elle est coupée. Non = il la lit dans son compte, ou vous l''appelez.');

-- ---------------------------------------------------------------------
-- 1. Les files
-- ---------------------------------------------------------------------
alter table public.courriels_commandes drop constraint courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'avoir', 'appel_manque', 'rendu', 'sav',
                       'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande', 'retard', 'refusee', 'retour_annule'));
alter table public.messages_commandes drop constraint messages_commandes_evenement_check;
alter table public.messages_commandes add constraint messages_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'appel_manque', 'retard', 'refusee', 'reponse'));
alter table public.messages_commandes add column detail jsonb;
comment on column public.messages_commandes.detail is 'Ce que le message porte en plus de la commande : la réponse de la boutique, le jour annoncé.';
alter table public.commande_prevenances drop constraint commande_prevenances_sujet_check;
alter table public.commande_prevenances add constraint commande_prevenances_sujet_check
  check (sujet in ('prete', 'modifiee', 'reponse', 'partie', 'appel', 'retard', 'refusee'));

-- La voie sur le téléphone, si la boutique en a une. Redit : le dernier l'emporte ; deux réponses avant l'envoi partent ensemble.
create function private.message_commande(p_c public.commandes, p_evenement text, p_detail jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canal text := private.reglage(p_c.boutique_id, 'commande.messages_client') #>> '{}';
begin
  if p_c.sur_place or v_canal is null or v_canal not in ('sms', 'whatsapp') then return; end if;
  insert into public.messages_commandes as m (boutique_id, commande_id, evenement, canal, detail)
  values (p_c.boutique_id, p_c.id, p_evenement, v_canal, p_detail)
  on conflict (commande_id, evenement) do update
     set canal = excluded.canal, etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now(),
         detail = case when m.etat = 'a_envoyer' and m.detail ? 'reponse' then jsonb_build_object('reponse', (m.detail ->> 'reponse') || E'\n' || (excluded.detail ->> 'reponse')) else excluded.detail end;
end;
$$;
revoke execute on function private.message_commande(public.commandes, text, jsonb) from public, anon, authenticated, service_role;

create function private.courriels_allumes(p_c public.commandes)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((private.reglage(p_c.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) and private.courriel_du_client(p_c) is not null;
end;
$$;
revoke execute on function private.courriels_allumes(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Le lendemain de la date annoncée
-- ---------------------------------------------------------------------
-- La tâche de l'heure (lib/console/taches.ts). Rattrape trois jours (un serveur arrêté, un week-end), jamais les vieux colis
-- le jour où la boutique allume le réglage. Rien à qui l'a déjà signalé, ni à qui l'équipe l'a déjà dit.
create function public.commandes_retards_prevenir(p_limite integer default 500, p_maintenant timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jour    date := (p_maintenant at time zone 'Africa/Tunis')::date;
  v_b       uuid;
  v_c       public.commandes;
  v_arrivee date;
  v_n       integer := 0;
begin
  if extract(hour from p_maintenant at time zone 'Africa/Tunis') not between 9 and 17 then return 0; end if;
  for v_b in select b.id from plateforme.boutiques b
              where b.statut = 'active' and exists (select 1 from public.reglages r where r.boutique_id = b.id and r.cle = 'commande.prevenir_retard') order by b.id loop
    continue when not coalesce((private.reglage(v_b, 'commande.prevenir_retard') #>> '{}')::boolean, false);
    for v_c in
      select c.* from public.commandes c
       where c.boutique_id = v_b and c.statut = 'expediee' and c.mode_livraison = 'domicile' and not c.sur_place
         and c.expediee_at > p_maintenant - interval '120 days'
         and not exists (select 1 from public.commande_demandes d where d.boutique_id = v_b and d.commande_id = c.id and d.genre in ('retard', 'plus_voulue'))
         and not exists (select 1 from public.commande_prevenances n where n.boutique_id = v_b and n.commande_id = c.id and n.sujet = 'retard')
         and not exists (select 1 from public.courriels_commandes e where e.commande_id = c.id and e.evenement = 'retard')
         and not exists (select 1 from public.messages_commandes m where m.commande_id = c.id and m.evenement = 'retard')
       order by c.expediee_at
    loop
      exit when v_n >= least(greatest(coalesce(p_limite, 500), 1), 5000);
      v_arrivee := private.arrivee_prevue(v_c);
      continue when v_arrivee is null or v_jour - v_arrivee not between 1 and 3;
      if private.courriels_allumes(v_c) then
        perform private.courriel_commande(v_b, v_c.id, 'retard', jsonb_build_object('arrivee', v_arrivee));
      end if;
      perform private.message_commande(v_c, 'retard', jsonb_build_object('arrivee', v_arrivee));
      v_n := v_n + 1;
    end loop;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.commandes_retards_prevenir(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.commandes_retards_prevenir(integer, timestamptz) to service_role;

-- ---------------------------------------------------------------------
-- 3. Revenue, perdue ; et la réponse de la boutique
-- ---------------------------------------------------------------------
create function private.message_reponse(p_c public.commandes, p_reponse text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((private.reglage(p_c.boutique_id, 'commande.messages_reponse') #>> '{}')::boolean, false) and private.courriel_du_client(p_c) is null then
    perform private.message_commande(p_c, 'reponse', jsonb_build_object('reponse', p_reponse));
  end if;
end;
$$;
revoke execute on function private.message_reponse(public.commandes, text) from public, anon, authenticated, service_role;

create function private.commande_dit_la_suite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Elle a bougé : ce qui attendait encore de partir serait faux.
  if new.statut is distinct from old.statut then
    delete from public.courriels_commandes e where e.commande_id = new.id and e.etat = 'a_envoyer' and e.evenement in ('retard', 'refusee');
    delete from public.messages_commandes m where m.commande_id = new.id and m.etat = 'a_envoyer' and m.evenement in ('retard', 'refusee');
  end if;
  -- Qui l'a refusée à la porte le sait ; perdue ensuite, il ne le sait pas.
  if new.statut = 'refusee' and new.mode_livraison = 'domicile' and not new.sur_place
     and ((old.statut <> 'refusee' and new.refus_origine is distinct from 'client') or (old.colis_perdu_le is null and new.colis_perdu_le is not null))
     and coalesce((private.reglage(new.boutique_id, 'commande.prevenir_echec') #>> '{}')::boolean, false) then
    if private.courriels_allumes(new) then
      perform private.courriel_commande(new.boutique_id, new.id, 'refusee', '{}'::jsonb);
    end if;
    perform private.message_commande(new, 'refusee');
  end if;
  if new.retractation_reponses is distinct from old.retractation_reponses and jsonb_array_length(coalesce(new.retractation_reponses, '[]'::jsonb)) > jsonb_array_length(coalesce(old.retractation_reponses, '[]'::jsonb)) then
    perform private.message_reponse(new, new.retractation_reponses -> -1 ->> 'texte');
  end if;
  return null;
end;
$$;
revoke execute on function private.commande_dit_la_suite() from public, anon, authenticated, service_role;
create trigger commandes_dit_la_suite after update of statut, colis_perdu_le, retractation_reponses on public.commandes
  for each row when (new.statut is distinct from old.statut or new.colis_perdu_le is distinct from old.colis_perdu_le or new.retractation_reponses is distinct from old.retractation_reponses)
  execute function private.commande_dit_la_suite();

create function private.demande_dit_la_reponse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  select * into v_c from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  perform private.message_reponse(v_c, new.reponse);
  return null;
end;
$$;
revoke execute on function private.demande_dit_la_reponse() from public, anon, authenticated, service_role;
create trigger commande_demandes_dit_la_reponse after update of reponse on public.commande_demandes
  for each row when (new.reponse is not null and new.reponse is distinct from old.reponse) execute function private.demande_dit_la_reponse();

-- Un retour enregistré par erreur, dont l'e-mail était déjà parti : le client attend un argent qui ne viendra pas.
select pg_temp.retouche('public.gestion_annuler_retour(uuid, text, uuid)',
  $a$  v_quoi     text;
begin$a$,
  $b$  v_quoi     text;
  v_code     text;
  v_dit      boolean;
  v_redit    boolean := false;
begin$b$,
  $a$  delete from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = r.id;$a$,
  $b$  v_code := (select cp.code from public.codes_promo cp where cp.boutique_id = p_boutique_id and cp.id = r.code_promo_id);
  v_dit := exists (select 1 from public.courriels_commandes e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.etat = 'fait'
                     and (e.evenement = 'rendu' and e.detail @> jsonb_build_array(jsonb_build_object('rendu', r.id))
                          or e.evenement = 'avoir' and v_code is not null and e.detail @> jsonb_build_array(jsonb_build_object('code', v_code))));
  if v_dit and coalesce((private.reglage(p_boutique_id, 'commande.prevenir_echec') #>> '{}')::boolean, false) and private.courriels_allumes(v_c) then
    v_redit := true;
    perform private.courriel_commande(p_boutique_id, v_c.id, 'retour_annule',
      jsonb_build_object('montant_millimes', r.montant_millimes - r.deduit_millimes, 'deduit_millimes', r.deduit_millimes, 'mode', r.mode, 'code', v_code));
  end if;
  delete from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = r.id;$b$,
  $a$'rendu_millimes', r.montant_millimes);$a$,
  $b$'rendu_millimes', r.montant_millimes, 'deja_dit', v_dit, 'redit', v_redit);$b$);

-- Ce que les textes lisent en plus.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$'annulation', private.annulation_dite(v_c),$a$,
  $b$'annulation', private.annulation_dite(v_c), 'refus_origine', v_c.refus_origine, 'colis_perdu', v_c.colis_perdu_le is not null,$b$);
select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$'id', v_m.id, 'evenement', v_m.evenement,$a$,
  $b$'id', v_m.id, 'evenement', v_m.evenement, 'detail', v_m.detail,$b$,
  $a$'numero', v_c.numero, 'contact_nom', v_c.contact_nom,$a$,
  $b$'numero', v_c.numero, 'colis_perdu', v_c.colis_perdu_le is not null, 'contact_nom', v_c.contact_nom,$b$);

-- ---------------------------------------------------------------------
-- 4. Au moment du geste, le message tout prêt sur la fiche
-- ---------------------------------------------------------------------
-- Seulement sur la fiche : les listes (« Aujourd'hui », les pastilles) gardent private.a_dire_au_client, un colis parti n'est pas
-- un travail en retard.
create function private.a_dire_sur_la_fiche(p_c public.commandes)
returns table (sujet text, depuis timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_arrivee date;
begin
  return query select a.sujet, a.depuis from private.a_dire_au_client(p_c) a;
  if p_c.sur_place then return; end if;
  if p_c.statut = 'expediee' and p_c.mode_livraison = 'domicile' then
    v_arrivee := private.arrivee_prevue(p_c);
    -- En retard : c'est de ça qu'on lui parle, plus du départ.
    if v_arrivee < (now() at time zone 'Africa/Tunis')::date then
      return query select 'retard'::text, (v_arrivee + 1)::timestamp at time zone 'Africa/Tunis';
    elsif p_c.expediee_at > now() - interval '7 days' then
      return query select 'partie'::text, p_c.expediee_at;
    end if;
  elsif p_c.statut in ('recue', 'a_arbitrer') then
    return query select 'appel'::text, z.created_at from public.confirmations z
                  where z.boutique_id = p_c.boutique_id and z.commande_id = p_c.id and z.resultat = 'injoignable' and z.canal = 'appel'
                    and not exists (select 1 from public.confirmations y where y.boutique_id = z.boutique_id and y.commande_id = z.commande_id and y.created_at > z.created_at);
  elsif p_c.statut = 'refusee' and p_c.mode_livraison = 'domicile' and (p_c.refus_origine is distinct from 'client' or p_c.colis_perdu_le is not null)
        and coalesce(p_c.colis_perdu_le, p_c.cloturee_at) > now() - interval '7 days' then
    return query select 'refusee'::text, coalesce(p_c.colis_perdu_le, p_c.cloturee_at);
  end if;
end;
$$;
revoke execute on function private.a_dire_sur_la_fiche(public.commandes) from public, anon, authenticated, service_role;

create or replace function private.etat_prevenance(p_c public.commandes, p_sujet text, p_depuis timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Le même fait, sous le nom que lui donnent les files.
  v_evenement text := case p_sujet when 'prete' then 'expediee' when 'partie' then 'expediee' when 'appel' then 'appel_manque' else p_sujet end;
begin
  return jsonb_build_object('sujet', p_sujet, 'depuis', p_depuis,
    'courriel', (select jsonb_build_object('etat', e.etat, 'le', coalesce(e.fait_le, e.cree_le)) from public.courriels_commandes e
                  where e.commande_id = p_c.id and e.evenement = v_evenement and e.etat <> 'sans_adresse'),
    'message', (select jsonb_build_object('etat', m.etat, 'canal', m.canal, 'le', coalesce(m.fait_le, m.cree_le)) from public.messages_commandes m
                 where m.commande_id = p_c.id and m.evenement = v_evenement),
    'note', (select jsonb_build_object('canal', n.canal, 'le', n.le, 'auteur', (select u.email from auth.users u where u.id = n.auteur_id)) from public.commande_prevenances n
              where n.commande_id = p_c.id and n.sujet = p_sujet and n.le >= p_depuis order by n.le desc limit 1));
end;
$$;

select pg_temp.retouche('public.gestion_prevenir(uuid, text)',
  $a$    'sujets', coalesce((select jsonb_agg(private.etat_prevenance(v_c, a.sujet, a.depuis) || jsonb_build_object('reste', private.reste_a_prevenir(v_c, a.sujet)) order by a.depuis)
                          from private.a_dire_au_client(v_c) a), '[]'::jsonb),$a$,
  $b$    'sujets', coalesce((select jsonb_agg(s.x || jsonb_build_object('reste', s.x -> 'note' = 'null'::jsonb and coalesce(s.x #>> '{courriel,etat}', '') not in ('fait', 'a_envoyer')
                                                                                   and coalesce(s.x #>> '{message,etat}', '') not in ('fait', 'a_envoyer')) order by a.depuis)
                          from private.a_dire_sur_la_fiche(v_c) a cross join lateral (select private.etat_prevenance(v_c, a.sujet, a.depuis) as x) s), '[]'::jsonb),
    -- Le jour annoncé, pour le dire dans le message d'un retard.
    'arrivee', private.arrivee_prevue(v_c),$b$);
select pg_temp.retouche('public.gestion_noter_prevenu(uuid, text, text, text)',
  $a$from private.a_dire_au_client(v_c) a$a$, $b$from private.a_dire_sur_la_fiche(v_c) a$b$);

-- ---------------------------------------------------------------------
-- 5. Combien de SMS, et à quel prix au-delà
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$'quota', private.quota_envois(b.id, 'sms', v_mois)))$a$,
  $b$'quota', private.quota_envois(b.id, 'sms', v_mois),
        'prix_millimes', (select f.prix_sms_sup_millimes from plateforme.formules f where f.code = b.formule)))$b$);
