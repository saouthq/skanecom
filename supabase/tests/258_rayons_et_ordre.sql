-- =====================================================================
-- 258 · Des rayons à soi, et l'ordre alphabétique qui connaît les accents
--       (…_rayons_et_ordre)
-- =====================================================================
begin;
\ir outils.psql

select plan(29);

delete from public.attributs where boutique_id = tests.id('A');
delete from public.categories where boutique_id = tests.id('A');
delete from plateforme.journal_audit where boutique_id = tests.id('A') and action like 'rayon.%';
insert into public.categories (id, boutique_id, slug, nom_fr, parent_id, position) values
  ('00000000-0000-4000-8000-0000002580a1', tests.id('A'), 'electro', 'Électroportatif', null, 0),
  ('00000000-0000-4000-8000-0000002580a2', tests.id('A'), 'perceuses', 'Perceuses', '00000000-0000-4000-8000-0000002580a1', 0),
  ('00000000-0000-4000-8000-0000002580a3', tests.id('A'), 'protection', 'Protection', null, 1),
  ('00000000-0000-4000-8000-0000002580a4', tests.id('A'), 'jardin', 'Jardin', null, 2);
insert into public.attributs (id, boutique_id, cle, label_fr, position) values
  ('00000000-0000-4000-8000-0000002580b1', tests.id('A'), 'tension', 'Tension', 0),
  ('00000000-0000-4000-8000-0000002580b2', tests.id('A'), 'norme', 'Norme', 1),
  ('00000000-0000-4000-8000-0000002580b3', tests.id('A'), 'matiere', 'Matière', 2),
  ('00000000-0000-4000-8000-0000002580b4', tests.id('A'), 'mandrin', 'Mandrin', 3),
  ('00000000-0000-4000-8000-0000002580b5', tests.id('A'), 'garde', 'Garde', 4);
insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id) values
  (tests.id('A'), '00000000-0000-4000-8000-0000002580a1', '00000000-0000-4000-8000-0000002580b1'),
  (tests.id('A'), '00000000-0000-4000-8000-0000002580a3', '00000000-0000-4000-8000-0000002580b2'),
  (tests.id('A'), '00000000-0000-4000-8000-0000002580a2', '00000000-0000-4000-8000-0000002580b4'),
  (tests.id('A'), '00000000-0000-4000-8000-0000002580a4', '00000000-0000-4000-8000-0000002580b5');
insert into public.produits (id, boutique_id, slug, nom_fr, categorie_id, publie, caracteristiques) values
  ('00000000-0000-4000-8000-0000002580c1', tests.id('A'), 'z-white', 'Zzz White spirit', null, true, '{}'),
  ('00000000-0000-4000-8000-0000002580c2', tests.id('A'), 'z-ecrou', 'zzz écrou M8', null, true, '{}'),
  ('00000000-0000-4000-8000-0000002580c3', tests.id('A'), 'z-cable', 'Zzz Câble 3G2,5', null, true, '{}'),
  ('00000000-0000-4000-8000-0000002580c4', tests.id('A'), 'z-coffret', 'Zzz Coffret', null, true, '{}'),
  ('00000000-0000-4000-8000-0000002580c5', tests.id('A'), 'gants', 'Gants', '00000000-0000-4000-8000-0000002580a3', true, '{"norme": "EN 388"}');
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock)
  select tests.id('A'), p.id, 'T258-' || upper(p.slug), 10000, 5 from public.produits p where p.id::text like '%0000002580c%';

-- Les rayons d'une caractéristique, ou « partout », ou « partie ».
create function tests.ou(p_cle text) returns text language sql security definer set search_path = '' as $$
  select case when not exists (select 1 from public.attributs a where a.boutique_id = tests.id('A') and a.cle = p_cle) then 'partie'
    else coalesce((select string_agg(c.slug, ' ' order by c.slug) from public.attributs a join public.rayon_attributs ra on ra.attribut_id = a.id
                     join public.categories c on c.id = ra.categorie_id where a.boutique_id = tests.id('A') and a.cle = p_cle), 'partout') end
