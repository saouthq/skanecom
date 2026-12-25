-- =====================================================================
-- 375 · Le taux de refus porte sur les mêmes colis des deux côtés
--       (console, N103)
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

-- Vingt jours calmes : seules comptent les commandes d'ici.
update public.commandes set created_at = created_at - interval '400 days', livree_at = livree_at - interval '400 days', cloturee_at = cloturee_at - interval '400 days'
 where boutique_id = tests.id('A');
alter table public.commandes disable trigger user;
update public.commandes set updated_at = now() - interval '400 days' where boutique_id = tests.id('A');
create function pg_temp.pose(p_statut text, p_n integer, p_place boolean default false, p_echange uuid default null) returns void language sql as $$
  insert into public.commandes (id, boutique_id, numero, origine, canal, contact_nom, contact_telephone, mode_livraison, livraison_gouvernorat, sur_place,
                                sous_total_millimes, total_millimes, statut, created_at, confirmee_at, livree_at, cloturee_at, echange_de, refus_origine)
  select gen_random_uuid(), tests.id('A'), 'T375-' || p_statut || p_place::text || (p_echange is not null)::text || g, 'manuelle', case when p_place then 'magasin' else 'telephone' end,
         'Cliente ' || g, '+21620000001', 'retrait', null, p_place, 50000, 50000, p_statut::public.statut_commande, now() - interval '3 days', now() - interval '3 days',
         case when p_statut = 'livree' then now() - interval '1 day' end, now() - interval '1 day', p_echange,
         case when p_statut = 'refusee' then (enum_range(null::public.origine_refus))[1] end
    from generate_series(1, p_n) g
$$;
select pg_temp.pose('livree', 4), pg_temp.pose('refusee', 2), pg_temp.pose('livree', 10, true), pg_temp.pose('livree', 3, false, tests.id('commande_a')), pg_temp.pose('refusee', 1, false, tests.id('commande_a'));
create function pg_temp.console() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.console_tableau(tests.id('admin_plateforme'), 30) -> 'boutiques') x where (x ->> 'id')::uuid = tests.id('A')
$$;
create function pg_temp.sante() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.console_sante(tests.id('admin_plateforme'))) x where (x ->> 'id')::uuid = tests.id('A')
$$;

select tests.service();
select is((pg_temp.console() ->> 'livres_colis')::int, 4, 'quatre colis livrés : ni les dix ventes au comptoir, ni les trois échanges');
select is((pg_temp.console() ->> 'refusees')::int, 2, 'deux refusés, sans l''échange refusé');
select is((pg_temp.console() ->> 'livrees')::int, 14, 'les ventes livrées, comptoir compris, sans les échanges');
select is((pg_temp.console() ->> 'recues')::int, 16, 'reçues : un échange n''est pas une vente de plus');
select is((pg_temp.sante() ->> 'livrees_30j')::int, 4, 'l''alerte « un refus sur quatre » compte les mêmes colis');
select is((pg_temp.sante() ->> 'refusees_30j')::int, 2, 'et les mêmes refus');
reset role; select tests.connecte('proprio_a');
select is((public.gestion_tableau_de_bord(tests.id('A'), 30) #>> '{courante,taux_refus}')::numeric, 0.333, 'le tableau de bord de la boutique : deux sur six, comme la console');

select * from finish();
rollback;
