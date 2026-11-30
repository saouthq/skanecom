-- =====================================================================
-- 149 · Mon compte : le réglage du mot de passe client
-- =====================================================================
begin;
\ir outils.psql

select plan(3);

select is((select defaut from plateforme.reglages_catalogue where cle = 'compte.mot_de_passe'), 'false'::jsonb,
  'le mot de passe client est coupé par défaut');
select is((select public from plateforme.reglages_catalogue where cle = 'compte.mot_de_passe'), true,
  'la vitrine peut le lire (réglage public)');
select is((private.reglage(tests.id('A'), 'compte.mot_de_passe') #>> '{}')::boolean, false,
  'une boutique qui n''a rien choisi : code seulement');

select * from finish();
rollback;
