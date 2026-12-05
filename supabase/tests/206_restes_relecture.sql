-- =====================================================================
-- 206 · Les restes de la relecture du 05/12 (…_restes_relecture) :
--       livraison offerte et code promo, Konnect payé après l'annulation,
--       connexions comptées, « mot de passe oublié » par adresse IP, le code
--       d'un avoir, « Ce qui se vend » sans les pièces rapportées.
-- =====================================================================
begin;
\ir outils.psql

select plan(39);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions');
-- Livraison offerte dès 300 TND ; deux valises (378 TND) l'ont.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.seuil_gratuite_millimes', '300000'),
  (tests.id('A'), 'compte.obligatoire', 'false')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create function pg_temp.devis(p_code text) returns jsonb language sql as $$
  select public.devis_commande(tests.id('A'),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 2)), 'tunis', null, p_code)
$$;
grant execute on function pg_temp.devis(text) to anon, authenticated, service_role;
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_code(tests.id('A'), null, 'MOINS100', 'montant', 100000, 0, null, null, null, false, null) $$,
  'un code de 100 TND');

-- ---------------------------------------------------------------------
-- A. Le seuil de la livraison offerte, avant ou après le code
-- ---------------------------------------------------------------------
reset role; select tests.anonyme();
select is((pg_temp.devis(null) ->> 'frais_livraison_millimes')::bigint, 0::bigint, '378 TND d''articles : livraison offerte');
select results_eq($$ select (pg_temp.devis('MOINS100') ->> 'frais_livraison_millimes')::bigint, (pg_temp.devis('MOINS100') ->> 'total_millimes')::bigint $$,
  $$ values (0::bigint, 278000::bigint) $$, 'réglage éteint (par défaut) : le seuil se juge avant la remise, la livraison reste offerte');
select ok(pg_temp.devis('MOINS100') -> 'livraison_reprise' is null, 'et rien n''est repris');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.seuil_apres_remise', 'true');
select tests.anonyme();
select ok((pg_temp.devis('MOINS100') ->> 'frais_livraison_millimes')::bigint > 0, 'réglage allumé : 278 TND payés, sous le seuil, les frais reviennent');
select is((pg_temp.devis('MOINS100') ->> 'total_millimes')::bigint, 278000 + (pg_temp.devis('MOINS100') ->> 'frais_livraison_millimes')::bigint,
  'le total les compte');
select is(pg_temp.devis('MOINS100') -> 'livraison_reprise', 'true'::jsonb, 'le récapitulatif sait pourquoi');
select is((pg_temp.devis(null) ->> 'frais_livraison_millimes')::bigint, 0::bigint, 'sans code, rien ne change');
select lives_ok($$ select public.passer_commande(tests.id('A'), 'essai-seuil-remise-000000',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 2)),
    jsonb_build_object('nom', 'Acheteuse seuil', 'telephone', '+21622333444', 'accepte_conditions', true),
    jsonb_build_object('ligne1', '5 rue de Marseille', 'ville', 'Tunis', 'gouvernorat', 'tunis'),
    (pg_temp.devis('MOINS100') ->> 'total_millimes')::bigint, null, 'MOINS100') $$,
  'la commande passe au total annoncé');
reset role;
select is((select frais_livraison_millimes > 0 and total_millimes = sous_total_millimes - remise_millimes + frais_livraison_millimes
             from public.commandes where boutique_id = tests.id('A') and contact_nom = 'Acheteuse seuil'), true,
  'la commande garde les frais repris, et son total tombe juste');

-- ---------------------------------------------------------------------
-- B. Konnect : payé après l'annulation
-- ---------------------------------------------------------------------
update public.commandes set mode_paiement = 'konnect', statut_paiement = 'en_attente' where id = tests.id('commande_ab_a');
update public.commandes set statut = 'annulee', motif_annulation = 'essai' where id = tests.id('commande_ab_a');
insert into plateforme.paiements (boutique_id, commande_id, reference, montant_millimes, mode)
values (tests.id('A'), tests.id('commande_ab_a'), 'essai-tardif-0001', 195000, 'essai');
select tests.service();
select is(public.konnect_noter('essai-tardif-0001', 'paye', 195000, '{}'::jsonb) ->> 'statut', 'paye', 'Konnect dit payé, après l''annulation');
reset role;
select is((select statut_paiement::text from public.commandes where id = tests.id('commande_ab_a')), 'paye', 'la commande le sait (l''argent est chez la boutique)');
select alike((select commentaire from public.commande_evenements where commande_id = tests.id('commande_ab_a') order by created_at desc limit 1),
  'Paiement en ligne reçu après l''annulation : 195,000 TND à rembourser%', 'le journal dit qu''il faut rembourser');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_paiement_rembourse(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_ab_a'))) $$,
  '42501', null, 'un préparateur ne note pas le remboursement');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_paiement_rembourse(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_ab_a'))) $$,
  'la propriétaire note « Remboursement fait »');
reset role;
select is((select statut_paiement::text from public.commandes where id = tests.id('commande_ab_a')), 'rembourse', 'la commande est soldée');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_paiement_rembourse(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_ab_a'))) $$,
  'Rien à rembourser%', 'et pas deux fois');

