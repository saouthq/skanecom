-- =====================================================================
-- 194 · La mise en place dit l'état réel du paiement en ligne
--       (migration …_mise_en_place_konnect, revue de Luna n° 2, G9).
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

create function pg_temp.konnect() returns text language sql as $$
  select e -> 'detail' ->> 'konnect' from jsonb_array_elements(public.console_mise_en_place(tests.id('A')) -> 'etapes') e
   where e ->> 'cle' = 'branchements'
$$;

delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'paiement_en_ligne';
select is(pg_temp.konnect(), null, 'module éteint : rien n''est dit du paiement en ligne');

insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'paiement_en_ligne', true)
  on conflict (boutique_id, module) do update set actif = true;
select is(pg_temp.konnect(), 'a_brancher', 'module allumé sans compte : « à brancher », pas « actif »');

insert into plateforme.konnect_comptes (boutique_id, wallet_id, cle_chiffree, cle_fin, mode)
  values (tests.id('A'), 'portefeuille01', repeat('x', 24), '1234', 'essai');
select is(pg_temp.konnect(), 'eteint', 'compte branché, paiement pas allumé par la boutique : « éteint »');

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.konnect_actif', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select is(pg_temp.konnect(), 'actif_essai', 'allumé sur un compte d''essai : « actif, en essai »');

update plateforme.konnect_comptes set mode = 'reel' where boutique_id = tests.id('A');
select is(pg_temp.konnect(), 'actif', 'allumé sur le compte réel : « actif »');

select * from finish();
rollback;
