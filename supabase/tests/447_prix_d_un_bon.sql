-- =====================================================================
-- 447 · Le prix d'un bon reçu se corrige, avec trace (mourad N100)
-- =====================================================================
begin;
\ir outils.psql

select plan(37);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
delete from public.couts_variantes where boutique_id = tests.id('A');

-- Le perforateur de Mourad : 38 pièces au prix moyen de 17,012, vendu 26,800 TTC.
insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, created_at)
select boutique_id, produit_id, 'T447-A', '{"t":"a"}', 26800, 0, now() - interval '1 day' from public.variantes where id = tests.id('variante_a')
returning id as v1 \gset
insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, created_at)
select boutique_id, produit_id, 'T447-B', '{"t":"b"}', 30000, 0, now() - interval '1 day' from public.variantes where id = tests.id('variante_a')
returning id as v2 \gset
select public.mouvement_stock(tests.id('A'), :'v1', 38, 'correction', 'décor');

create function pg_temp.l(p_v uuid, p_q integer) returns jsonb language sql as $$ select jsonb_build_object('variante_id', p_v, 'quantite', p_q::text) $$;
create function pg_temp.p(p_v uuid, p_m bigint) returns jsonb language sql as $$ select jsonb_build_object('variante_id', p_v, 'prix_achat', p_m::text) $$;
create function pg_temp.cout(p_v uuid) returns bigint language sql security definer as $$ select prix_achat_millimes from public.couts_variantes where variante_id = p_v $$;
create function pg_temp.arrivage(p_nom text, p_lignes jsonb, p_prix jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := (public.gestion_enregistrer_arrivage(tests.id('A'), null, p_nom, current_date + 3, p_lignes) ->> 'id')::uuid;
  perform public.gestion_recevoir_arrivage_prix(tests.id('A'), v_id, p_lignes, p_prix);
  return v_id;
end; $$;
-- Une vente : sa ligne au coût du jour, sa commande livrée ou non.
create function pg_temp.vente(p_numero text, p_v uuid, p_livree timestamptz) returns uuid language plpgsql security definer as $$
declare v_c uuid; v_l uuid;
begin
  insert into public.commandes (boutique_id, numero, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_gouvernorat, livraison_ville, sous_total_millimes, total_millimes, livree_at)
  values (tests.id('A'), p_numero, case when p_livree is null then 'recue' else 'livree' end::public.statut_commande, 'Cliente', '+21698000447', 'rue 1', 'Tunis', 'La Marsa', 26800, 26800, p_livree)
  returning id into v_c;
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, sku, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes, created_at)
  values (tests.id('A'), v_c, p_v, 'T447', 'Perforateur', 26800, 1, 26800, clock_timestamp())
  returning id into v_l;
  return v_l;
end; $$;
create function pg_temp.produit(p_v uuid) returns uuid language sql security definer as $$ select produit_id from public.variantes where id = p_v $$;
create function pg_temp.vendu(p_l uuid) returns bigint language sql security definer as $$ select cout_unitaire_millimes from public.couts_lignes where ligne_id = p_l $$;

select tests.connecte('proprio_a');
select public.gestion_enregistrer_cout(tests.id('A'), :'v1', 17012);
select pg_temp.arrivage('Legrand mars', jsonb_build_array(pg_temp.l(:'v1', 2)), jsonb_build_array(pg_temp.p(:'v1', 175000))) as a \gset
select is(pg_temp.cout(:'v1'), 24911::bigint, 'la virgule oubliée : le prix moyen passe à 24,911');
select is(public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> :'a' -> 'recues', jsonb_build_object(:'v1', 2), 'l''écran sait ce que ce bon a apporté');

-- Des ventes depuis : une pas encore livrée, une livrée ce mois-ci, une d'un mois passé.
reset role;
select pg_temp.vente('T447-1', :'v1', null) as l1 \gset
select pg_temp.vente('T447-2', :'v1', now()) as l2 \gset
select pg_temp.vente('T447-3', :'v1', date_trunc('month', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis' - interval '1 hour') as l3 \gset
select is(pg_temp.vendu(:'l1'), 24911::bigint, 'une vente garde le coût du jour');
select is(pg_temp.vendu(:'l3'), 24911::bigint, 'celle du mois passé aussi');

-- Qui corrige, et quoi.
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, %L) $$, :'a', jsonb_build_array(pg_temp.p(:'v1', 17500))), null, null, 'la préparation ne corrige pas un prix d''achat');
select throws_ok($$ select public.gestion_prix_de_vente_ht(tests.id('A')) $$, null, null, 'et ne lit pas les prix à comparer');
reset role;
select tests.connecte('proprio_a');
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, '[]') $$, :'a'), '23514', null, 'sans prix, rien à corriger');
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, '[{"variante_id":"%s","prix_achat":"17,5"}]') $$, :'a', :'v1'), '23514', null, 'un prix illisible est refusé');
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, %L) $$, gen_random_uuid(), jsonb_build_array(pg_temp.p(:'v1', 17500))), '23514', null, 'un arrivage inconnu aussi');
select is((public.gestion_corriger_prix_arrivage(tests.id('A'), :'a', jsonb_build_array(pg_temp.p(:'v1', 175000))) ->> 'corriges')::integer, 0, 'le même prix ne corrige rien');

