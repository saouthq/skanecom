-- =====================================================================
-- 379 · Le tableau des formules du site se comprend seul (console, S1)
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

create temp table lu as
  select d ->> 'code' as code, d ->> 'libelle' as libelle, d ->> 'description' as description
    from jsonb_array_elements(public.site_contenu() -> 'droits') d;

select results_eq($$ select code from lu where libelle ~* 'factur' order by code $$, $$ values ('commande.facture_societe'::text), ('module.skanfact'::text) $$,
  'deux fonctions de facture dans les formules (la troisième est dans toutes)');
select matches((select libelle from lu where code = 'commande.facture_societe'), 'demande', 'l''une est une demande du client');
select matches((select libelle from lu where code = 'module.skanfact'), 'toutes seules', 'l''autre, les factures qui se font sans rien toucher');
select is((select count(*)::int from lu where coalesce(btrim(description), '') = ''), 0, 'chaque fonction s''explique en une phrase');
select is((select string_agg(code, ', ' order by code) from lu where libelle || ' ' || description ~* '(tunnel|variante|déclinaison|conversion|compte marchand|ventes associées|consentement|le commerçant)'), null,
  'sans un mot à nous');

select * from finish();
rollback;
