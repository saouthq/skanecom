-- =====================================================================
-- 446 · Le versement et les comptes qui se répondent (alpha, Nadia N115) :
--       les frais proposés comptent tous les colis portés, et chaque écran
--       rend les commandes livrées et les échanges à part.
-- =====================================================================
begin;
\ir outils.psql

select plan(18);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function pg_temp.colis(p_nom text, p_total bigint, p_le date, p_mode text default 'cod', p_statut text default 'livree', p_transporteur text default 'Sami') returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, reglement_moyen, reglement_delai,
                                mode_livraison, transporteur, total_millimes, created_at, expediee_at, livree_at, cloturee_at, refus_origine)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', p_statut::public.statut_commande, p_mode::public.mode_paiement,
          case when p_mode = 'echeance' then 'cheque' end, case when p_mode = 'echeance' then 30 end, 'domicile', p_transporteur, p_total,
          p_le::timestamp - interval '2 days', p_le::timestamp - interval '1 day', case when p_statut = 'livree' then p_le::timestamp + interval '12 hours' end, p_le::timestamp + interval '12 hours', case when p_statut = 'refusee' then 'client' end::public.origine_refus)
$$;
create function tests.nums(p_noms text[]) returns text[] language sql stable security definer as $$ select array_agg(c.numero order by c.numero) from public.commandes c join tests.ids i on i.id = c.id where i.nom = any (p_noms) $$;
create function pg_temp.verse(p_noms text[], p_recu bigint, p_frais bigint, p_le date, p_qui text default 'Sami') returns jsonb language sql as $$
  select public.gestion_enregistrer_versement(tests.id('A'), p_qui, tests.nums(p_noms), p_recu, p_le, null, null, p_frais) $$;
create function tests.livrees(p_echange boolean) returns integer language sql stable security definer as $$
  select count(*)::integer from public.commandes k where k.boutique_id = tests.id('A') and k.statut = 'livree' and (k.echange_de is not null) = p_echange
     and private.jour_tunis(k.livree_at) >= date_trunc('month', private.jour_tunis())::date $$;
create function pg_temp.livreur(p_qui text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir') x where x ->> 'transporteur' = p_qui $$;

-- Sami : dix colis et un remplacement gratuit le même jour, puis trois autres. Slah : dix à 5,000 et un gratuit dont il ne
-- compte rien. Moez : trois à 5,500, tout rond avec ce qu'il a porté, mais le gratuit est d'un autre jour.
select pg_temp.colis('s' || i, 100000, tests.jour(20)) from generate_series(1, 10) i;
select pg_temp.colis('fathi', 0, tests.jour(20)), pg_temp.colis('refus', 50000, tests.jour(20), 'cod', 'refusee');
select pg_temp.colis('t' || i, 100000, tests.jour(5)) from generate_series(1, 3) i;
select pg_temp.colis('l' || i, 100000, tests.jour(20), 'cod', 'livree', 'Slah') from generate_series(1, 11) i;
select pg_temp.colis('gratuit', 0, tests.jour(20), 'cod', 'livree', 'Slah');
select pg_temp.colis('m' || i, 100000, tests.jour(20), 'cod', 'livree', 'Moez') from generate_series(1, 11) i;
select pg_temp.colis('plus_tard', 0, tests.jour(2), 'cod', 'livree', 'Moez');
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 200, 'reception', 'Pour le jeu d''essai');
reset role;
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  select c.boutique_id, c.id, tests.id('variante_a'), 'Valise cabine', c.total_millimes, 1, c.total_millimes from public.commandes c join tests.ids i on i.id = c.id where c.transporteur in ('Sami', 'Slah', 'Moez');
update public.commandes set echange_de = tests.id('s1') where id = tests.id('fathi');
update public.commandes set echange_de = tests.id('l1') where id = tests.id('gratuit');
update public.commandes set echange_de = tests.id('m1') where id = tests.id('plus_tard');
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Les frais proposés
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.livreur('Sami') -> 'frais_colis_millimes', 'null'::jsonb, 'ses frais jamais dits : rien n''est proposé');
create temp table v as select (pg_temp.verse('{s1,s2,s3,s4,s5,s6,s7,s8,s9,s10}', 945000, 5500, tests.jour(20)) ->> 'id')::uuid as id;
select is(pg_temp.livreur('Sami') -> 'frais_proposes', jsonb_build_object('par_colis', 5000, 'dit', 5500, 'le', tests.jour(20), 'nombre', 10, 'oublies', 1, 'total', 55000),
  '55 gardés pour dix colis cochés, et un onzième porté sans rien à encaisser : 5,000 chacun');
