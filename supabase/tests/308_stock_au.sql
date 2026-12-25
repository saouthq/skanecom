-- =====================================================================
-- 308 · Le stock à une date (…_stock_au) : les pièces du commerçant au soir d'un jour
--       passé, à vendre, promises, en livraison, et leur prix d'achat de ce jour-là.
-- =====================================================================
begin;
\ir outils.psql

select plan(24);
select tests.cree_utilisateur('compta_a');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');

-- Une boutique neuve pour ce test : seulement nos pièces.
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 0 where boutique_id = tests.id('A') and stock <> 0;
delete from public.stock_mouvements where boutique_id = tests.id('A');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true'), (tests.id('A'), 'equipe.comptable_achats', 'true');
insert into public.categories (id, boutique_id, slug, nom_fr) values (tests.nouvel_id('rayon'), tests.id('A'), 'rayon-308', 'Visserie');
insert into public.produits (id, boutique_id, slug, nom_fr, publie, categorie_id) values (tests.nouvel_id('p308'), tests.id('A'), 'vis-308', 'Vis', true, tests.id('rayon'));
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('vis'), tests.id('A'), tests.id('p308'), 'VIS', '{}', 10000, 0),
  (tests.nouvel_id('ecrou'), tests.id('A'), tests.id('p308'), 'ECROU', '{"t": "M6"}', 5000, 0);
delete from public.stock_mouvements where boutique_id = tests.id('A');

-- Le journal, raconté jour par jour (le stock à vendre suit : la somme des mouvements).
create function pg_temp.j(p_jours integer) returns timestamptz language sql stable as $$ select ((now() at time zone 'Africa/Tunis')::date - p_jours + time '12:00') at time zone 'Africa/Tunis' $$;
create function pg_temp.d(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function pg_temp.bouge(p_piece text, p_delta integer, p_motif text, p_jours integer, p_commande text default null) returns void language plpgsql security definer as $$
begin
  update public.variantes set stock = stock + p_delta where id = tests.id(p_piece);
  insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, created_at)
  select tests.id('A'), v.id, p_delta, v.stock, p_motif::public.motif_mouvement_stock, case when p_commande is not null then tests.id(p_commande) end, pg_temp.j(p_jours) from public.variantes v where v.id = tests.id(p_piece);
end $$;
create function pg_temp.commande(p_nom text, p_statut text, p_cree integer, p_partie integer default null, p_livree integer default null, p_close integer default null) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, numero, cle_idempotence, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, sous_total_millimes, total_millimes, created_at, expediee_at, livree_at, cloturee_at, refus_origine)
  values (tests.nouvel_id(p_nom), tests.id('A'), 'T308-' || p_nom, 'cle-308-' || p_nom, 'Karim', '+21620777666', '1 rue', 'Tunis', 'tunis', p_statut::public.statut_commande, 10000, 10000,
          pg_temp.j(p_cree), pg_temp.j(p_partie), pg_temp.j(p_livree), pg_temp.j(coalesce(p_livree, p_close)), case when p_statut = 'refusee' then 'client'::public.origine_refus end);
end $$;
create function pg_temp.indice(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql; return null; exception when others then get stacked diagnostics v = pg_exception_hint; return v; end $$;
create function pg_temp.stock(p_jours integer) returns text language sql stable as $$
  select (s ->> 'a_vendre') || ' + ' || (s ->> 'promises') || ' + ' || (s ->> 'en_livraison') || ' = ' || (s ->> 'pieces') || ' : ' || coalesce((s ->> 'valeur_achat')::bigint / 1000, -1)
    from (select public.gestion_stock_au(tests.id('A'), pg_temp.d(p_jours)) as s) x $$;

select pg_temp.bouge('vis', 100, 'reception', 40);
-- Une vente passée il y a 20 jours, partie il y a 15, livrée il y a 10 ; une autre jamais partie ;
-- une troisième refusée il y a 5 jours, pièce revenue ; et des écrous arrivés avant-hier.
select pg_temp.commande('livree', 'livree', 20, 15, 10); select pg_temp.bouge('vis', -3, 'vente', 20, 'livree');
select pg_temp.commande('attend', 'confirmee', 12); select pg_temp.bouge('vis', -2, 'vente', 12, 'attend');
select pg_temp.commande('refus', 'refusee', 18, 14, null, 5); select pg_temp.bouge('vis', -4, 'vente', 18, 'refus'); select pg_temp.bouge('vis', 4, 'retour_refus', 5, 'refus');
select pg_temp.bouge('ecrou', 50, 'reception', 2);

-- Le prix d'achat : 4 à l'arrivage d'il y a 40 jours ; 6 depuis hier.
insert into public.arrivages (id, boutique_id, nom, date_prevue, statut, recu_le) values (tests.nouvel_id('arr'), tests.id('A'), 'Arrivage', pg_temp.d(40), 'recu', pg_temp.j(40));
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('arr'), tests.id('vis'), 100);
insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('arr'), tests.id('vis'), 4000);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('vis'), 6000)
  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes;

