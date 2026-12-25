-- =====================================================================
-- 479 · À côté d'une facture qui ne change plus, ce que dit sa commande
--       aujourd'hui (…_la_facture_a_cote_de_sa_commande ; alpha, Nadia
--       N112 et N113 ensemble). Payée d'avance par chèque et facturée
--       « Réglée », puis le chèque revient impayé : le livreur réclame,
--       et le lien de la facture le dit. Annulée, sa facture pas encore
--       retirée : rien à régler.
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'facture.timbre_millimes', '1000'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'),
  (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-479', '{"couleur": "Grise"}', 24500, 500, true);

create temp table n (nom text primary key, numero text);
grant all on n to authenticated, service_role;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function tests.fac(p_nom text) returns public.factures language sql security definer as $$
  select f.* from public.factures f join public.commandes c on c.id = f.commande_id where c.boutique_id = tests.id('A') and c.numero = pg_temp.n(p_nom) and f.genre = 'facture' $$;
create function tests.reglement(p_nom text) returns uuid language sql security definer as $$
  select r.id from public.reglements r where r.boutique_id = tests.id('A') and pg_temp.n(p_nom) = any (r.numeros) and r.annule_le is null order by r.created_at desc limit 1 $$;
create function pg_temp.saisit(p_nom text) returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), gen_random_uuid()::text, 'telephone', '{"nom": "Ridha", "telephone": "20 999 888"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null, 30500) ->> 'numero' $$;
-- Ce que l'équipe lit au-dessus de la feuille.
create function pg_temp.dit(p_nom text) returns jsonb language sql as $$ select public.gestion_facture(tests.id('A'), (tests.fac(p_nom)).numero) -> 'aujourdhui' $$;

-- ---------------------------------------------------------------------
-- 1. Le chèque de Ridha
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.saisit('cheque');
select public.gestion_deja_paye(tests.id('A'), pg_temp.n('cheque'), 'cheque', 30500, null, '1234567 BIAT', null, 'cle-479-cheque-0001');
select public.gestion_expedier(tests.id('A'), pg_temp.n('cheque'), 'confirmee', 'Aramex', null);
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('cheque'));
create temp table avant as select (tests.fac('cheque')).contenu as contenu;
select is((select contenu #>> '{paiement,paye}' from avant), 'true', 'faite une fois payée, la feuille dit « Réglée par chèque »');
select is(pg_temp.dit('cheque') ->> 'payee', 'true', 'elle l''est aujourd''hui aussi');
select is(pg_temp.dit('cheque') ->> 'a_regler', 'false', '… rien n''est attendu');
select is(pg_temp.dit('cheque') -> 'close', 'null'::jsonb, '… et elle n''est pas annulée');

select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('cheque'), 'impaye');
select is(pg_temp.dit('cheque') ->> 'a_regler', 'true', 'le chèque revient impayé : son argent est de nouveau attendu');
select is(pg_temp.dit('cheque') ->> 'payee', 'false', '… elle n''est plus payée');
select is(pg_temp.dit('cheque') -> 'reglement', 'null'::jsonb, '… et se paie au livreur');
select is((tests.fac('cheque')).contenu, (select contenu from avant), 'la feuille, elle, n''a pas bougé');
reset role;
select is(public.facture_par_lien(tests.id('A'), (tests.fac('cheque')).jeton) #>> '{aujourdhui,a_regler}', 'true', 'le client le sait par son lien');

-- Payée à la porte finalement.
select tests.connecte('proprio_a');
select public.gestion_livrer(tests.id('A'), pg_temp.n('cheque'), 'expediee');
select is(pg_temp.dit('cheque') ->> 'a_regler', 'false', 'le livreur a encaissé : plus rien n''est attendu');
select is(pg_temp.dit('cheque') ->> 'payee', 'true', '… elle est payée');

-- ---------------------------------------------------------------------
-- 2. Annulée, refusée : sa facture n'est pas encore retirée par un avoir
-- ---------------------------------------------------------------------
select pg_temp.saisit('annulee');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('annulee'));
select is(pg_temp.dit('annulee') ->> 'a_regler', 'true', 'facturée avant de partir : à régler');
select public.gestion_annuler(tests.id('A'), pg_temp.n('annulee'), 'confirmee', 'Il a changé d''avis');
select is(pg_temp.dit('annulee') ->> 'close', 'annulee', 'annulée depuis : c''est dit');
select is(pg_temp.dit('annulee') ->> 'a_regler', 'false', '… et rien n''est plus attendu');

select pg_temp.saisit('refusee');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('refusee'));
select public.gestion_expedier(tests.id('A'), pg_temp.n('refusee'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), pg_temp.n('refusee'), 'expediee', 'client', 'Il n''en veut plus');
select is(pg_temp.dit('refusee') ->> 'close', 'refusee', 'refusée à la porte : pareil');
select is(pg_temp.dit('refusee') ->> 'a_regler', 'false', '… rien à régler');
reset role;
select is(has_function_privilege('anon', 'private.reglement_du_jour(public.commandes)', 'execute'), false, 'un visiteur n''appelle pas cette fonction');

select * from finish();
rollback;
