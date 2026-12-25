-- =====================================================================
-- 404 · Personne n'est validé chez Google : la santé d'une boutique le dit,
--       depuis sa première ouverture ; ce qui manque aux fiches se compte ; le
--       Diagnostic sait quand elle a rouvert (console N115, N118)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

delete from public.commandes where boutique_id = tests.id('A');
delete from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'boutique.statut';
delete from public.reglages where boutique_id = tests.id('A') and cle = 'seo.google_verification';
update plateforme.boutiques set statut = 'active', demonstration = false, created_at = now() - interval '60 days' where id = tests.id('A');
-- (d'avant la date d'ouverture retenue : le journal, puis la naissance, la remplacent)
update plateforme.boutiques set ouverte_le = null where id = tests.id('A');

create function pg_temp.sante() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.console_sante(tests.id('admin_plateforme'))) x where x ->> 'id' = tests.id('A')::text $$;

-- ---------------------------------------------------------------------
-- Son code chez Google
-- ---------------------------------------------------------------------
select is(pg_temp.sante() #>> '{google,valide}', 'false', 'aucun code posé : pas validée');
select is((pg_temp.sante() #>> '{google,depuis}')::timestamptz, now() - interval '60 days', 'jamais passée par « en préparation » : depuis sa naissance');
insert into plateforme.journal_audit (boutique_id, action, cible, at) values
  (tests.id('A'), 'boutique.statut', 'active', now() - interval '50 days'), (tests.id('A'), 'boutique.statut', 'suspendue', now() - interval '9 days'), (tests.id('A'), 'boutique.statut', 'active', now() - interval '2 days');
select is((pg_temp.sante() #>> '{google,depuis}')::timestamptz, now() - interval '50 days', 'suspendue puis rouverte : sa première ouverture');
update plateforme.boutiques set ouverte_le = now() - interval '40 days' where id = tests.id('A');
select is((pg_temp.sante() #>> '{google,depuis}')::timestamptz, now() - interval '40 days', 'le jour où tout le monde l''a vue, quand on le connaît');
select is((pg_temp.sante() ->> 'ouverte_le')::timestamptz, now() - interval '2 days', 'et le silence, lui, se compte toujours de la dernière');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.google_verification', '"  "');
select is(pg_temp.sante() #>> '{google,valide}', 'false', 'des espaces ne sont pas un code');
update public.reglages set valeur = '"abcDEF123456789012345678901234567890-_xyz"' where boutique_id = tests.id('A') and cle = 'seo.google_verification';
select is(pg_temp.sante() #>> '{google,valide}', 'true', 'un code posé : validée');

-- ---------------------------------------------------------------------
-- Le Diagnostic : une vitrine suspendue ne pouvait pas vendre
-- ---------------------------------------------------------------------
select is((public.console_diagnostic(tests.id('admin_plateforme'), tests.id('A')) #>> '{commandes,ouverte_le}')::timestamptz, now() - interval '2 days', 'le Diagnostic sait quand elle a rouvert');

-- ---------------------------------------------------------------------
-- Ce qui manque aux fiches
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table r as select public.gestion_referencement(tests.id('A')) as d;
reset role;
select ok((select (d ->> 'total')::int from r) > 0, 'des fiches en vente à juger');
select is((select private.referencement_bilan(tests.id('A')) -> 'manques'),
  (select coalesce(jsonb_object_agg(k, v), '{}') from r, jsonb_each(d -> 'manques') as m(k, v) where k in ('photo', 'prix', 'description', 'marque', 'doublon') and v <> '0'::jsonb),
  'les mêmes manques que sur l''écran de la boutique, les conseils en moins');
select isnt(private.referencement_bilan(tests.id('A')) -> 'manques', '{}'::jsonb, 'et il en manque');
select is(private.referencement_bilan(gen_random_uuid()), '{"total": 0, "pretes": 0, "manques": {}}', 'une boutique sans fiche : rien, sans erreur');

select * from finish();
rollback;