-- ---------------------------------------------------------------------
-- C. La connexion : cinq échecs par adresse, vingt par adresse IP
-- ---------------------------------------------------------------------
reset role; select tests.service();
select is(public.connexion_attente('nadia@exemple.tn', '10.0.0.1'), 0, 'au départ : on entre');
select public.connexion_noter('nadia@exemple.tn', '10.0.0.1', false) from generate_series(1, 4);
select is(public.connexion_attente('Nadia@Exemple.tn', '10.0.0.1'), 0, 'quatre échecs : on peut encore essayer');
select public.connexion_noter('nadia@exemple.tn', '10.0.0.1', false);
select is(public.connexion_attente('nadia@exemple.tn', '10.0.0.2'), 15, 'cinq échecs : un quart d''heure, d''où qu''on vienne');
select public.connexion_noter('nadia@exemple.tn', '10.0.0.1', true);
select is(public.connexion_attente('nadia@exemple.tn', '10.0.0.1'), 0, 'une entrée réussie efface les échecs de l''adresse');
select public.connexion_noter('robot' || i || '@exemple.tn', '10.0.0.9', false) from generate_series(1, 20) i;
select is(public.connexion_attente('quelquun@exemple.tn', '10.0.0.9'), 15, 'vingt échecs depuis une même adresse IP : elle attend');
select is(public.connexion_attente('quelquun@exemple.tn', '10.0.0.8'), 0, 'une autre adresse IP, non');
reset role; select tests.anonyme();
select throws_ok($$ select public.connexion_attente('a@b.tn', null) $$, '42501', null, 'la vitrine n''y touche pas');

-- ---------------------------------------------------------------------
-- D. « Mot de passe oublié » : par adresse IP aussi
-- ---------------------------------------------------------------------
reset role; select tests.service();
select is((select count(*)::int from (select public.compte_demande_mot_de_passe('sonde' || i || '@exemple.tn', '10.1.1.1') as ok
                                         from generate_series(1, 25) i) x where x.ok), 20,
  'vingt adresses par heure depuis une même adresse IP, pas une de plus');
select is(public.compte_demande_mot_de_passe('autre@exemple.tn', '10.1.1.2'), true, 'une autre adresse IP demande normalement');

-- ---------------------------------------------------------------------
-- E. L'avoir : un vrai code, accepté sans le module, retiré avec le retour
-- ---------------------------------------------------------------------
reset role;
delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'promotions';
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', mode_paiement = 'cod', mode_livraison = 'domicile',
       sous_total_millimes = 189000, frais_livraison_millimes = 7000, total_millimes = 196000 where id = tests.id('commande_a');
create temp table l on commit drop as
  select l.id as ligne from public.commande_lignes l where l.commande_id = tests.id('commande_a') order by l.created_at limit 1;
grant select on l to authenticated;
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a')),
    jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from l), 'quantite', 1, 'remettre', true)), 'taille', null, 189000, 'avoir') $$,
  'la valise revient, 189 TND rendus en avoir');
reset role;
select ok((select p.code ~ '^AVOIR-[0-9A-F]{10}$' and p.avoir and p.type = 'montant' and p.valeur = 189000 and p.limite_utilisations is null
             and p.fin > now() + interval '360 days'
             from public.commande_remboursements r join public.codes_promo p on p.id = r.code_promo_id
            where r.commande_id = tests.id('commande_a')), 'un code AVOIR-… de 189 TND, un an');
create temp table av on commit drop as select p.code from public.codes_promo p where p.boutique_id = tests.id('A') and p.avoir;
grant select on av to anon;
select tests.anonyme();
select ok(public.vitrine_avoirs_ouverts(tests.id('A')), 'la vitrine ouvre le champ du code, sans le module Promotions');
select is(public.devis_commande(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 'tunis', null,
    (select code from av)) #>> '{code,applique}', 'true',
  'et le code s''applique');
select tests.connecte('proprio_a');
select is((public.gestion_retours_commande(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a'))) #>> '{remboursements,0,avoir,solde_millimes}'),
  '189000', 'la fiche montre le code et son solde entier');
select lives_ok($$ select public.gestion_annuler_retour(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a'))) $$,
  'le retour annulé (enregistré par erreur)');
reset role;
select is((select count(*)::int from public.codes_promo where boutique_id = tests.id('A') and avoir), 0, 'son code d''avoir part avec lui');

-- Un avoir est un solde : une petite commande en prend ce qu'il faut, le reste demeure.
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a')),
    jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from l), 'quantite', 1, 'remettre', true)), 'taille', null, 189000, 'avoir') $$,
  'de nouveau : 189 TND rendus en avoir');
reset role;
truncate av; insert into av select p.code from public.codes_promo p where p.boutique_id = tests.id('A') and p.avoir;
update public.variantes set prix_millimes = 29500 where id = tests.id('variante_a');
select tests.anonyme();
select lives_ok($$ select public.passer_commande(tests.id('A'), 'essai-avoir-partiel-000000',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
    jsonb_build_object('nom', 'Acheteuse avoir', 'telephone', '+21622555666', 'accepte_conditions', true),
    jsonb_build_object('ligne1', '5 rue de Marseille', 'ville', 'Tunis', 'gouvernorat', 'tunis'),
    (public.devis_commande(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 'tunis', null,
       (select code from av)) ->> 'total_millimes')::bigint, null, (select code from av)) $$,
  'une commande de 29,500 TND payée par l''avoir');
reset role;
select is((select remise_millimes from public.commandes where boutique_id = tests.id('A') and contact_nom = 'Acheteuse avoir'), 29500::bigint,
  'elle en prend 29,500 TND, pas les 189');
select tests.connecte('proprio_a');
select is((public.gestion_retours_commande(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a'))) #>> '{remboursements,0,avoir,solde_millimes}'),
  '159500', 'il reste 159,500 TND sur l''avoir');
select tests.anonyme();
select ok(public.vitrine_avoirs_ouverts(tests.id('A')), 'le champ du code reste ouvert tant qu''il en reste');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_annuler_retour(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a'))) $$,
  '%déjà servi%', 'un avoir qui a servi : le retour ne s''annule plus');

select * from finish();
rollback;
