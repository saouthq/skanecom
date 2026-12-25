-- =====================================================================
-- 391 · Une seule recherche d'articles dans le backoffice (alpha, Mourad
--       N090 ; …_une_seule_recherche) : les mots n'ont pas à se suivre
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

insert into public.produits (id, boutique_id, slug, nom_fr, marque) values
  ('00000000-0000-4000-8000-0000003910a1', tests.id('A'), 'ampoule-391', 'Ampoule LED 9 W, culot à vis E27', 'Philips'),
  ('00000000-0000-4000-8000-0000003910a2', tests.id('A'), 'ampoule-b22-391', 'Ampoule LED 9 W, culot B22', 'Philips'),
  ('00000000-0000-4000-8000-0000003910a3', tests.id('A'), 'gant-391', 'Gant de maçon', null);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position) values (tests.id('A'), '00000000-0000-4000-8000-0000003910a3', 'taille', 'Taille', 0);
insert into public.variantes (id, boutique_id, produit_id, sku, code_barres, options, prix_millimes, position) values
  ('00000000-0000-4000-8000-0000003910b1', tests.id('A'), '00000000-0000-4000-8000-0000003910a1', 'K391-27', '6191000003911', '{}', 6500, 0),
  ('00000000-0000-4000-8000-0000003910b2', tests.id('A'), '00000000-0000-4000-8000-0000003910a2', 'K391-22', null, '{}', 6500, 0),
  ('00000000-0000-4000-8000-0000003910b3', tests.id('A'), '00000000-0000-4000-8000-0000003910a3', 'G391-L', null, '{"taille":"Large"}', 12000, 0),
  ('00000000-0000-4000-8000-0000003910b4', tests.id('A'), '00000000-0000-4000-8000-0000003910a3', 'G391-P', null, '{"taille":"Petit"}', 12000, 1);

create function pg_temp.catalogue(q text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'nom', ' | ' order by x ->> 'nom'), '') from jsonb_array_elements(public.gestion_liste_produits(tests.id('A'), 'tous', q) -> 'produits') x;
$$;
create function pg_temp.etat(q text) returns integer language sql as $$ select (public.gestion_etat_stock(tests.id('A'), q) ->> 'total')::int $$;
create function pg_temp.journal(q text) returns integer language sql as $$ select (public.gestion_journal_stock(tests.id('A'), null, 30, q) ->> 'total')::int $$;
create function pg_temp.serie(q text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'sku', ' ' order by x ->> 'sku'), '') from jsonb_array_elements(public.gestion_prix_en_serie(tests.id('A'), null, null, q, null, 10, 'aucun') -> 'lignes') x;
$$;
create function pg_temp.grille(q text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'sku', ' ' order by x ->> 'sku'), '') from jsonb_array_elements(public.gestion_grille(tests.id('A'), q) -> 'lignes') x;
$$;

select tests.connecte('proprio_a');
select public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003910b1":"5","00000000-0000-4000-8000-0000003910b2":"3","00000000-0000-4000-8000-0000003910b3":"2","00000000-0000-4000-8000-0000003910b4":"1"}');

select is(pg_temp.catalogue('ampoule E27'), 'Ampoule LED 9 W, culot à vis E27', 'le catalogue : « ampoule E27 »');
select is(pg_temp.catalogue('E27 ampoules philips'), 'Ampoule LED 9 W, culot à vis E27', 'dans le désordre, au pluriel, avec la marque');
select is(pg_temp.catalogue('ampoule K391-22'), 'Ampoule LED 9 W, culot B22', 'un nom et une référence');
select is(pg_temp.catalogue('gant large'), 'Gant de maçon', 'un nom et une version');
select is(pg_temp.catalogue('gant E27'), '', 'un mot qui n''y est pas : rien');
select is(pg_temp.catalogue('6191000003911'), 'Ampoule LED 9 W, culot à vis E27', 'son code-barres');
select is(pg_temp.etat('ampoule E27'), 1, 'l''état du stock');
select is(pg_temp.etat('macon petit'), 1, 'sans l''accent, avec la taille');
select is(pg_temp.journal('ampoule E27'), 1, 'le journal du stock');
select is(pg_temp.journal('gant'), 2, 'ses deux tailles');
select is(pg_temp.journal('gant large'), 1, 'une seule');
select is(pg_temp.journal('100 %'), 0, 'un signe de pourcentage ne trouve pas tout');
select is(pg_temp.serie('ampoule E27'), 'K391-27', 'les prix en série : l''article cherché, et lui seul');
select is(pg_temp.serie('ampoule philips'), 'K391-22 K391-27', 'par la marque aussi');
select is(pg_temp.grille('ampoule E27'), 'K391-27', 'la grille des prix');
select is(pg_temp.grille('gant petit'), 'G391-P', 'la bonne taille seulement');

reset role;
select ok(private.article_dit('  ', 'Gant', null, null, 'G1', '{}'), 'rien de tapé : tout');
select ok(not private.article_dit('taille', 'Gant de maçon', null, null, 'G391-L', '{"taille":"Large"}'), 'le mot « taille » n''est pas une version');
select ok(private.article_dit('oeillet', 'Œillets de bâche', null, null, 'O1', '{}'), '« oeillet » trouve « Œillets »');
select ok(not has_function_privilege('authenticated', 'private.article_dit(text, text, text, text, text, jsonb, text)', 'execute'), 'une fonction privée');

select * from finish();
rollback;