select public.gestion_corriger_prix_arrivage(tests.id('A'), :'a', jsonb_build_array(pg_temp.p(:'v1', 17500))) as r \gset
select is(pg_temp.cout(:'v1'), 17036::bigint, 'corrigé à 17,500 : la moyenne est celle qu''on aurait eue, (38 × 17,012 + 2 × 17,500) / 40');
select is(:'r'::jsonb - 'nom', '{"corriges":1,"moyens":1,"repris":0,"ventes":2,"reliquat":0}'::jsonb, 'un prix, une moyenne, deux ventes');
select is(array[pg_temp.vendu(:'l1'), pg_temp.vendu(:'l2')], array[17036, 17036]::bigint[], 'les ventes pas livrées, ou livrées ce mois-ci, suivent');
select is(pg_temp.vendu(:'l3'), 24911::bigint, 'le mois passé ne se réécrit pas');
select is((public.gestion_corriger_prix_arrivage(tests.id('A'), :'a', jsonb_build_array(pg_temp.p(:'v1', 17500))) ->> 'corriges')::integer, 0, 'envoyé deux fois : corrigé une fois');
select is(pg_temp.cout(:'v1'), 17036::bigint, 'et la moyenne ne bouge plus');

-- Deux personnes : l'écran ouvert avant la correction envoie encore 175,000, qu'il montrait.
create function pg_temp.pa(p_v uuid, p_m bigint, p_avant bigint) returns jsonb language sql as $$ select pg_temp.p(p_v, p_m) || jsonb_build_object('avant', p_avant) $$;
select is((public.gestion_corriger_prix_arrivage(tests.id('A'), :'a', jsonb_build_array(pg_temp.pa(:'v1', 175000, 175000))) ->> 'corriges')::integer, 0, 'un prix qu''il n''a pas touché ne défait pas la correction d''un collègue');
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, %L) $$, :'a', jsonb_build_array(pg_temp.pa(:'v1', 18000, 175000))), '23514',
  'Ce prix a changé pendant que vous écriviez : relisez-le avant de le corriger', 'changé des deux côtés : on le dit, rien ne s''écrase');
select is(pg_temp.cout(:'v1'), 17036::bigint, 'la moyenne n''a pas bougé');

-- La trace : l'ancien prix du bon et le nouveau.
select is(public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> :'a' -> 'prix', jsonb_build_object(:'v1', 17500), 'le bon porte le bon prix');
select is((public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> :'a' -> 'corrections' -> 0) - 'le' - 'par', jsonb_build_object('variante_id', :'v1', 'avant', 175000, 'apres', 17500), 'et dit ce qui a été corrigé');
select isnt(public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> :'a' -> 'corrections' -> 0 ->> 'par', null, 'par qui');
select (select jsonb_agg(x - 'le' - 'variante_id') from jsonb_array_elements(public.gestion_couts_historique(tests.id('A'), v.produit_id)) x where x ->> 'variante_id' = :'v1' and x ->> 'arrivage' is not null) as h
  from (select pg_temp.produit(:'v1') as produit_id) v \gset
select is(:'h'::jsonb -> 0, '{"avant":24911,"apres":17036,"provenance":"correction","arrivage":"Legrand mars","prix_arrivage":17500,"prix_arrivage_avant":175000}'::jsonb, 'l''historique du prix d''achat le dit');
select is(:'h'::jsonb -> 1 ->> 'prix_arrivage', '175000', 'et la ligne de la réception garde ce qui avait été tapé');
reset role;
select is((select count(*)::integer from plateforme.journal_audit j where j.action = 'arrivage.prix' and j.cible = :'a'), 1, 'une ligne au journal de la console');
select tests.connecte('proprio_a');

