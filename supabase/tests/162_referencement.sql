-- =====================================================================
-- 162 · Le référencement : validation, flux Google, plan, état des fiches
-- =====================================================================
begin;
\ir outils.psql

select plan(25);

-- Les codes de validation : lisibles ou refusés.
select lives_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.google_verification', '"abcDEF123_-abcDEF123_-abcDEF123_-abcDEF12345"') $$, tests.id('A')),
  'un code de validation Google lisible est gardé');
select throws_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.google_verification', '"<meta name=x content=y>"') $$, tests.id('B')),
  '23514', null, 'une balise collée entière : non, le code seul');
select throws_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.bing_verification', '"pas un code"') $$, tests.id('A')),
  '23514', null, 'un code Bing illisible : non');
select lives_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.bing_verification', '"0123456789ABCDEF0123456789ABCDEF"') $$, tests.id('A')),
  'un code de validation Bing lisible est gardé');

-- Le flux : coupé par défaut.
select tests.anonyme();
select is((select count(*) from public.vitrine_flux(tests.id('A'))), 0::bigint, 'réglage coupé : le flux est vide');
select cmp_ok((select count(*) from public.vitrine_plan(tests.id('A'))), '>', 0::bigint, 'le plan du site liste les produits publiés');
reset role;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.flux_google', 'true');
update public.variantes set code_barres = '3253561234567' where id = tests.id('variante_a');

select tests.anonyme();
select cmp_ok((select count(*) from public.vitrine_flux(tests.id('A'))), '>', 0::bigint, 'réglage ouvert : le flux liste les produits en vente');
select is((select count(*) from public.vitrine_flux(tests.id('A')) f
            where exists (select 1 from jsonb_array_elements(f.variantes) v where v ->> 'code_barres' = '3253561234567')), 1::bigint,
  'le flux porte le code-barres de la déclinaison');
select is((select count(*) from public.vitrine_flux(tests.id('B'))), 0::bigint, 'le flux d''une boutique ne s''ouvre pas pour une autre');
select is((select count(*) from public.vitrine_flux(tests.id('A')) f
            join public.produits p on p.slug = f.slug and p.boutique_id = tests.id('A') where not p.publie), 0::bigint,
  'aucun produit non publié dans le flux');
select throws_ok($$ select public.gestion_referencement(tests.id('A')) $$, '42501', null, 'l''état du référencement : réservé à l''équipe');
reset role;

-- Un site vitrine aux prix masqués ne publie pas de flux (les prix masqués
-- n'existent qu'en site vitrine : …_reglages_deux_etats, test 220).
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.site_vitrine', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.prix_masques', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.anonyme();
select is((select count(*) from public.vitrine_flux(tests.id('A'))), 0::bigint, 'prix masqués : pas de flux');
reset role;

-- L'état des fiches, pour l'équipe.
select tests.connecte('proprio_a');
select cmp_ok((public.gestion_referencement(tests.id('A')) ->> 'total')::integer, '>', 0, 'l''équipe lit l''état de ses fiches');
reset role;
-- Le titre et la description « pour Google » d'une fiche.
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_referencement_produit(%L, %L, '  Un titre   pour Google ', '') $$,
  tests.id('A'), (select produit_id from public.variantes where id = tests.id('variante_a'))), 'le propriétaire écrit le titre pour Google');
select is((public.gestion_referencement_produit(tests.id('A'), (select produit_id from public.variantes where id = tests.id('variante_a'))) ->> 'titre'),
  'Un titre pour Google', 'il est gardé, espaces rangés ; la description vide reste vide');
select throws_ok(format($$ select public.gestion_enregistrer_referencement_produit(%L, %L, %L, null) $$,
  tests.id('A'), (select produit_id from public.variantes where id = tests.id('variante_a')), repeat('x', 71)), '23514', null, 'un titre de plus de 70 caractères : non');
reset role;
select tests.anonyme();
select is((select meta_titre_fr from public.vitrine_produits where boutique_id = tests.id('A') and meta_titre_fr is not null limit 1),
  'Un titre pour Google', 'la vitrine le lit');
reset role;

select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_referencement(tests.id('A')) $$, '42501', null, 'une autre boutique ne le lit pas');
select throws_ok(format($$ select public.gestion_enregistrer_referencement_produit(%L, %L, 'x', 'y') $$,
  tests.id('A'), (select id from public.produits where boutique_id = tests.id('A') limit 1)), '42501', null, 'ni n''écrit ses titres');
reset role;

-- Ne rien perdre, ne rien montrer à tort.
select is((public.boutique_publique((select slug from plateforme.boutiques where id = tests.id('A'))) ->> 'demonstration')::boolean,
  (select demonstration from plateforme.boutiques where id = tests.id('A')), 'la vitrine sait si elle est une démonstration');
-- (Le visiteur ne lit plus le produit retiré : son adresse est relevée avant.)
select p.slug as adresse_retiree from public.produits p where p.id = (select produit_id from public.variantes where id = tests.id('variante_a')) \gset
update public.produits set publie = false where slug = :'adresse_retiree' and boutique_id = tests.id('A');
select tests.anonyme();
select ok(public.produit_retire(tests.id('A'), :'adresse_retiree') ? 'rayon', 'un produit retiré : son rayon est rendu, pour y mener');
select is(public.produit_retire(tests.id('A'), 'cette-adresse-n-a-jamais-existe'), null::jsonb, 'une adresse qui n''a jamais existé : rien');
select is(public.produit_retire(tests.id('B'), :'adresse_retiree'), null::jsonb, 'ni depuis une autre boutique');
select throws_ok($$ select * from public.annuaire_principaux() $$, '42501', null, 'les domaines principaux : pas pour le public');
reset role;
select tests.service();
select cmp_ok((select count(*) from public.annuaire_principaux()), '>', 0::bigint, 'la clé de service lit le domaine principal de chaque boutique ouverte');
reset role;

select * from finish();
rollback;
