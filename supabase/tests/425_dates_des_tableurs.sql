-- =====================================================================
-- 425 · Dans les tableurs, chaque montant qui change un mois a sa date
--       (Mourad N098)
-- =====================================================================
begin;
\ir outils.psql

select plan(15);

create function pg_temp.commande(p_nom text, p_total bigint, p_mode text, p_regle bigint default 0) returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, statut_paiement, mode_paiement, reglement_moyen, reglement_delai,
                                sous_total_millimes, total_millimes, regle_millimes, transporteur, created_at, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Walid', '+21620000001', '1 rue de Rome', 'Sfax', 'sfax', 'livree', 'paye', p_mode::public.mode_paiement, case when p_mode = 'echeance' then 'traite' end, case when p_mode = 'echeance' then 30 end,
          p_total, p_total, p_regle, 'Slah', '2026-01-02 10:00+01', '2026-01-04 10:00+01', '2026-01-04 10:00+01');
  insert into public.commande_lignes (id, boutique_id, commande_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes) values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), 'Câble', p_total / 2, 2, p_total) $$;
create function pg_temp.rend(p_nom text, p_le timestamptz, p_montant bigint, p_mode text) returns void language sql as $$
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, deduit_millimes, mode, created_at) values (tests.id('A'), tests.id(p_nom), p_montant, case when p_mode = 'deduit' then p_montant else 0 end, p_mode, p_le) $$;

-- La commande de Walid (KHE-2027-00009) : 398,000 déduits de ce qu'il devait, le 18 janvier.
select pg_temp.commande('walid', 3788000, 'echeance'), pg_temp.commande('deux', 200000, 'cod'), pg_temp.commande('simple', 100000, 'cod');
select pg_temp.rend('walid', '2026-01-18 10:20+01', 398000, 'deduit');
-- Rendue en deux fois, d'un mois à l'autre.
select pg_temp.rend('deux', '2026-01-28 10:00+01', 80000, 'especes'), pg_temp.rend('deux', '2026-02-02 10:00+01', 20000, 'virement');
insert into public.reglements (id, boutique_id, client_id, moyen, montant_millimes, recu_le, numeros, a_encaisser_le) values
  (tests.nouvel_id('r1'), tests.id('A'), tests.id('fiche_client_a'), 'virement', 1000000, '2026-01-20', array[(select numero from public.commandes where id = tests.id('walid'))], null),
  (tests.nouvel_id('r2'), tests.id('A'), tests.id('fiche_client_a'), 'virement', 500000, '2026-02-10', array[(select numero from public.commandes where id = tests.id('walid'))], null);
insert into public.reglement_commandes (boutique_id, reglement_id, commande_id, montant_millimes) values (tests.id('A'), tests.id('r1'), tests.id('walid'), 1000000), (tests.id('A'), tests.id('r2'), tests.id('walid'), 500000);
update public.reglements set annule_le = now(), annule_motif = 'erreur' where id = tests.id('r2');
insert into public.commande_retours (boutique_id, commande_id, ligne_id, quantite, remis_en_stock, raison, created_at) values (tests.id('A'), tests.id('deux'), tests.id('deux_l'), 1, false, 'defaut', '2026-01-28 10:00+01');

create function tests.n(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
grant execute on function tests.n(text) to authenticated;
select tests.connecte('proprio_a');
create temporary table c as select x ->> 'numero' as numero, x from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x;
create function pg_temp.c(p_nom text, p_cle text) returns text language sql as $$ select x ->> p_cle from c where numero = tests.n(p_nom) $$;
select is(pg_temp.c('walid', 'deduit') || ' ' || (pg_temp.c('walid', 'deduit_le')::timestamptz at time zone 'Africa/Tunis')::date, '398000 2026-01-18', '398,000 déduits, le 18 janvier : le comptable sait dans quel mois');
select is(pg_temp.c('walid', 'rendu_le'), null, '… et rien n''est sorti : « Rendu le » reste vide');
select is(pg_temp.c('walid', 'regle_le'), '2026-01-20', 'réglé le 20 janvier ; le règlement annulé ne compte pas');
select is((pg_temp.c('deux', 'rendu_le')::timestamptz at time zone 'Africa/Tunis')::date, '2026-02-02'::date, 'rendue en deux fois : la dernière date');
select is((select string_agg(d ->> 'quoi' || ' ' || (d ->> 'montant') || ' ' || ((d ->> 'le')::timestamptz at time zone 'Africa/Tunis')::date, ' ; ' order by d ->> 'le') from jsonb_array_elements((select x -> 'rendus' from c where numero = tests.n('deux'))) d),
  'rendu 80000 2026-01-28 ; rendu 20000 2026-02-02', '… et chaque part, avec son jour');
select is(pg_temp.c('walid', 'rendus'), null, 'en une fois : la date suffit');
select is(pg_temp.c('simple', 'deduit_le') || pg_temp.c('simple', 'regle_le'), null, 'rien de rendu, rien de déduit : rien');

create temporary table a as select x from jsonb_array_elements(public.gestion_export(tests.id('A'), 'articles')) x;
select is((select ((x ->> 'livree_le')::timestamptz at time zone 'Africa/Tunis')::date from a where x ->> 'numero' = tests.n('deux')), '2026-01-04'::date, 'un article vendu dit le jour où il compte');
select is((select ((x ->> 'rendues_le')::timestamptz at time zone 'Africa/Tunis')::date from a where x ->> 'numero' = tests.n('deux')), '2026-01-28'::date, '… et celui où il est revenu');

-- Un versement complété plus tard, avec ses autres frais, puis soldé.
select public.gestion_enregistrer_versement(tests.id('A'), 'Slah', array[tests.n('deux'), tests.n('simple')], 200000, '2026-01-10', null, null, 5000, 8000, 'Retour d''un colis refusé');
reset role;
create temporary table v as select id from public.versements where boutique_id = tests.id('A');
grant select on v to authenticated;
select tests.connecte('proprio_a');
create function pg_temp.v(p_cle text) returns text language sql as $$ select x ->> p_cle from jsonb_array_elements(public.gestion_export(tests.id('A'), 'versements')) x $$;
select is(concat_ws(' ', pg_temp.v('attendu'), pg_temp.v('recu'), pg_temp.v('frais'), pg_temp.v('autres_frais'), pg_temp.v('autres_frais_raison'), pg_temp.v('ecart')), '300000 200000 18000 8000 Retour d''un colis refusé -82000', 'les autres frais se lisent à part, avec leur raison');
select is(pg_temp.v('complements'), null, 'rien d''ajouté encore');
select public.gestion_completer_versement(tests.id('A'), (select id from v), 40000, '2026-02-08');
select is(pg_temp.v('complements')::jsonb, '[{"le": "2026-02-08", "montant": 40000}]'::jsonb, '40,000 arrivés en février se disent en février');
select is(pg_temp.v('recu'), '240000', '… dans un reçu qui les compte');
select public.gestion_solder_versement(tests.id('A'), (select id from v));
select is((pg_temp.v('solde_le')::timestamptz at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date, 'ce qu''on n''attend plus : depuis quand');
reset role;
select is(has_function_privilege('authenticated', 'private.mouvements_rendus(uuid)', 'execute'), false, 'la source ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