select is((pg_temp.livreur('Sami') ->> 'frais_colis_millimes')::bigint, 5000::bigint, '… c''est ce que le formulaire propose, dans l''application d''avant aussi');
select is(jsonb_array_length(pg_temp.livreur('Sami') -> 'sans_encaisser'), 2, 'le refusé rapporté se coche encore : il ne compte pas dans le prix (le livreur n''en compte pas toujours le retour)');
select pg_temp.verse('{l1,l2,l3,l4,l5,l6,l7,l8,l9,l10}', 950000, 5000, tests.jour(20), 'Slah');
select is((pg_temp.livreur('Slah') ->> 'frais_colis_millimes')::bigint, 5000::bigint, 'un prix rond, et un gratuit dont il n''a rien compté : le prix écrit reste');
select is((pg_temp.livreur('Slah') #>> '{frais_proposes,oublies}')::integer, 0, '… sans rien à expliquer');
select pg_temp.verse('{m1,m2,m3,m4,m5,m6,m7,m8,m9,m10}', 945000, 5500, tests.jour(20), 'Moez');
select is((pg_temp.livreur('Moez') ->> 'frais_colis_millimes')::bigint, 5500::bigint, 'un colis porté après ce versement n''en était pas : 5,500 est bien son prix');
select pg_temp.verse('{t1,t2}', 189000, 5500, tests.jour(1));
select is((pg_temp.livreur('Sami') ->> 'frais_colis_millimes')::bigint, 5500::bigint, 'elle réécrit 5,500 au versement suivant : c''est donc son prix, on le garde');
select public.gestion_annuler_versement(tests.id('A'), v.id) from v;
select is((pg_temp.livreur('Sami') ->> 'frais_colis_millimes')::bigint, 5500::bigint, 'un versement annulé ne parle plus');
reset role;
select ok(not has_function_privilege('authenticated', 'private.frais_proposes(uuid, text)', 'execute'), 'la fonction reste à la base');

-- ---------------------------------------------------------------------
-- 2. Les commandes livrées et les échanges, à part et pareils partout
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table c as select public.gestion_chiffres_periode(tests.id('A'), tests.jour(20), tests.jour(20)) -> 'remis' as periode,
  public.gestion_tva_periode(tests.id('A'), tests.jour(20), tests.jour(20)) as tva,
  public.gestion_tableau_de_bord(tests.id('A'), 30) #> '{remis,courante}' as tableau;
select is((select periode - 'montant_millimes' from c), '{"nombre": 32, "echanges": 2}'::jsonb, 'une période : trente-deux commandes livrées et deux échanges');
select is((select tableau - 'montant_millimes' from c), '{"nombre": 35, "echanges": 3}'::jsonb, 'trente jours au tableau de bord : les trois de plus, et un échange');
select is((select (tva ->> 'ventes')::integer - (tva ->> 'echanges')::integer from c), 32, 'la TVA du même jour : les mêmes trente-deux ventes');
select is((select (tva ->> 'echanges')::integer from c), 2, '… et les deux échanges à part');
create temp table m as select date_trunc('month', (now() at time zone 'Africa/Tunis'))::date as le;
select is((select (b ->> 'commandes')::integer from m, public.gestion_bilan_mois(tests.id('A'), m.le) b), tests.livrees(false), 'le mois en argent : les commandes livrées');
select is((select (b ->> 'echanges')::integer from m, public.gestion_bilan_mois(tests.id('A'), m.le) b), tests.livrees(true), '… et les échanges, à part');
select ok((select b ? 'reste_millimes' and b ? 'ventes_millimes' from m, public.gestion_bilan_mois(tests.id('A'), m.le) b), 'rien de retiré : l''application d''avant lit toujours ses chiffres');
reset role;
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_encaissements(tests.id('A')) $$, '42501', null, 'la préparation ne lit pas l''argent des livreurs');
reset role;

select * from finish();
rollback;
