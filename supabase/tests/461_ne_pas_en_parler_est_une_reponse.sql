-- =====================================================================
-- 461 · « Puis-je ouvrir le colis avant de payer ? » : « ne pas en parler »
--       est une réponse, et se garde (alpha, clients N077 ;
--       …_ne_pas_en_parler_est_une_reponse)
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

delete from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.ouvrir_colis';
update plateforme.boutiques set statut = 'active' where id = tests.id('A');

create function pg_temp.garde() returns text language sql security definer as $$
  select coalesce(max(valeur #>> '{}'), 'aucune ligne') from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.ouvrir_colis'
$$;
create function pg_temp.vue() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_reglages(tests.id('A')) -> 'reglages') x where x ->> 'cle' = 'livraison.ouvrir_colis'
$$;
create function pg_temp.vitrine() returns text language sql as $$
  select coalesce(public.boutique_publique('essai-a') #>> '{configuration,reglages,livraison.ouvrir_colis}', 'non_precise')
$$;
create function pg_temp.dernier(p_cote text) returns jsonb language sql security definer as $$
  select case p_cote when 'avant' then j.avant else j.apres end -> 'livraison.ouvrir_colis' from plateforme.journal_audit j
   where j.boutique_id = tests.id('A') and j.action like 'reglages%' order by j.id desc limit 1
$$;

select tests.connecte('proprio_a');
select is(pg_temp.vue() ->> 'personnalise', 'false', 'personne n''a répondu : la question attend');
select is(pg_temp.vitrine(), 'non_precise', 'et la vitrine n''en dit rien');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.ouvrir_colis": "non_precise"}'), 1, '« ne pas en parler » s''enregistre');
select is(pg_temp.garde(), 'non_precise', 'et se garde');
select is(pg_temp.vue() ->> 'personnalise', 'true', 'la question ne se repose plus');
select is(pg_temp.vitrine(), 'non_precise', 'la vitrine n''en dit toujours rien');
select is(pg_temp.dernier('avant'), 'null'::jsonb, 'le journal : pas encore dit, avant');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.ouvrir_colis": "non_precise"}'), 0, 'la même réponse deux fois : rien ne change');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.ouvrir_colis": "oui"}'), 1, 'elle change d''avis : oui');
select is(pg_temp.vitrine(), 'oui', 'la vitrine le dit');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.ouvrir_colis": "non_precise"}'), 1, 'puis se tait de nouveau');
select is(pg_temp.garde(), 'non_precise', 'sa réponse est toujours là');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.adresse_expediteur": ""}'), 0, 'les autres réglages : la valeur d''office ne laisse toujours pas de ligne');

select * from finish();
rollback;
