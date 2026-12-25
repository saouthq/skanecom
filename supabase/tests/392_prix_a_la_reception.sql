-- =====================================================================
-- 392 · Le prix d'achat à la réception, et son historique (N092, N111)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
delete from public.couts_historique;
delete from public.couts_variantes where boutique_id = tests.id('A');
select public.mouvement_stock(tests.id('A'), v.id, 10 - v.stock, 'correction', 'décor') from public.variantes v where v.id = tests.id('variante_a') and v.stock <> 10;

-- Deux articles : celui du décor, et un second, jamais acheté.
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, created_at)
select boutique_id, produit_id, 'T392-B', 30000, 0, now() - interval '1 day' from public.variantes where id = tests.id('variante_a')
returning id as v2 \gset
-- Un article créé avec son prix d'achat n'a rien changé ; celui-ci existait déjà.
update public.variantes set created_at = now() - interval '1 day' where id = tests.id('variante_a');
select id as v1, produit_id as pr from public.variantes where id = tests.id('variante_a') \gset

create function pg_temp.l(p_v uuid, p_q integer) returns jsonb language sql as $$ select jsonb_build_object('variante_id', p_v, 'quantite', p_q::text) $$;
create function pg_temp.p(p_v uuid, p_m bigint) returns jsonb language sql as $$ select jsonb_build_object('variante_id', p_v, 'prix_achat', p_m::text) $$;
create function pg_temp.stock(p_v uuid) returns integer language sql security definer as $$ select stock from public.variantes where id = p_v $$;
create function pg_temp.cout(p_v uuid) returns bigint language sql security definer as $$ select prix_achat_millimes from public.couts_variantes where variante_id = p_v $$;

select tests.connecte('proprio_a');
select public.gestion_enregistrer_cout(tests.id('A'), :'v1', 10000);
select is(public.gestion_couts_historique(tests.id('A'), :'pr') -> 0 ->> 'apres', '10000',
  'le premier prix d''achat s''inscrit dans l''historique');
select public.gestion_enregistrer_cout(tests.id('A'), :'v1', 10000);
select is(jsonb_array_length(public.gestion_couts_historique(tests.id('A'), :'pr')), 1,
  'le même prix enregistré deux fois n''est pas un changement');

select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Conteneur de mars', current_date + 3,
          jsonb_build_array(pg_temp.l(:'v1', 40), pg_temp.l(:'v2', 5))) ->> 'id') as a \gset
select public.gestion_arrivage_achats(tests.id('A'), :'a', null, jsonb_build_array(pg_temp.p(:'v1', 10000)));

-- Un prix illisible n'enregistre rien.
select throws_ok(format($$ select public.gestion_recevoir_arrivage_prix(tests.id('A'), %L, %L, '[{"variante_id":"%s","prix_achat":"12,5"}]') $$, :'a', jsonb_build_array(pg_temp.l(:'v1', 30)), :'v1'),
  '23514', null, 'un prix illisible est refusé');
select throws_ok(format($$ select public.gestion_recevoir_arrivage_prix(tests.id('A'), %L, %L, '[{"variante_id":"%s","prix_achat":"9000000000"}]') $$, :'a', jsonb_build_array(pg_temp.l(:'v1', 30)), :'v1'),
  '23514', null, 'un prix démesuré aussi');
select is(pg_temp.stock(:'v1'), 10, 'et rien n''est entré');

-- Reçu 30 sur 40 au prix du bon (12,000 au lieu de 10,000) ; le second pas reçu, son prix noté quand même.
select public.gestion_recevoir_arrivage_prix(tests.id('A'), :'a', jsonb_build_array(pg_temp.l(:'v1', 30)),
  jsonb_build_array(pg_temp.p(:'v1', 12000), pg_temp.p(:'v2', 4500))) as r \gset
select is(pg_temp.stock(:'v1'), 40, 'les pièces entrent');
select is(pg_temp.cout(:'v1'), 11500::bigint, 'le prix moyen, au millime : (10 × 10,000 + 30 × 12,000) / 40');
select is((:'r'::jsonb ->> 'prix_changes')::integer, 1, 'un prix d''achat a changé');
select is((:'r'::jsonb -> 'reliquat' ->> 'pieces')::integer, 15, 'le reliquat attend ce qui manque');
select is(public.gestion_arrivages_achats(tests.id('A')) -> 'arrivages' -> (:'r'::jsonb -> 'reliquat' ->> 'id') -> 'prix',
  jsonb_build_object(:'v1', 12000, :'v2', 4500), 'et il emporte les prix corrigés');
