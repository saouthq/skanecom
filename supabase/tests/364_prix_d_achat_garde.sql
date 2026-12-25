-- =====================================================================
-- 364 · Le prix d'achat garde son histoire : l'inventaire d'un jour passé ne
--       bouge plus, et on sait d'où vient le prix d'aujourd'hui (alpha, Mourad
--       N085 ; …_prix_d_achat_garde)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);
create function tests.v(p_sku text) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.variantes where boutique_id = tests.id('A') and sku = p_sku $$;
create function tests.jour(p integer default 0) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date + p $$;
create function tests.histoire(p_sku text) returns text language sql stable security definer set search_path = '' as $$
  select string_agg(coalesce(h.prix_avant::text, '-') || ' > ' || coalesce(h.prix_apres::text, '-') || ' ' || h.provenance, ' | ' order by h.created_at)
    from public.couts_historique h where h.variante_id = tests.v(p_sku) $$;
-- Tout ce qui est inscrit jusqu'ici a eu lieu il y a p jours.
create function tests.recule(p integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.couts_historique set created_at = created_at - make_interval(days => p) where boutique_id = tests.id('A');
  update public.couts_variantes set updated_at = updated_at - make_interval(days => p) where boutique_id = tests.id('A');
  update public.stock_mouvements set created_at = created_at - make_interval(days => p) where boutique_id = tests.id('A');
  update public.arrivages set recu_le = recu_le - make_interval(days => p) where boutique_id = tests.id('A') and recu_le is not null;
end $$;
create function tests.valeur(p_jour integer) returns bigint language sql stable as $$ select (public.gestion_stock_au(tests.id('A'), tests.jour(p_jour)) ->> 'valeur_achat')::bigint $$;
create function tests.arrive(p_nom text, p_pieces integer, p_prix bigint) returns void language plpgsql as $$
declare v_a uuid;
begin
  v_a := public.gestion_enregistrer_arrivage(tests.id('A'), null, p_nom, tests.jour(), jsonb_build_array(jsonb_build_object('variante_id', tests.v('ICTA'), 'quantite', p_pieces))) ->> 'id';
  perform public.gestion_arrivage_achats(tests.id('A'), v_a, null, jsonb_build_array(jsonb_build_object('variante_id', tests.v('ICTA'), 'prix_achat', p_prix)));
  perform public.gestion_recevoir_arrivage(tests.id('A'), v_a, jsonb_build_array(jsonb_build_object('variante_id', tests.v('ICTA'), 'quantite', p_pieces)));
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 0 where boutique_id = tests.id('A') and stock <> 0;
delete from public.stock_mouvements where boutique_id = tests.id('A');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('icta'), tests.id('A'), tests.id('produit_a'), 'ICTA', '{"couleur": "Grise"}', 62000, 0),
  (tests.nouvel_id('autre'), tests.id('A'), tests.id('produit_a'), 'AUTRE', '{"couleur": "Bleue"}', 62000, 0);
delete from public.stock_mouvements where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- 1. La gaine de Mourad : 10 à 43, puis 45 à 41,200 ; fin d'année ; puis un arrivage
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.v('ICTA'), 'quantite', 10)), 'Départ');
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('ICTA'), 43000);
select is(tests.histoire('ICTA'), '- > 43000 saisie', 'un prix saisi : au journal');
reset role; select tests.recule(5); select tests.connecte('proprio_a');
select tests.arrive('Décembre', 45, 41200);
select is(tests.histoire('ICTA'), '- > 43000 saisie | 43000 > 41527 arrivage', 'l''arrivage fait la moyenne : (10 × 43 + 45 × 41,2) / 55');
select is(tests.valeur(0), 55 * 41527::bigint, 'le stock, à la moyenne, comme la marge');
reset role; select tests.recule(5); select tests.connecte('proprio_a');
select is(tests.valeur(-5), 55 * 41527::bigint, 'le soir de l''arrivage');
select is(tests.valeur(-6), 10 * 43000::bigint, 'la veille : l''ancien prix');
select tests.arrive('Janvier', 100, 39000);
select is(tests.valeur(-5), 55 * 41527::bigint, 'un arrivage plus tard : l''inventaire de ce soir-là n''a pas bougé (il passait à 41,200)');
select is(tests.valeur(0), 155 * 39897::bigint, 'aujourd''hui : la nouvelle moyenne');
select is((public.gestion_stock_au(tests.id('A'), tests.jour(-5)) ->> 'prix_actuel')::integer, 0, 'et ce n''est pas « le prix d''aujourd''hui, faute de mieux »');
select is((select sum((l ->> 'valeur_achat')::bigint)::bigint from jsonb_array_elements(public.gestion_export_stock_au(tests.id('A'), tests.jour(-5))) l), 55 * 41527::bigint, 'le tableur dit pareil');
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('ICTA'), null);
select is(tests.valeur(-5), 55 * 41527::bigint, 'un prix retiré aujourd''hui n''efface pas celui d''hier');
select is((public.gestion_stock_au(tests.id('A'), tests.jour()) ->> 'sans_prix')::integer, 1, 'mais aujourd''hui, il manque');

