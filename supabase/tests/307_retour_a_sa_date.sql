-- =====================================================================
-- 307 · Un retour compte le mois où il est fait (…_retour_a_sa_date) : la marge, le livré ;
--       et une remise accordée baisse la vente. Pièce : 100 TND, achetée 40.
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p307'), tests.id('A'), 'piece-307', 'Pièce', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('v307'), tests.id('A'), tests.id('p307'), 'P-307', '{}', 100000, 50);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('v307'), 40000);

-- Le 15 du mois, il y a n mois, à midi heure de Tunis (0 : maintenant).
create function pg_temp.le(p_mois integer) returns timestamptz language sql stable as $$
  select case when p_mois = 0 then now() else (date_trunc('month', now() at time zone 'Africa/Tunis') - make_interval(months => p_mois) + interval '14 days 12 hours') at time zone 'Africa/Tunis' end $$;
create function pg_temp.vend(p_nom text, p_quantite integer, p_mois integer, p_remise bigint default 0) returns void language sql security definer as $$
  insert into public.commandes (id, boutique_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                sous_total_millimes, remise_millimes, frais_livraison_millimes, total_millimes, created_at, livree_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), 'Karim', '+21620777666', '1 rue de Rome', 'Tunis', 'tunis', 'livree',
          100000 * p_quantite, p_remise, 7000, 100000 * p_quantite - p_remise + 7000, pg_temp.le(p_mois) - interval '2 days', pg_temp.le(p_mois));
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id('l-' || p_nom), tests.id('A'), tests.id(p_nom), tests.id('v307'), 'Pièce', 100000, p_quantite, 100000 * p_quantite);
$$;
-- « ventes / coût / commandes » d'un mois, et le livré du même mois.
create function pg_temp.mois(p_mois integer) returns text language sql stable as $$
  select (m ->> 'ventes')::bigint / 1000 || ' / ' || (m ->> 'cout')::bigint / 1000 || ' / ' || (m ->> 'commandes')
    from (select public.gestion_marges(tests.id('A')) -> 'mois' -> (11 - p_mois) as m) x $$;
create function pg_temp.livre(p_mois integer) returns bigint language sql stable security definer as $$
  select private.livre_du_mois(tests.id('A'), (pg_temp.le(p_mois) at time zone 'Africa/Tunis')::date - extract(day from pg_temp.le(p_mois) at time zone 'Africa/Tunis')::integer + 1) / 1000 $$;
create function pg_temp.rend(p_nom text, p_montant bigint, p_remettre boolean default true) returns void language sql as $$
  select public.gestion_retour_client(tests.id('A'), (select numero from public.commandes where id = tests.id(p_nom)),
    jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l-' || p_nom), 'quantite', 1, 'remettre', p_remettre)), 'defaut', null, p_montant, 'especes') $$;

select pg_temp.vend('dec', 2, 1);

select tests.connecte('proprio_a');
select is(pg_temp.mois(1), '200 / 80 / 1', 'le mois dernier : deux pièces vendues');
select is(pg_temp.livre(1), 207::bigint, 'livré : 207, livraison comprise');
select is(pg_temp.mois(0), '0 / 0 / 0', 'ce mois-ci : rien');

-- ---------------------------------------------------------------------
-- Une pièce revient ce mois-ci
-- ---------------------------------------------------------------------
select pg_temp.rend('dec', 100000);
select is(pg_temp.mois(1), '200 / 80 / 1', 'une pièce rapportée ce mois-ci : la marge du mois dernier ne bouge pas');
select is(pg_temp.livre(1), 207::bigint, 'ni son livré');
select is(pg_temp.mois(0), '-100 / -40 / 0', 'le retour compte ce mois-ci : 100 rendus, 40 revenus au stock');
select is(pg_temp.livre(0), -100::bigint, 'le livré de ce mois-ci aussi');
select is((public.gestion_objectif(tests.id('A')) ->> 'projection')::bigint, 0::bigint, 'un mois qui commence par un retour : la projection ne passe pas sous zéro');
select is((public.gestion_objectif(tests.id('A')) ->> 'mois_dernier')::bigint, 207000::bigint, 'le mois dernier, au même chiffre que sur les marges');

-- L'autre pièce, abîmée, et la livraison avec : 107.
select pg_temp.rend('dec', 107000, false);
select is(pg_temp.mois(0), '-200 / -40 / 0', 'les frais de livraison rendus ne sont pas des ventes en moins, et une pièce perdue reste payée');
select is(pg_temp.livre(0), -207::bigint, 'le livré, lui, les compte');

-- ---------------------------------------------------------------------
-- Une remise accordée baisse la vente
-- ---------------------------------------------------------------------
reset role; select pg_temp.vend('promo', 1, 2, 25000); select numero as promo from public.commandes where id = tests.id('promo') \gset
select tests.connecte('proprio_a');
select is(pg_temp.mois(2), '75 / 40 / 1', '25 % de remise : la pièce est vendue 75, pas 100');
select is(public.gestion_marge_commande(tests.id('A'), :'promo') ->> 'marge', '35000', 'la carte « Marge » de la commande dit pareil : 75 − 40');
select is((select (p ->> 'ventes')::bigint from jsonb_array_elements(public.gestion_marges(tests.id('A')) -> 'produits') p where p ->> 'produit' = 'Pièce'), 75000::bigint,
  'et « Ce qui rapporte le plus » aussi (les deux autres pièces sont revenues)');
select pg_temp.rend('promo', 75000);
select is(pg_temp.mois(2), '75 / 40 / 1', 'rapportée : son mois ne bouge pas');
select is(pg_temp.mois(0), '-275 / -80 / 0', 'et ce mois-ci en rend 75 de plus, pas 100');

-- ---------------------------------------------------------------------
-- Les bords : un remboursement d'avant le journal, une vente de plus d'un an
-- ---------------------------------------------------------------------
reset role; select pg_temp.vend('ancien', 1, 3); update public.commandes set rembourse_millimes = 30000 where id = tests.id('ancien');
select pg_temp.vend('an', 1, 14);
select tests.connecte('proprio_a');
select is(pg_temp.mois(3), '70 / 40 / 1', 'un remboursement sans date reste au mois de la vente');
select is(pg_temp.livre(3), 77::bigint, 'le livré aussi');
select pg_temp.rend('an', 100000);
select is(pg_temp.mois(0), '-375 / -120 / 0', 'une vente de plus d''un an, rapportée ce mois-ci, compte ce mois-ci');
reset role;
select ok(not has_function_privilege('authenticated', 'private.marges_mois(uuid, date)', 'execute'), 'le calcul n''est pas ouvert à tous : seule la page des marges l''appelle');

select * from finish();
rollback;
