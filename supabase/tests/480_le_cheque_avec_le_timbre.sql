-- =====================================================================
-- 480 · Un client paie ce que sa facture demande, timbre compris
--       (…_le_cheque_avec_le_timbre ; alpha, Mourad N099, Nadia N112) :
--       l'écran du règlement sait combien sa facture d'avant ajoute au
--       total. Une facture d'aujourd'hui, ou annulée, n'ajoute rien ; ce
--       qu'il doit ne change pas.
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-480', '{"couleur": "Grise"}', 100000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'facture.timbre_millimes', '1000'),
  (tests.id('A'), 'legal.raison_sociale', '"Khelil SARL"'), (tests.id('A'), 'legal.adresse', '"Sfax"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

create temp table n (nom text primary key, numero text);
grant all on n to authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function pg_temp.saisit(p_nom text) returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), gen_random_uuid()::text, 'telephone', '{"nom": "Walid", "telephone": "20 000 001"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)),
    '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
    '{"reglement": {"moyen": "cheque", "delai": 30}}', true, null, 106000) ->> 'numero' $$;
-- Ce que doit le client, commande par commande ; et sur la fiche de l'une d'elles.
create function pg_temp.due(p_nom text) returns jsonb language sql as $$
  select c from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'clients') k, jsonb_array_elements(k -> 'commandes') c where c ->> 'numero' = pg_temp.n(p_nom) $$;
create function pg_temp.fiche(p_nom text) returns jsonb language sql as $$ select public.gestion_reglement_commande(tests.id('A'), pg_temp.n(p_nom)) $$;

select tests.connecte('proprio_a');
select pg_temp.saisit('neuve');
select pg_temp.saisit('ancienne');
select is(pg_temp.due('neuve') ->> 'timbre_en_plus_millimes', '0', 'pas encore de facture : rien en plus');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('neuve'));
select is(pg_temp.due('neuve') ->> 'timbre_en_plus_millimes', '0', 'une facture d''aujourd''hui : le timbre est à la charge de la boutique');
select is(pg_temp.fiche('neuve') ->> 'timbre_en_plus_millimes', '0', '… sur la fiche aussi');

-- Une facture d'avant : ni règles, ni logo ; son timbre s'ajoutait au total.
reset role;
insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, ht_millimes, total_millimes, timbre_millimes, contenu)
select f.boutique_id, (select c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = pg_temp.n('ancienne')), 'facture', 2020, 1, 'FA-2020-0001', f.ht_millimes, f.total_millimes, 1000, (f.contenu - 'regles') #- '{vendeur,logo}'
  from public.factures f join public.commandes c on c.id = f.commande_id where c.boutique_id = tests.id('A') and c.numero = pg_temp.n('neuve') and f.genre = 'facture';
select tests.connecte('proprio_a');
select is(pg_temp.due('ancienne') ->> 'timbre_en_plus_millimes', '1000', 'une facture d''avant demande un dinar de plus que la commande');
select is(pg_temp.fiche('ancienne') ->> 'timbre_en_plus_millimes', '1000', '… et la fiche le sait');
select is(pg_temp.due('ancienne') ->> 'reste_millimes', '106000', 'ce qu''il doit, lui, est le total de sa commande');
select throws_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('ancienne')], 'cheque', 107000, current_date) $$, '23514', null, 'la base refuse toujours plus que dû');

select public.gestion_faire_avoir(tests.id('A'), pg_temp.n('ancienne'), null, 'Une erreur de nom');
select is(pg_temp.due('ancienne') ->> 'timbre_en_plus_millimes', '0', 'annulée par un avoir : elle ne demande plus rien');
reset role;
select is(has_function_privilege('authenticated', 'private.timbre_en_plus(uuid, uuid)', 'execute'), false, 'elle ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