-- ---------------------------------------------------------------------
-- 2. D'où vient ce prix
-- ---------------------------------------------------------------------
select is((select string_agg(concat_ws(' ', x ->> 'provenance', x ->> 'arrivage', x ->> 'prix_arrivage', x ->> 'apres'), ' | ' order by o) from jsonb_array_elements(public.gestion_couts_historique(tests.id('A'), tests.id('produit_a'))) with ordinality q(x, o)),
  'saisie | arrivage Janvier 39000 39897 | arrivage Décembre 41200 41527 | saisie 43000', 'la fiche le raconte, le plus récent d''abord, avec le prix de l''arrivage');
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('ICTA'), 40000);
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('ICTA'), 40000);
select is((select count(*)::integer from jsonb_array_elements(public.gestion_couts_historique(tests.id('A'), tests.id('produit_a')))), 5, 'le même prix enregistré deux fois : une seule ligne');
select public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(jsonb_build_object('id', tests.v('AUTRE'), 'achat', 30000, 'avant', '{"achat": null}'::jsonb)));
select is(tests.histoire('AUTRE'), '- > 30000 grille', 'la saisie en série se dit');
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('AUTRE'), 31000);
select is(tests.histoire('AUTRE'), '- > 30000 grille | 30000 > 31000 saisie', 'et une saisie d''après n''en porte pas le nom');

-- Reçue il y a cinq jours, son prix noté aujourd'hui seulement : l'inventaire d'il y a trois jours prend le premier prix
-- noté ensuite, et n'en change plus (il suivait celui d'aujourd'hui).
create function pg_temp.autre(p_jour integer) returns text language sql stable as $$
  select l ->> 'valeur_achat' from jsonb_array_elements(public.gestion_export_stock_au(tests.id('A'), tests.jour(p_jour))) l where l ->> 'reference' = 'AUTRE' $$;
select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.v('AUTRE'), 'quantite', 10)), 'Sans prix');
reset role;
update public.stock_mouvements set created_at = now() - interval '5 days' where boutique_id = tests.id('A') and variante_id = tests.v('AUTRE');
select tests.connecte('proprio_a');
select is(pg_temp.autre(-3), '300000', 'il y a trois jours : 10 au premier prix noté depuis');
select public.gestion_enregistrer_cout(tests.id('A'), tests.v('AUTRE'), 45000);
select is(pg_temp.autre(-3) || ' ' || pg_temp.autre(0), '300000 450000', 'le prix change encore : l''inventaire d''avant ne bouge pas');
select is((public.gestion_stock_au(tests.id('A'), tests.jour(-3)) ->> 'prix_actuel')::integer, 1, 'et l''écran dit qu''il n''était pas encore noté');

-- ---------------------------------------------------------------------
-- 3. À la direction seule
-- ---------------------------------------------------------------------
select is((select count(*) from public.couts_historique), 0::bigint, 'la table ne se lit pas par l''API, même par le propriétaire');
select throws_ok($$ insert into public.couts_historique (boutique_id, variante_id, prix_apres) values (tests.id('A'), tests.v('ICTA'), 1) $$, '42501', null, 'ni ne s''écrit');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_couts_historique(tests.id('A'), tests.id('produit_a')) $$, '42501', null, 'la préparation ne le lit pas');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_couts_historique(tests.id('A'), tests.id('produit_a')) $$, '42501', null, 'une autre boutique non plus');
reset role;
select ok('couts_historique' = any (array(select t.tableau from private.export_tables() t where t.dossier = 'achats')), 'l''export de la boutique l''emporte');
select throws_ok($$ update public.couts_historique set boutique_id = tests.id('B') where boutique_id = tests.id('A') $$, null, null, 'une ligne ne change pas de boutique');

-- L'article effacé emporte son histoire.
delete from public.variantes where id = tests.v('AUTRE');
select is((select count(*) from public.couts_historique where variante_id = tests.id('autre')), 0::bigint, 'l''article effacé, son histoire aussi');
select is((select count(*) from public.couts_historique where variante_id = tests.id('icta')), 5::bigint, 'pas celle des autres');
select ok(not has_function_privilege('authenticated', 'private.trace_cout()', 'execute'), 'le déclencheur ne s''appelle pas');

select * from finish();
rollback;
