-- =====================================================================
-- 377 · « Facturez-vous la TVA ? » : « non » est une réponse, et se garde
--       (console, N100)
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

delete from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
alter table public.produits disable trigger user;
update public.produits set tva = null where boutique_id = tests.id('A');
alter table public.produits enable trigger user;
select numero as cmd from public.commandes where id = tests.id('commande_a') \gset

create function pg_temp.lignes() returns text language sql security definer as $$
  select coalesce(max(valeur #>> '{}'), 'aucune ligne') from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut'
$$;
create function pg_temp.en_place() returns jsonb language sql as $$
  select x -> 'detail' from jsonb_array_elements(public.console_mise_en_place(tests.id('A')) -> 'etapes') x where x ->> 'cle' = 'legal'
$$;

select tests.service();
select is(pg_temp.en_place() ->> 'tva_dite', 'false', 'la console voit que la question attend');
reset role; select tests.connecte('proprio_a');
select is(public.gestion_facture_commande(tests.id('A'), :'cmd') ->> 'tva_dite', 'false', 'personne n''a répondu : la carte Facture peut le demander avant la première facture');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": ""}'), 1, '« non » est une réponse : elle s''enregistre');
select is(pg_temp.lignes(), '', 'et se garde');
select is(public.gestion_facture_commande(tests.id('A'), :'cmd') ->> 'tva_dite', 'true', 'la carte Facture ne la pose plus');
select is(public.gestion_facture_commande(tests.id('A'), :'cmd') ->> 'sans_tva', 'true', 'sans TVA, comme avant');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": ""}'), 0, 'la même réponse deux fois : rien ne change, rien au journal');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "19"}'), 1, 'elle passe à 19 %');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": ""}'), 1, 'puis revient à « non »');
select is(pg_temp.lignes(), '', 'sa réponse est toujours là');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"facture.timbre_millimes": 0}'), 0, 'les autres réglages : la valeur d''office ne laisse toujours pas de ligne');

reset role; select tests.service();
select is(pg_temp.en_place() ->> 'tva_dite', 'true', 'la console le voit aussi');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
alter table public.produits disable trigger user;
update public.produits set tva = 7 where id = tests.id('produit_a');
alter table public.produits enable trigger user;
select ok(private.tva_dite(tests.id('A')) and not private.tva_dite(tests.id('B')), 'un article au taux posé répond pour sa boutique, pas pour les autres');

-- Des articles à 7 %, et une commande qui n'en contient aucun : sa facture part sans TVA, mais la boutique, elle, en facture.
alter table public.produits disable trigger user;
update public.produits set tva = case when id = tests.id('produit_a') then null else 7 end where boutique_id = tests.id('A');
alter table public.produits enable trigger user;
select tests.connecte('proprio_a');
select results_eq($$ select f ->> 'sans_tva', f ->> 'tva_dite', f ->> 'tva_ailleurs' from public.gestion_facture_commande(tests.id('A'), (select numero from public.commandes where id = tests.id('commande_a'))) f $$,
  $$ values ('true'::text, 'true'::text, 'true'::text) $$, 'la carte Facture sait que d''autres articles portent un taux');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": ""}'), 1, 'même quand le taux d''office est « non »');
select is(public.gestion_facture_commande(tests.id('A'), :'cmd') ->> 'tva_ailleurs', 'true', 'le taux des autres articles compte toujours');
reset role;
alter table public.produits disable trigger user;
update public.produits set tva = 0 where boutique_id = tests.id('A') and id <> tests.id('produit_a');
alter table public.produits enable trigger user;
select tests.connecte('proprio_a');
select is(public.gestion_facture_commande(tests.id('A'), :'cmd') ->> 'tva_ailleurs', 'false', 'des articles à 0 % ne font pas une boutique qui facture la TVA');
reset role;

select * from finish();
rollback;
