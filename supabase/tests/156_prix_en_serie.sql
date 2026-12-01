-- =====================================================================
-- 156 · Prix en série (aperçu, application, arrondi) et historique des prix
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

update public.produits set marque = 'ROLLER' where id = tests.id('produit_a');
update public.variantes set prix_millimes = 100000, prix_barre_millimes = 104000 where id = tests.id('variante_a');
-- (ce réglage de test lui-même laisse une trace : on part d'un historique vide)
delete from public.prix_historique;

select tests.connecte('proprio_a');
select is((public.gestion_prix_en_serie(tests.id('A'), 'roller', null, null, null, 5, 'aucun') ->> 'applique')::boolean, false,
  'sans p_appliquer : l''aperçu seul');
reset role;
select is((select prix_millimes from public.variantes where id = tests.id('variante_a')), 100000::bigint, 'l''aperçu ne touche à rien');

select tests.connecte('proprio_a');
select is((public.gestion_prix_en_serie(tests.id('A'), 'ROLLER', null, null, null, 5, 'dinar', true) -> 'lignes' -> 0 ->> 'apres')::bigint,
  105000::bigint, '+5 % au dinar : 100,000 → 105,000');
reset role;
select is((select prix_millimes from public.variantes where id = tests.id('variante_a')), 105000::bigint, 'appliqué');
select is((select prix_barre_millimes from public.variantes where id = tests.id('variante_a')), null::bigint,
  'le prix barré (104,000) n''est plus au-dessus : effacé');
select is((select prix_min_millimes from public.produits where id = tests.id('produit_a')),
  (select min(prix_millimes) from public.variantes where produit_id = tests.id('produit_a') and actif), 'le « dès » du produit suit');
select is((select motif || '|' || prix_avant || '>' || prix_apres from public.prix_historique where variante_id = tests.id('variante_a')),
  'En série : +5 %|100000>105000', 'l''historique garde l''avant, l''après et le motif');

select is(private.arrondi_prix(199340, 'neuf'), 199900::bigint, 'arrondi « ,900 »');

select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_prix_en_serie(tests.id('A'), null, null, null, null, 5, 'aucun', true) $$, null, null,
  'hors propriétaire/admin : refusé');
reset role;

select * from finish();
rollback;
