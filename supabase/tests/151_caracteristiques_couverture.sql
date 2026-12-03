-- =====================================================================
-- 151 · Les caractéristiques accompagnées : couverture, série, conversion
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

select is(private.nombre_lu('2 000 W'), 2000::numeric, 'un nombre lu dans « 2 000 W »');
select is(private.nombre_lu(E'5,4 kg'), 5.4::numeric, 'et dans « 5,4 kg » (espace insécable)');
select is(private.nombre_lu('Batterie 18 V'), null, 'un texte reste un texte');

insert into public.attributs (boutique_id, cle, label_fr, type) values (tests.id('A'), 'puissance_essai', 'Puissance', 'texte');
update public.produits set caracteristiques = caracteristiques || '{"puissance_essai": "1 400 W"}'
 where boutique_id = tests.id('A') and id = (select id from public.produits where boutique_id = tests.id('A') order by created_at limit 1);
select tests.connecte('proprio_a');
select ok((select (c ->> 'renseignes')::int = 1 and (c ->> 'concernes')::int >= 1 and (c ->> 'part_nombres')::int = 100 and c ->> 'unite_lue' = 'W'
             from jsonb_each(public.gestion_attributs_couverture(tests.id('A'))) j(k, c)
            where k = (select id::text from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai')),
  'la couverture : renseignés sur concernés, part de nombres, unité lue');
select is((public.gestion_convertir_en_nombre(tests.id('A'), (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai'), 'W') ->> 'ok')::boolean, true,
  'passée en nombre');
select is((select caracteristiques ->> 'puissance_essai' from public.produits where boutique_id = tests.id('A') and caracteristiques ? 'puissance_essai'), '1400',
  '« 1 400 W » réécrit 1400, l''unité posée sur la caractéristique');
select is((public.gestion_completer_caracteristique(tests.id('A'), (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai'),
  jsonb_build_object((select id::text from public.produits where boutique_id = tests.id('A') and not caracteristiques ? 'puissance_essai' order by created_at limit 1), '900 W')) ->> 'faits')::int, 1,
  'la saisie en série enregistre ce qui est rempli');

-- Une case fausse ne fait plus perdre les justes (revue de Luna, C11).
create temp table r as select public.gestion_completer_caracteristique(tests.id('A'),
  (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai'),
  (select jsonb_object_agg(id::text, case when n = 1 then '650' else 'abc' end)
     from (select id, row_number() over (order by created_at) n from public.produits
            where boutique_id = tests.id('A') order by created_at limit 2) x)) as j;
select is(((select j from r) ->> 'faits')::int, 1, 'la valeur juste (650) est gardée');
select ok(jsonb_array_length((select j from r) -> 'refusees') = 1 and ((select j from r) -> 'refusees' -> 0 ->> 'message') like '%attend un nombre%',
  'la fausse (« abc ») revient seule, avec sa raison');

-- « Sans objet » : le produit sort des concernés (revue de Luna, C11).
reset role;
create temp table so as select id from public.produits
 where boutique_id = tests.id('A') and id in (select private.produits_concernes(tests.id('A'),
       (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai'))) order by created_at limit 1;
grant select on so to authenticated;
select tests.connecte('proprio_a');
select public.gestion_caracteristique_sans_objet(tests.id('A'), (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai'),
  array[(select id from so)]);
reset role;
select ok(not exists (select 1 from private.produits_concernes(tests.id('A'), (select id from public.attributs where boutique_id = tests.id('A') and cle = 'puissance_essai')) x(id)
                       where x.id = (select id from so)),
  'marqué sans objet : il ne compte plus parmi les produits concernés');

select * from finish();
rollback;
