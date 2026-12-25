-- =====================================================================
-- 444 · Une échéance qui se déplace se dit (alpha, clients N080) :
--       corriger « Livrée le », ou le règlement convenu d'une commande
--       déjà livrée, change la date où le client règle. L'historique et
--       le journal le disent, la fiche propose de le prévenir, et son
--       compte le dit avec la raison.
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.echeance(p_nom text) returns date language sql stable security definer as $$ select echeance_le from public.commandes where id = tests.id(p_nom) $$;
create function tests.mot(p_nom text) returns text language sql stable security definer as $$
  select commentaire from public.commande_evenements where commande_id = tests.id(p_nom) order by created_at desc, id desc limit 1 $$;
create function tests.dit(p_jours integer) returns text language sql stable security definer as $$ select private.jour_dit(tests.jour(p_jours)) $$;
create function tests.sujet(p_nom text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), tests.num(p_nom)) -> 'sujets') x where x ->> 'sujet' = 'echeance' $$;
create function tests.a_lui(p_nom text) returns jsonb language sql stable security definer as $$
  select private.commande_pour_acheteur(tests.id('A'), tests.id(p_nom)) -> 'echeance_changee' $$;
do $$ begin perform tests.cree_utilisateur('compta_a'); end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

-- Partie il y a 40 jours : à 30 jours de sa livraison, ou à la livraison.
create function pg_temp.partie(p_nom text, p_delai integer) returns void language plpgsql as $$
declare v_le timestamptz := (tests.jour(40) + time '15:00') at time zone 'Africa/Tunis';
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                mode_paiement, reglement_moyen, reglement_delai, mode_livraison, transporteur, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, confirmee_at, expediee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'expediee',
          case when p_delai is null then 'cod' else 'echeance' end::public.mode_paiement, case when p_delai is not null then 'cheque' end, p_delai, 'domicile',
          'Slah', 100000, 0, 100000, v_le - interval '1 day', v_le - interval '1 day', v_le);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 100000, 1, 100000);
end $$;
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 100, 'reception', 'Pour le jeu d''essai');
reset role;
select pg_temp.partie('abid', 30), pg_temp.partie('cod', null), pg_temp.partie('reglee', 30), pg_temp.partie('vieille', 30);
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Le jour corrigé : l'échéance suit, et cela se dit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_livrer(tests.id('A'), tests.num('abid'), 'expediee', tests.jour(12));
select is(tests.echeance('abid'), tests.jour(-18), 'notée livrée il y a 12 jours : à régler dans 18 jours');
select is(tests.sujet('abid'), null, 'rien à dire au client : il lit sa date pour la première fois');
select is(tests.a_lui('abid'), 'null'::jsonb, '… et son compte ne parle pas de changement');
select public.gestion_corriger_livraison(tests.id('A'), tests.num('abid'), tests.jour(32));
select is(tests.echeance('abid'), tests.jour(2), 'livrée en fait il y a 32 jours : l''échéance est passée depuis 2 jours');
select is(tests.mot('abid'), format('Livrée le %s, et non le %s : jour corrigé. L''échéance passe du %s au %s', tests.dit(32), tests.dit(12), tests.dit(-18), tests.dit(2)), 'l''historique dit l''ancienne et la nouvelle');
select ok((tests.sujet('abid') ->> 'reste')::boolean, 'la fiche propose de prévenir le client');
select is((select public.gestion_prevenir(tests.id('A'), tests.num('abid')) -> 'echeance') - 'le',
  jsonb_build_object('avant', tests.jour(-18), 'apres', tests.jour(2), 'raison', 'livraison', 'livree_le', tests.jour(32)), '… avec de quoi écrire le message');
