-- =====================================================================
-- 188 · L'état d'une boutique par son nom court (l'annuaire de la vitrine)
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

-- Un visiteur ne lit pas plateforme.boutiques : le nom court et le nom de A, relevés avant.
select set_config('essai.slug_a', (select slug from plateforme.boutiques where id = tests.id('A')), true);
select set_config('essai.nom_a', (select nom from plateforme.boutiques where id = tests.id('A')), true);

select tests.anonyme();
select is((select statut from public.etat_boutique(current_setting('essai.slug_a'))), 'active',
  'un visiteur lit qu''une boutique ouverte est ouverte');
select is((select count(*)::int from public.etat_boutique('une-boutique-qui-n-existe-pas')), 0, 'un nom inconnu : aucune ligne');
select tests.service();
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.anonyme();
select is((select statut from public.etat_boutique(current_setting('essai.slug_a'))), 'suspendue',
  'suspendue depuis : la vitrine le lit aussitôt');
select is((select nom from public.etat_boutique(upper(current_setting('essai.slug_a')) || ' ')),
  current_setting('essai.nom_a'), 'son nom, pour l''écran « momentanément fermée » (casse et espaces ignorés)');
select is((select count(*)::int from information_schema.routine_privileges
            where routine_schema = 'public' and routine_name = 'etat_boutique' and grantee = 'PUBLIC'), 0, 'pas de droit donné à tous par défaut');

select * from finish();
rollback;