select tests.connecte('compta_a');
select is(pg_temp.stock(41), '0 + 0 + 0 = 0 : 0', 'avant le premier arrivage : rien');
select is(pg_temp.stock(40), '100 + 0 + 0 = 100 : 400', 'le soir de l''arrivage : 100 vis à 4');
select is(pg_temp.stock(20), '97 + 3 + 0 = 100 : 400', 'trois vendues, pas encore parties : toujours sur l''étagère');
select is(pg_temp.stock(16), '93 + 7 + 0 = 100 : 400', 'quatre de plus');
select is(pg_temp.stock(14), '93 + 0 + 7 = 100 : 400', 'parties avec le livreur : payées à la livraison, elles sont encore au commerçant');
select is(pg_temp.stock(10), '91 + 2 + 4 = 97 : 388', 'trois livrées : elles ne sont plus à lui');
select is(pg_temp.stock(5), '95 + 2 + 0 = 97 : 388', 'le colis refusé est revenu au stock');
select is(pg_temp.stock(0), '145 + 2 + 0 = 147 : 582', 'aujourd''hui : le prix d''achat d''aujourd''hui, et les écrous sans prix');
select is((public.gestion_stock_au(tests.id('A'), pg_temp.d(0)) ->> 'sans_prix')::int, 1, 'une version sans prix d''achat : dite');
select is((public.gestion_stock_au(tests.id('A'), pg_temp.d(5)) ->> 'prix_actuel')::int, 0, 'le prix de ce jour-là vient de l''arrivage');
select is(public.gestion_stock_au(tests.id('A'), pg_temp.d(5)) #>> '{rayons,0,nom}', 'Visserie', 'rayon par rayon');
select is((public.gestion_stock_au(tests.id('A'), pg_temp.d(5)) ->> 'valeur_vente')::bigint, 970000::bigint, 'et au prix de vente');
select is((public.gestion_stock_au(tests.id('A'), pg_temp.d(5)) ->> 'depuis')::date, pg_temp.d(40), 'le premier jour du journal');

-- Un colis perdu n'est plus une pièce du commerçant.
reset role;
select pg_temp.commande('perdu', 'expediee', 9, 8); select pg_temp.bouge('vis', -1, 'vente', 9, 'perdu');
update public.commandes set colis_perdu_le = pg_temp.j(3) where id = tests.id('perdu');
select tests.connecte('compta_a');
select is(pg_temp.stock(4), '94 + 2 + 1 = 97 : 388', 'avant d''être déclaré perdu, il compte');
select is(pg_temp.stock(3), '94 + 2 + 0 = 96 : 384', 'perdu : il ne compte plus');

-- Le détail : la somme de ses lignes est celle de l'écran, et l'export se trace.
select is((select sum((l ->> 'valeur_achat')::bigint)::bigint from jsonb_array_elements(public.gestion_export_stock_au(tests.id('A'), pg_temp.d(3))) l), 384000::bigint, 'le fichier et l''écran disent le même total');
select is(jsonb_array_length(public.gestion_export_stock_au(tests.id('A'), pg_temp.d(3))), 1, 'une ligne par version qu''il restait');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'export.stock_au'), 2, 'chaque export est au journal');

-- Qui, et quand.
select tests.connecte('compta_a');
select is(pg_temp.indice($$ select public.gestion_stock_au(tests.id('A'), pg_temp.d(-1)) $$), 'date', 'demain n''est pas un jour passé');
reset role; select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_stock_au(tests.id('A'), pg_temp.d(0)) $$, '42501', null, 'la préparation ne lit pas la valeur du stock');
select throws_ok($$ select public.gestion_export_stock_au(tests.id('A'), pg_temp.d(0)) $$, '42501', null, 'ni son détail');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_stock_au(tests.id('A'), pg_temp.d(0)) $$, '42501', null, 'ni une autre boutique');

-- Le suivi des achats coupé : les pièces, et aucun prix d'achat.
reset role; update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'achats.suivi';
select tests.connecte('proprio_a');
select is(public.gestion_stock_au(tests.id('A'), pg_temp.d(3)) -> 'valeur_achat', 'null'::jsonb, 'achats coupés : pas de valeur d''achat');
select ok(not (public.gestion_export_stock_au(tests.id('A'), pg_temp.d(3)) -> 0) ? 'achat', 'ni dans le fichier');
reset role;

select * from finish();
rollback;