select is(public.gestion_couts_historique(tests.id('A'), :'pr') -> 0 ->> 'motif', 'Arrivage « Conteneur de mars »',
  'l''historique dit d''où vient le changement');
select is(public.gestion_couts_historique(tests.id('A'), :'pr') -> 0 ->> 'avant', '10000', 'et le prix d''avant');

-- Deux fois le même envoi : une seule entrée.
select throws_ok(format($$ select public.gestion_recevoir_arrivage_prix(tests.id('A'), %L, %L, %L) $$, :'a', jsonb_build_array(pg_temp.l(:'v1', 30)), jsonb_build_array(pg_temp.p(:'v1', 99000))),
  '23514', null, 'un arrivage déjà reçu ne se reçoit pas deux fois');
select is(pg_temp.cout(:'v1'), 11500::bigint, 'et ses prix ne bougent plus');

-- Le reliquat : un prix effacé à la réception laisse le prix moyen tranquille, un premier prix s'inscrit tel quel.
select public.gestion_recevoir_arrivage_prix(tests.id('A'), (:'r'::jsonb -> 'reliquat' ->> 'id')::uuid, jsonb_build_array(pg_temp.l(:'v1', 10), pg_temp.l(:'v2', 5)),
  jsonb_build_array(jsonb_build_object('variante_id', :'v1', 'prix_achat', null))) as r2 \gset
select is(pg_temp.cout(:'v1'), 11500::bigint, 'reçu sans prix : le prix moyen ne bouge pas');
select is(pg_temp.cout(:'v2'), 4500::bigint, 'reçu pour la première fois : son prix d''achat');
select is((:'r2'::jsonb ->> 'reliquat'), null, 'tout est là : plus de reliquat');

-- La réception sans annonce suit la même règle.
select is((public.gestion_reception_prix(tests.id('A'), jsonb_build_array(pg_temp.l(:'v2', 5)), 'Bon 118', jsonb_build_array(pg_temp.p(:'v2', 5501))) ->> 'pieces')::integer, 5,
  'une réception sans annonce, avec son prix');
select is(pg_temp.cout(:'v2'), 5001::bigint, 'le prix moyen, arrondi au millime : (5 × 4,500 + 5 × 5,501) / 10');
select is(public.gestion_couts_historique(tests.id('A'), :'pr') -> 0 ->> 'motif', 'Bon 118', 'le motif : la note de la réception');

-- Une ligne sans prix se compte chez le fournisseur.
select public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'Grossiste 392', null, null, null) as f \gset
select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Camion d''avril', current_date + 3,
          jsonb_build_array(pg_temp.l(:'v1', 3), pg_temp.l(:'v2', 5))) ->> 'id') as b \gset
select public.gestion_arrivage_achats(tests.id('A'), :'b', :'f', jsonb_build_array(pg_temp.p(:'v1', 30000)));
select results_eq($$ select x ->> 'montant_attendu', x ->> 'lignes_sans_prix' from jsonb_array_elements(public.gestion_fournisseurs(tests.id('A'))) x where x ->> 'nom' = 'Grossiste 392' $$,
  $$ values ('90000', '1') $$, 'le montant attendu dit combien d''articles il laisse de côté');
select is_empty($$ select * from public.couts_historique $$, 'l''historique des prix d''achat ne se lit pas en direct');
reset role;

-- L'équipe reçoit, sans voir ni toucher les prix d'achat.
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_recevoir_arrivage_prix(tests.id('A'), %L, %L, '[]') $$, :'b', jsonb_build_array(pg_temp.l(:'v1', 3))), '42501', null, 'la préparation ne touche pas aux prix d''achat');
select throws_ok(format($$ select public.gestion_couts_historique(tests.id('A'), %L) $$, :'v1'), '42501', null, 'et ne lit pas leur historique');
select is(public.gestion_recevoir_arrivage(tests.id('A'), :'b', jsonb_build_array(pg_temp.l(:'v1', 3))) ->> 'prix_changes', null, 'elle reçoit les quantités : la réponse ne parle pas de prix');
reset role;
select ok(pg_temp.cout(:'v1') > 11500, 'le prix de l''annonce compte quand même dans le prix moyen');

-- Un article effacé emporte son historique, sans erreur.
delete from public.stock_mouvements where variante_id = :'v2';
delete from public.arrivage_lignes where variante_id = :'v2';
select lives_ok(format($$ delete from public.variantes where id = %L $$, :'v2'), 'un article effacé emporte son prix d''achat et son historique');

select * from finish();
rollback;