-- Un arrivage reçu ensuite dilue l'erreur ; la correction en tient compte.
select pg_temp.arrivage('Premier', jsonb_build_array(pg_temp.l(:'v2', 10)), jsonb_build_array(pg_temp.p(:'v2', 100000))) as b \gset
select pg_temp.arrivage('Second', jsonb_build_array(pg_temp.l(:'v2', 30)), jsonb_build_array(pg_temp.p(:'v2', 12000))) as c \gset
select is(pg_temp.cout(:'v2'), 34000::bigint, 'dix pièces à 100,000 au lieu de 10,000, puis trente à 12,000');
select public.gestion_corriger_prix_arrivage(tests.id('A'), :'b', jsonb_build_array(pg_temp.p(:'v2', 10000)));
select is(pg_temp.cout(:'v2'), 11500::bigint, 'corrigé : (10 × 10,000 + 30 × 12,000) / 40');
select public.gestion_corriger_prix_arrivage(tests.id('A'), :'c', jsonb_build_array(pg_temp.p(:'v2', 14000)));
select is(pg_temp.cout(:'v2'), 13000::bigint, 'le second bon aussi : (10 × 10,000 + 30 × 14,000) / 40');
select public.gestion_corriger_prix_arrivage(tests.id('A'), :'b', jsonb_build_array(pg_temp.p(:'v2', 6000)));
select is(pg_temp.cout(:'v2'), 12000::bigint, 'le premier, une seconde fois : (10 × 6,000 + 30 × 14,000) / 40');

-- Un arrivage au prix de la moyenne du moment n'a pas de ligne dans l'historique, mais il pèse.
select pg_temp.arrivage('Troisième', jsonb_build_array(pg_temp.l(:'v2', 40)), jsonb_build_array(pg_temp.p(:'v2', 12000)));
select public.gestion_corriger_prix_arrivage(tests.id('A'), :'b', jsonb_build_array(pg_temp.p(:'v2', 10000)));
select is(pg_temp.cout(:'v2'), 12500::bigint, 'le premier revient à 10,000 : (13,000 × 40 + 12,000 × 40) / 80');

-- Le prix d'achat réécrit à la main depuis : c'est lui qui a raison.
select public.gestion_enregistrer_cout(tests.id('A'), :'v2', 13333);
select public.gestion_corriger_prix_arrivage(tests.id('A'), :'b', jsonb_build_array(pg_temp.p(:'v2', 9000))) as r2 \gset
select is(pg_temp.cout(:'v2'), 13333::bigint, 'le prix écrit à la main ne bouge pas');
select is(array[(:'r2'::jsonb ->> 'corriges')::integer, (:'r2'::jsonb ->> 'moyens')::integer, (:'r2'::jsonb ->> 'repris')::integer], array[1, 0, 1], 'le bon est corrigé, et on sait que la moyenne était reprise');

-- Le reliquat encore attendu a recopié le mauvais prix.
select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Reste à venir', current_date + 3, jsonb_build_array(pg_temp.l(:'v2', 5), pg_temp.l(:'v1', 5))) ->> 'id') as d \gset
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, %L) $$, :'d', jsonb_build_array(pg_temp.p(:'v2', 17500))), '23514', null, 'un arrivage attendu se change dans son écran, pas ici');
select public.gestion_recevoir_arrivage_prix(tests.id('A'), :'d', jsonb_build_array(pg_temp.l(:'v2', 2)), jsonb_build_array(pg_temp.p(:'v2', 130000))) -> 'reliquat' ->> 'id' as e \gset
select throws_ok(format($$ select public.gestion_corriger_prix_arrivage(tests.id('A'), %L, %L) $$, :'d', jsonb_build_array(pg_temp.p(:'v1', 17500))), '23514', null, 'une version pas reçue n''a pas de prix à corriger');
select is((public.gestion_corriger_prix_arrivage(tests.id('A'), :'d', jsonb_build_array(pg_temp.p(:'v2', 13000))) ->> 'reliquat')::integer, 1, 'le reliquat suit');
select is(public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> :'e' -> 'prix' ->> :'v2', '13000', 'au bon prix');

-- Le prix de vente à comparer, hors taxe au taux de l'article ou de la boutique.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.produits p set tva = null from public.variantes v where v.id = :'v1' and p.id = v.produit_id;
select tests.connecte('proprio_a');
select is(public.gestion_prix_de_vente_ht(tests.id('A')) ->> :'v1', '22521', '26,800 TTC à 19 % : 22,521 hors taxe');

select * from finish();
rollback;
