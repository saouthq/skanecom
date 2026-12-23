-- =====================================================================
-- 257 · La date des pages légales suit les réglages qu'elles reprennent
--       (…_version_legale)
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

create function tests.version(p_page text) returns date language sql as $$ select public.vitrine_version_legale(tests.id('A'), p_page) $$;
create function tests.trace(p_jours integer, p_action text, p_apres jsonb) returns void language sql security definer set search_path = '' as $$
  insert into plateforme.journal_audit (at, boutique_id, action, apres) values (timestamptz '2026-11-10 12:00+01' + make_interval(days => p_jours), tests.id('A'), p_action, p_apres)
$$;
grant execute on all functions in schema tests to anon, authenticated;
update plateforme.boutiques set created_at = '2026-11-01 09:00+01' where id = tests.id('A');
delete from plateforme.journal_audit where boutique_id = tests.id('A');

select tests.anonyme();
select is(tests.version('conditions-de-vente'), '2026-11-01'::date, 'une boutique neuve : le jour de sa création');
reset role;
select tests.trace(0, 'reglages.modifier', '{"contact.instagram": "@essai"}');
select is(tests.version('conditions-de-vente'), '2026-11-01'::date, 'un réglage que la page ne reprend pas ne la date pas');
select tests.trace(1, 'reglages.zone', '{"frais": 5000}');
select is(tests.version('conditions-de-vente'), '2026-11-11'::date, 'une zone de livraison change : les conditions de vente datent de ce jour');
select is(tests.version('mentions-legales'), '2026-11-01'::date, 'pas les mentions légales');
select tests.trace(2, 'reglages.modifier', '{"legal.raison_sociale": "Essai SARL"}');
select is(tests.version('mentions-legales'), '2026-11-12'::date, 'la raison sociale change : les mentions légales');
select is(tests.version('confidentialite'), '2026-11-12'::date, 'la confidentialité aussi, elle la nomme');
select tests.trace(3, 'reglages.modifier', '{"vitrine.statistiques": true}');
select is(tests.version('confidentialite'), '2026-11-13'::date, 'la mesure d''audience : la confidentialité seule');
select is(tests.version('conditions-de-vente'), '2026-11-12'::date, 'pas les conditions de vente');
select is(public.vitrine_version_legale(gen_random_uuid(), 'conditions-de-vente'), null, 'une boutique inconnue : rien');

select * from finish();
rollback;
