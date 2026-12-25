-- =====================================================================
-- 319 · Le mois en argent, et le livré compté le jour de la remise (S029, S035)
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

-- Passée il y a p_passee jours, remise il y a p_remise jours (null : à l'instant) ; 8 dinars de livraison.
create function pg_temp.vente(p_nom text, p_articles bigint, p_cout bigint, p_passee integer, p_remise integer default null, p_transporteur text default 'Slah')
returns void language plpgsql as $$
declare v_ligne uuid;
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                mode_paiement, mode_livraison, transporteur, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, livree_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'livree',
          'cod', 'domicile', p_transporteur, p_articles, 8000, p_articles + 8000, now() - make_interval(days => p_passee), now() - make_interval(days => coalesce(p_remise, 0)));
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', p_articles, 1, p_articles) returning id into v_ligne;
  delete from public.couts_lignes where ligne_id = v_ligne;
  insert into public.couts_lignes (boutique_id, ligne_id, cout_unitaire_millimes) select tests.id('A'), v_ligne, p_cout where p_cout is not null;
end $$;
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 1000, 'reception', 'Pour le jeu d''essai');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
-- Aucune TVA, pour commencer : les chiffres de Slim.
delete from public.reglages where boutique_id = tests.id('A') and cle like 'tva.%';

create temp table avant as select null::integer as recues;
grant select, update on avant to authenticated;
create function pg_temp.b() returns jsonb language sql as $$ select public.gestion_bilan_mois(tests.id('A')) $$;
create function pg_temp.t(p_jours integer) returns jsonb language sql as $$ select public.gestion_tableau_de_bord(tests.id('A'), p_jours) $$;

reset role; select tests.anonyme();
select throws_ok($$ select pg_temp.b() $$, '42501', null, 'un visiteur ne lit pas le mois');
reset role; select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.b() $$, '42501', null, 'la préparation non plus');
reset role; select tests.connecte('proprio_a');
update avant set recues = (pg_temp.t(7) -> 'courante' ->> 'recues')::int;

-- Passée il y a vingt jours, remise à l'instant : elle est de cette semaine, et de ce mois.
reset role;
select pg_temp.vente('v1', 100000, 60000, 20), pg_temp.vente('v2', 50000, 20000, 1), pg_temp.vente('v3', 30000, null, 0, null, 'Autre');
select tests.connecte('proprio_a');
select is((pg_temp.t(7) -> 'remis' -> 'courante' ->> 'montant_millimes')::bigint, 204000::bigint, 'cette semaine : ce qui a été remis, même commandé avant');
select is((pg_temp.t(7) -> 'remis' -> 'courante' ->> 'nombre')::int, 3, '… trois commandes');
select is((pg_temp.t(7) -> 'argent' ->> 'livre_millimes')::bigint, 204000::bigint, 'et sa ventilation part du même chiffre');
select is((pg_temp.t(7) -> 'courante' ->> 'recues')::int - (select coalesce(recues, 0) from avant), 2, 'les commandes reçues, elles, se comptent toujours à leur date');
select is((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date) -> 'remis' ->> 'montant_millimes')::bigint, 204000::bigint,
  'une période précise compte le livré de la même façon');

select results_eq($$ select (pg_temp.b() ->> 'ventes_millimes')::bigint, (pg_temp.b() ->> 'livraison_millimes')::bigint, (pg_temp.b() ->> 'livre_millimes')::bigint, (pg_temp.b() ->> 'achats_millimes')::bigint $$,
  $$ values (180000::bigint, 24000::bigint, 204000::bigint, 80000::bigint) $$, 'le mois : les ventes, les livraisons, leur somme, les achats');
select is((pg_temp.b() ->> 'ventes_couvertes_millimes')::bigint, 150000::bigint, 'une vente sans prix d''achat connu : dit');
select is((pg_temp.b() -> 'livreurs') - 'manque_millimes' - 'perdu_millimes', '{"versements": 0, "colis": 0, "sans_frais": 0, "garde_millimes": 0, "a_verser": 3, "sans_tarif": 3, "a_venir_millimes": 0, "sans_encaisser": 0}'::jsonb, 'aucun versement : rien de gardé, trois colis pas encore reversés, et leur tarif n''est pas connu');
select lives_ok($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Slah', array(select numero from public.commandes where id = tests.id('v1')), 91000,
                                                               (now() at time zone 'Africa/Tunis')::date, null, null, 7000) $$, 'il garde 7, il rend 91 sur 108');
select results_eq($$ select (l ->> 'garde_millimes')::bigint, (l ->> 'manque_millimes')::bigint, (l ->> 'a_verser')::int, (l ->> 'sans_tarif')::int, (l ->> 'a_venir_millimes')::bigint from (select pg_temp.b() -> 'livreurs' as l) x $$,
  $$ values (7000::bigint, 10000::bigint, 2, 1, 7000::bigint) $$, 'ses 7 comptent avec son versement ; ceux du second colis, pas encore reversé, sont annoncés à part ; et il en doit 10');
select is((pg_temp.b() ->> 'reste_millimes')::bigint, 117000::bigint, 'il reste : 204 livrés, moins 80 d''achats, moins les 7 du versement');
select lives_ok($$ select public.gestion_solder_versement(tests.id('A'), (public.gestion_encaissements(tests.id('A')) -> 'versements' -> 0 ->> 'id')::uuid) $$, 'les 10 ne viendront plus');
select is((pg_temp.b() ->> 'reste_millimes')::bigint, 107000::bigint, 'perdus, ils sortent du mois');

reset role; select tests.connecte('lecture_a');
select is(pg_temp.b() -> 'achats_millimes', 'null'::jsonb, 'la lecture ne voit pas les prix d''achat');
select is((pg_temp.b() ->> 'reste_millimes')::bigint, 187000::bigint, '… et son reste ne les déduit pas : il ne les trahit pas');

select * from finish();
rollback;
