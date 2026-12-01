-- =====================================================================
-- 157 · Prix d'achat, marges, fournisseurs, reliquat d'arrivage
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

-- Coupé par défaut : rien ne se lit, rien ne s'écrit.
select tests.connecte('proprio_a');
select is((public.gestion_achats_etat(tests.id('A')) ->> 'actif')::boolean, false, 'coupé par défaut');
select throws_ok($$ select public.gestion_enregistrer_cout(tests.id('A'), tests.id('variante_a'), 1000) $$, null, null,
  'coupé : pas de prix d''achat');
reset role;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');

-- Les coûts ne se lisent pas en direct par l'API.
select tests.connecte('proprio_a');
select is_empty($$ select * from public.couts_variantes $$, 'la table des coûts : rien de lisible par l''API');
select is((public.gestion_achats_etat(tests.id('A')) ->> 'lisible')::boolean, true, 'allumé : le propriétaire lit');
select lives_ok($$ select public.gestion_enregistrer_cout(tests.id('A'), tests.id('variante_a'),
  (select prix_millimes - 4000 from public.variantes where id = tests.id('variante_a'))) $$, 'le propriétaire pose un prix d''achat');
reset role;

select tests.connecte('confirm_a');
select is((public.gestion_achats_etat(tests.id('A')) ->> 'lisible')::boolean, false, 'un autre rôle ne lit pas les marges');
select throws_ok($$ select public.gestion_marges(tests.id('A')) $$, null, null, 'ni la page des marges');
reset role;

-- Une ligne vendue fige son coût ; la marge de la commande le reprend.
select c.id as cmd_id, c.numero as cmd_numero from public.commandes c where c.boutique_id = tests.id('A') limit 1 \gset
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
select tests.id('A'), :'cmd_id', v.id, 'Produit', v.sku, v.prix_millimes, 2, v.prix_millimes * 2
  from public.variantes v where v.id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is((public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'marge')::bigint, 8000::bigint, 'la marge : 2 × 4,000 (les autres lignes, sans prix d''achat, n''y entrent pas)');
reset role;

-- Un fournisseur, un arrivage avec prix d'achat, reçu en partie : coût moyen et reliquat.
select tests.connecte('proprio_a');
create temp table f on commit drop as
  select public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'Grossiste Test', '+216 71 000 000', null, null) as id;
select throws_ok($$ select public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'grossiste test', null, null, null) $$, null, null,
  'deux fournisseurs du même nom : non');
create temp table a on commit drop as
  select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Camion test', current_date + 3,
            jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '10'))) ->> 'id')::uuid as id;
select public.gestion_arrivage_achats(tests.id('A'), (select id from a), (select id from f),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'prix_achat', '1000')));
create temp table r on commit drop as
  select public.gestion_recevoir_arrivage(tests.id('A'), (select id from a),
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '6'))) as j;
reset role;

select is((select (j -> 'reliquat' ->> 'pieces')::int from r), 4, 'reçu 6 sur 10 : un reliquat de 4');
select is((select statut from public.arrivages where reliquat_de = (select id from a)), 'attendu', 'le reliquat est attendu');
select is((select fournisseur_id from public.arrivages where reliquat_de = (select id from a)), (select id from f), 'chez le même fournisseur');
select ok((select prix_achat_millimes from public.couts_variantes where variante_id = tests.id('variante_a'))
          < (select prix_millimes - 4000 from public.variantes where id = tests.id('variante_a')),
  'le coût moyen baisse avec 6 pièces à 1,000');
select tests.connecte('proprio_a');
select is((public.gestion_fournisseurs(tests.id('A')) -> 0 ->> 'pieces_attendues')::int, 4, 'le fournisseur doit encore 4 pièces');
reset role;

select * from finish();
rollback;
