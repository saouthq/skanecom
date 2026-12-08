-- =====================================================================
-- 228 · Le rapport mensuel de Google au propriétaire (réglage
--       seo.rapport_mensuel, éteint par défaut ; …_search_console) : dû
--       une fois le mois écoulé relevé jusqu'à son dernier jour, jamais
--       sans relevé, une fois par mois
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

-- Le mois écoulé et celui d'avant, à Tunis (comme la base les calcule).
create temp table m as select
  (date_trunc('month', (now() at time zone 'Africa/Tunis')::date) - interval '1 month')::date as mois,
  (date_trunc('month', (now() at time zone 'Africa/Tunis')::date) - interval '1 day')::date as fin,
  (date_trunc('month', (now() at time zone 'Africa/Tunis')::date) - interval '2 month')::date as avant;
grant select on m to service_role;

-- A est relevée depuis le début du mois d'avant, jusqu'au deuxième jour de ce mois-ci.
insert into public.search_console_etats (boutique_id, etat, propriete, essai_le, releve_le, au, historique_depuis)
select tests.id('A'), 'reliee', 'sc-domain:essai-a.test', now(), now(), m.fin + 2, m.avant from m;
insert into public.search_console_jours (boutique_id, jour, clics, apparitions, position, nom_clics, nom_apparitions, nom_position)
select tests.id('A'), d::date, case when d::date >= m.mois then 3 else 1 end, 30, 6, 1, 4, 1.2
  from m, generate_series(m.avant, m.fin, interval '1 day') d;

create function pg_temp.du_a() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.search_console_rapports_dus(20)) x where x #>> '{boutique,id}' = tests.id('A')::text
$$;

-- ---------------------------------------------------------------------
-- Éteint par défaut, allumé par la boutique
-- ---------------------------------------------------------------------
select tests.service();
select is(pg_temp.du_a(), null, 'seo.rapport_mensuel éteint (défaut) : aucun rapport dû, même relevée');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.rapport_mensuel', 'true');
select tests.service();
select isnt(pg_temp.du_a(), null, 'seo.rapport_mensuel allumé : le rapport du mois écoulé est dû');
select is(pg_temp.du_a() ->> 'mois', (select mois::text from m), 'pour le mois écoulé');
select is(pg_temp.du_a() -> 'a', '["proprio_a@tests.skanecom.local"]'::jsonb, 'au propriétaire seul');
select is(pg_temp.du_a() #>> '{chiffres,clics}', (select (3 * (fin - mois + 1))::text from m), 'les clics du mois, tels que relevés');
select is(pg_temp.du_a() #>> '{chiffres,position}', '6.0', 'la position du mois');
select is(pg_temp.du_a() #>> '{precedent,clics}', (select (mois - avant)::text from m), 'et le mois d''avant, relevé, pour comparer');
reset role;

-- ---------------------------------------------------------------------
-- Jamais sans relevé, ni avant que Google ait fini de compter
-- ---------------------------------------------------------------------
update public.search_console_etats set historique_depuis = (select mois + 3 from m) where boutique_id = tests.id('A');
select tests.service();
select is(pg_temp.du_a() -> 'precedent', 'null'::jsonb, 'suivie depuis ce mois-ci : pas de comparaison inventée');
select is(pg_temp.du_a() ->> 'suivi_depuis', (select (mois + 3)::text from m), 'et l''e-mail dit depuis quand');
reset role;
update public.search_console_etats set au = (select fin - 1 from m) where boutique_id = tests.id('A');
select tests.service();
select is(pg_temp.du_a(), null, 'Google n''a pas fini de compter le dernier jour du mois : pas encore');
reset role;
update public.search_console_etats set au = (select fin + 2 from m) where boutique_id = tests.id('A');
delete from public.search_console_jours where boutique_id = tests.id('A') and jour >= (select mois from m);
select tests.service();
select is(pg_temp.du_a(), null, 'aucun relevé dans le mois : aucun e-mail (rien d''inventé)');
reset role;
insert into public.search_console_jours (boutique_id, jour, clics, apparitions, position)
select tests.id('A'), d::date, 3, 30, 6 from m, generate_series(m.mois, m.fin, interval '1 day') d;
update plateforme.membres set actif = false where boutique_id = tests.id('A') and role = 'proprietaire';
select tests.service();
select is(pg_temp.du_a(), null, 'aucun propriétaire en activité : personne à qui l''envoyer');
reset role;
update plateforme.membres set actif = true where boutique_id = tests.id('A') and role = 'proprietaire';
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select tests.service();
select is(pg_temp.du_a(), null, 'une démonstration : jamais');
reset role;
update plateforme.boutiques set demonstration = false where id = tests.id('A');

-- ---------------------------------------------------------------------
-- Une fois par mois ; un envoi refusé se retente trois fois
-- ---------------------------------------------------------------------
select tests.service();
select lives_ok(format($$ select public.search_console_rapport_noter(%L, %L, 0, 'le fournisseur refuse') $$, tests.id('A'), (select mois from m)),
  'un envoi refusé se note');
select isnt(pg_temp.du_a(), null, 'et se retente au tour suivant');
select public.search_console_rapport_noter(tests.id('A'), (select mois from m), 0, 'le fournisseur refuse');
select public.search_console_rapport_noter(tests.id('A'), (select mois from m), 0, 'le fournisseur refuse');
select is(pg_temp.du_a(), null, 'trois refus : on s''arrête (la console le voit)');
reset role;
delete from public.search_console_rapports where boutique_id = tests.id('A');
select tests.service();
select public.search_console_rapport_noter(tests.id('A'), (select mois + 14 from m), 1, null);
select is(pg_temp.du_a(), null, 'parti : plus dû ce mois-ci');
reset role;
select is((select mois || ' ' || destinataires || ' ' || (envoye_le is not null) from public.search_console_rapports where boutique_id = tests.id('A')),
  (select mois::text from m) || ' 1 true', 'noté pour le mois (le premier jour), avec le nombre de destinataires');
select tests.connecte('lecture_a');
select is((select count(*)::int from public.search_console_rapports where boutique_id = tests.id('A')), 1, 'l''équipe le voit');
reset role;
select ok(not has_function_privilege('authenticated', 'public.search_console_rapports_dus(integer)', 'execute')
          and not has_function_privilege('anon', 'public.search_console_rapport_noter(uuid, date, integer, text)', 'execute'),
  'les rapports : au serveur seul (les adresses des propriétaires n''en sortent pas)');

select * from finish();
rollback;