$$;
create function tests.az(p_json jsonb) returns text language sql as $$
  select string_agg(replace(lower(x.nom), 'zzz ', ''), ' < ' order by x.rang)
    from (select coalesce(e.p ->> 'nom', e.p ->> 'nom_fr') as nom, e.rang from jsonb_array_elements(p_json) with ordinality e(p, rang)) x where x.nom ilike 'zzz%'
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- De A à Z
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.az(public.gestion_liste_produits(tests.id('A'), 'tous', null, 200, 0, null, null, 'nom') -> 'produits'),
  'câble 3g2,5 < coffret < écrou m8 < white spirit', 'le catalogue, « Nom, de A à Z » : é avec e, â avec a, majuscules ou non');
select is(tests.az(public.gestion_etat_stock(tests.id('A'), null, null, 'tout', 200, 0) -> 'produits'),
  'câble 3g2,5 < coffret < écrou m8 < white spirit', 'l''état du stock aussi');
select is(tests.az(public.gestion_inventaire_liste(tests.id('A'), null)), 'câble 3g2,5 < coffret < écrou m8 < white spirit', 'et l''inventaire');
select tests.anonyme();
select is(tests.az(public.liste_produits(tests.id('A'), '{}', 'nom', 1, 60) -> 'produits'), 'câble 3g2,5 < coffret < écrou m8 < white spirit', 'et la vitrine');
reset role;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc like '%collate pg_catalog."fr-x-icu"%'
   and p.proname in ('gestion_liste_produits', 'gestion_etat_stock', 'gestion_reception_catalogue', 'gestion_inventaire_liste', 'gestion_inventaire_liste_lieu', 'gestion_saisie',
                     'gestion_fournisseurs', 'gestion_arrivages_achats', 'gestion_arrivages', 'gestion_lots', 'gestion_a_completer', 'gestion_catalogue_lot', 'gestion_export_catalogue', 'liste_produits')), 14,
  'les quatorze listes rangées par nom ont l''ordre français');

-- ---------------------------------------------------------------------
-- Retirer un rayon : ses caractéristiques
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.ou('matiere'), 'partout', 'sans rayon : pour tout le catalogue');
select lives_ok($$ select public.gestion_retirer_rayon(tests.id('A'), '00000000-0000-4000-8000-0000002580a2', null) $$, 'Perceuses, sous-rayon vide, retiré');
select is(tests.ou('mandrin'), 'electro', 'sa caractéristique monte au rayon parent, elle ne vaut pas partout');
select is((public.gestion_retirer_rayon(tests.id('A'), '00000000-0000-4000-8000-0000002580a4', null) -> 'caracteristiques_partent') ->> 0, 'Garde', 'Jardin, vide et sans parent : la sienne, que rien n''emploie, part avec lui');
select is(tests.ou('garde'), 'partie', 'elle ne se pose pas sur tout le catalogue');
select lives_ok($$ select public.gestion_retirer_rayon(tests.id('A'), '00000000-0000-4000-8000-0000002580a3', '00000000-0000-4000-8000-0000002580a1') $$, 'Protection retiré, ses gants vont à Électroportatif');
select is(tests.ou('norme'), 'electro', 'la norme suit les gants');
select is((select caracteristiques ->> 'norme' from public.produits where id = '00000000-0000-4000-8000-0000002580c5'), 'EN 388', 'sa valeur reste');
select is(tests.ou('matiere'), 'partout', 'celle qui valait partout vaut toujours partout');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_retirer_rayon(tests.id('A'), '00000000-0000-4000-8000-0000002580a1', null) $$, 'le dernier rayon retiré, ses gants sans rayon');
select is(tests.ou('tension'), 'partie', 'la tension, que rien n''emploie, part');
select is(tests.ou('norme'), 'partout', 'la norme, portée par un article sans rayon, reste avec sa valeur');