select is(tests.a_lui('abid') - 'le', jsonb_build_object('avant', tests.jour(-18), 'apres', tests.jour(2), 'raison', 'livraison', 'livree_le', tests.jour(32)), 'son compte dit l''ancienne date, la nouvelle et la raison');
reset role; select tests.connecte('client_a');
select is((select x #>> '{echeance_changee,raison}' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = tests.num('abid')), 'livraison', '… il le lit, connecté');
reset role;
select is((select apres from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'commande.jour_livraison' and cible = tests.num('abid')),
  jsonb_build_object('livree_le', tests.jour(32), 'echeance_le', tests.jour(2)), 'le journal de la boutique garde les deux dates');

-- ---------------------------------------------------------------------
-- 2. Prévenu : c'est noté, et une nouvelle correction se redit
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select throws_ok(format($$ select public.gestion_noter_prevenu(tests.id('A'), %L, 'echeance', 'whatsapp') $$, tests.num('abid')), '42501', null, 'lecture seule : non');
reset role; select tests.connecte('compta_a');
select throws_ok(format($$ select public.gestion_noter_prevenu(tests.id('A'), %L, 'partie', 'whatsapp') $$, tests.num('abid')), '42501', null, 'la comptable ne note pas un colis parti');
select lives_ok(format($$ select public.gestion_noter_prevenu(tests.id('A'), %L, 'echeance', 'whatsapp') $$, tests.num('abid')), '… mais elle peut avoir prévenu de l''échéance : c''est elle qui corrige ce jour');
select ok(not (tests.sujet('abid') ->> 'reste')::boolean, 'il est prévenu : plus rien à faire');
select is(tests.sujet('abid') #>> '{note,canal}', 'whatsapp', '… et la fiche dit comment');
select public.gestion_corriger_livraison(tests.id('A'), tests.num('abid'), tests.jour(22));
select ok((tests.sujet('abid') ->> 'reste')::boolean, 'corrigée encore : à redire');
select is((select public.gestion_prevenir(tests.id('A'), tests.num('abid')) -> 'echeance') - '{le,livree_le}'::text[], jsonb_build_object('avant', tests.jour(2), 'apres', tests.jour(-8), 'raison', 'livraison'),
  '… depuis la date qu''on lui avait dite');
select is(tests.a_lui('abid') ->> 'avant', tests.jour(-18)::text, 'son compte, lui, part de la première date qu''il a lue');
select public.gestion_corriger_livraison(tests.id('A'), tests.num('abid'), tests.jour(12));
select is(tests.a_lui('abid'), 'null'::jsonb, 'revenue à son premier jour : rien n''a changé pour lui');
reset role;

-- ---------------------------------------------------------------------
-- 3. Le règlement convenu change, commande déjà livrée
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_regler_commande(tests.id('A'), tests.num('abid'), '{"moyen": "cheque", "delai": 60}');
select is(tests.a_lui('abid') - '{le,livree_le}'::text[], jsonb_build_object('avant', tests.jour(-18), 'apres', tests.jour(-48), 'raison', 'reglement'), '60 jours au lieu de 30 : dit aussi, avec sa raison');
select matches(tests.mot('abid'), format('L''échéance passe du %s au %s\.$', tests.dit(-18), tests.dit(-48)), '… et l''historique dit les deux dates');
select public.gestion_regler_commande(tests.id('A'), tests.num('abid'), '{"moyen": "virement", "delai": 60}');
select ok(tests.mot('abid') not like '%échéance passe%', 'le moyen seul : la date ne bouge pas');
select is(tests.a_lui('abid') ->> 'apres', tests.jour(-48)::text, '… et ce qui était dit le reste');

-- Défaite puis livrée à nouveau : elle repart de cette livraison.
select public.gestion_defaire_geste(tests.id('A'), tests.num('abid'), 'livree');
select is(tests.a_lui('abid'), 'null'::jsonb, 'pas livrée : pas d''échéance, rien à en dire');
select public.gestion_livrer(tests.id('A'), tests.num('abid'), 'expediee', tests.jour(1));
select is(tests.a_lui('abid'), 'null'::jsonb, 'livrée à nouveau : une date neuve, pas un changement');

-- ---------------------------------------------------------------------
-- 4. Ce qui n'en parle pas
-- ---------------------------------------------------------------------
select public.gestion_livrer(tests.id('A'), tests.num('cod'), 'expediee', tests.jour(1));
select public.gestion_corriger_livraison(tests.id('A'), tests.num('cod'), tests.jour(5));
select ok(tests.mot('cod') like '%: jour corrigé' and tests.sujet('cod') is null and tests.a_lui('cod') = 'null'::jsonb, 'payée à la livraison : pas d''échéance, rien de plus');
select public.gestion_livrer(tests.id('A'), tests.num('reglee'), 'expediee', tests.jour(1));
select public.gestion_corriger_livraison(tests.id('A'), tests.num('reglee'), tests.jour(5));
select isnt(tests.sujet('reglee'), null, 'à régler : à dire');
select public.gestion_noter_reglement(tests.id('A'), array[tests.num('reglee')], 'cheque', 100000, tests.jour(0));
select ok(tests.sujet('reglee') is null and tests.a_lui('reglee') = 'null'::jsonb, 'réglée : la date ne sert plus, on n''en parle plus');
select public.gestion_livrer(tests.id('A'), tests.num('vieille'), 'expediee', tests.jour(1));
select public.gestion_corriger_livraison(tests.id('A'), tests.num('vieille'), tests.jour(5));
reset role;
update public.commande_evenements set created_at = created_at - interval '31 days' where commande_id = tests.id('vieille') and statut_apres = 'livree';
select tests.connecte('proprio_a');
select ok(tests.sujet('vieille') is null, 'corrigée il y a plus d''un mois : la fiche n''insiste plus');
reset role;
select is(tests.a_lui('vieille') ->> 'avant', tests.jour(-29)::text, '… son compte le dit encore');

select * from finish();
rollback;
