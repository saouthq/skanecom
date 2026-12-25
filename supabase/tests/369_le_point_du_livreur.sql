-- =====================================================================
-- 369 · Le point du livreur, redit après le geste (alpha, Mourad R4 ;
--       …_le_point_du_livreur_redit) : ce qu'il doit remettre pour ces colis
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
grant execute on function tests.num(text) to authenticated;
update public.commandes set sous_total_millimes = 550100, frais_livraison_millimes = 7000, total_millimes = 557100 where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
-- Deux colis en route : l'un payé au livreur, l'autre déjà payé en ligne.
update public.commandes set statut = 'confirmee' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
update public.commandes set statut = 'expediee' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
update public.commandes set mode_paiement = 'konnect', statut_paiement = 'paye' where id = tests.id('commande_ab_a');
create temp table du as select total_millimes as n from public.commandes where id = tests.id('commande_a'); grant all on du to authenticated;
create temp table lot (r jsonb); grant all on lot to authenticated;

select tests.connecte('prepa_a');
insert into lot select public.gestion_livrer_lot(tests.id('A'), array[tests.num('commande_a'), tests.num('commande_ab_a')]);
select is((select jsonb_array_length(r -> 'faites') from lot), 2, 'les deux colis sont livrés');
select ok((select n > 0 from du), '(la première se paie)');
select is((select (r ->> 'a_recevoir_millimes')::bigint from lot), (select n from du), 'il doit la première, pas celle payée en ligne');
select tests.connecte('proprio_a');
select is((select sum((t ->> 'total_millimes')::bigint) from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir') t)::bigint, (select n from du), 'la même somme qu''aux encaissements');
select is(public.gestion_livrer_lot(tests.id('A'), array[tests.num('commande_a')]) ->> 'a_recevoir_millimes', '0', 'déjà livrée : rien de plus');

select * from finish();
rollback;