-- ---------------------------------------------------------------------
-- Les rayons de départ, au choix
-- ---------------------------------------------------------------------
reset role;
delete from plateforme.journal_audit where boutique_id = tests.id('A') and action like 'rayon.%';
insert into public.categories (id, boutique_id, slug, nom_fr, parent_id, position) values
  ('00000000-0000-4000-8000-0000002580d1', tests.id('A'), 'femme', 'Femme', null, 0),
  ('00000000-0000-4000-8000-0000002580d2', tests.id('A'), 'robes', 'Robes', '00000000-0000-4000-8000-0000002580d1', 0),
  ('00000000-0000-4000-8000-0000002580d3', tests.id('A'), 'homme', 'Homme', null, 1),
  ('00000000-0000-4000-8000-0000002580d4', tests.id('A'), 'chemises', 'Chemises', '00000000-0000-4000-8000-0000002580d3', 0),
  ('00000000-0000-4000-8000-0000002580d5', tests.id('A'), 'chaussures', 'Chaussures', null, 2);
update public.produits set categorie_id = '00000000-0000-4000-8000-0000002580d5' where id = '00000000-0000-4000-8000-0000002580c1';
create temp table choix on commit drop as select null::jsonb as j;
grant select, update on choix to authenticated;
select tests.connecte('lecture_a');
select is((select string_agg((e ->> 'slug') || case when (e ->> 'present')::boolean then '' else '?' end, ' ' order by o) from jsonb_array_elements(public.gestion_rayons_a_choisir(tests.id('A'))) with ordinality x(e, o)),
  'femme homme chaussures enfant?', 'personne n''y a touché : les rayons du premier niveau, et « Enfant » en plus');
select throws_ok($$ select public.gestion_choisir_rayons(tests.id('A'), '{femme}') $$, null, null, 'choisir revient au propriétaire ou à l''administrateur');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_choisir_rayons(tests.id('A'), '{}') $$, null, 'Gardez au moins un rayon', 'il en faut un');
update choix set j = public.gestion_choisir_rayons(tests.id('A'), '{femme,enfant}');
select is((select j -> 'retires' ->> 0 from choix), 'Homme', '« Homme » s''en va');
select is((select string_agg(slug, ' ' order by coalesce(parent_id::text, id::text) = id::text desc, position, slug) from public.categories where boutique_id = tests.id('A') and parent_id is null), 'femme chaussures enfant',
  'Femme reste, Enfant arrive ; Chaussures, qui a un article, reste même non choisi');
select is((select count(*)::int from public.categories where boutique_id = tests.id('A') and slug = 'chemises'), 0, 'les sous-rayons d''Homme partent avec lui, ils ne montent pas d''un niveau');
select is((select string_agg(nom_fr, ', ' order by position) from public.categories where boutique_id = tests.id('A') and parent_id = (select id from public.categories where boutique_id = tests.id('A') and slug = 'enfant')),
  'Fille, Garçon, Bébé', 'Enfant arrive avec ses sous-rayons');
select is(public.gestion_rayons_a_choisir(tests.id('A')), null, 'choisi une fois : on ne le redemande plus');
select throws_ok($$ select public.gestion_choisir_rayons(tests.id('A'), '{femme}') $$, null, 'Vos rayons sont déjà les vôtres : changez-les un par un', 'ni ne le refait par mégarde');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_rayons_a_choisir(tests.id('A')) $$, null, null, 'la boutique d''un autre : rien');
select tests.anonyme();
select throws_ok($$ select public.gestion_rayons_a_choisir(tests.id('A')) $$, '42501', null, 'ni un visiteur');
select throws_ok($$ select public.gestion_choisir_rayons(tests.id('A'), '{femme}') $$, '42501', null, 'qui ne choisit rien non plus');

select * from finish();
rollback;
