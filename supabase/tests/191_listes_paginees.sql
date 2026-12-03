-- =====================================================================
-- 191 · Les dernières listes du backoffice paginées en base
--       (migration …_listes_paginees) : devis, comptes pro, paniers
--       abandonnés, tickets (boutique et console), fiches à corriger.
--       Chacune rend « total » et une page, bornée et stable.
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

delete from plateforme.tickets;

-- ---------------------------------------------------------------------
-- Les tickets de la boutique : cinq ouverts, lus deux par deux
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_ouvrir_ticket(tests.id('A'), 'Sujet numéro ' || n, 'probleme', 'Un message assez long pour être accepté, le numéro ' || n)
  from generate_series(1, 5) n;

create temp table pages on commit drop as
  select n as page, public.gestion_tickets(tests.id('A'), 'en_cours', 2, (n - 1) * 2) as r from generate_series(1, 4) n;
grant select on pages to authenticated, service_role;

select is((select (r ->> 'total')::int from pages where page = 1), 5, 'la liste dit combien de tickets elle compte en tout');
select is((select jsonb_array_length(r -> 'tickets') from pages where page = 1), 2, 'une page de deux');
select is((select jsonb_array_length(r -> 'tickets') from pages where page = 3), 1, 'la dernière page porte le reste');
select is((select jsonb_array_length(r -> 'tickets') from pages where page = 4), 0, 'au-delà : rien, sans erreur');
select is((select count(distinct t ->> 'numero')::int from pages, jsonb_array_elements(r -> 'tickets') t), 5,
  'les pages se suivent sans doublon ni oubli');
select is((select (r -> 'compteurs' ->> 'en_cours')::int from pages where page = 3), 5, 'le compteur de l''onglet reste celui de toute la liste');
select is(jsonb_array_length(public.gestion_tickets(tests.id('A'), 'en_cours', 0, -3) -> 'tickets'), 1,
  'une limite nulle et un décalage négatif sont ramenés à une ligne depuis le début');
select is(jsonb_array_length(public.gestion_tickets(tests.id('A')) -> 'tickets'), 5, 'sans rien préciser : la première page de cinquante');
select is((public.gestion_tickets(tests.id('A'), 'resolus') ->> 'total')::int, 0, 'l''autre vue compte les siens');

-- ---------------------------------------------------------------------
-- Les mêmes, vus de la console
-- ---------------------------------------------------------------------
select tests.service();
select is((public.console_tickets(tests.id('admin_plateforme'), 'a_traiter', null, 2, 0) ->> 'total')::int, 5, 'la console compte les cinq');
select is(jsonb_array_length(public.console_tickets(tests.id('admin_plateforme'), 'a_traiter', null, 2, 4) -> 'tickets'), 1,
  'sa troisième page de deux en porte un');
select is((select count(distinct t ->> 'numero')::int
             from generate_series(0, 4, 2) d, jsonb_array_elements(public.console_tickets(tests.id('admin_plateforme'), 'a_traiter', null, 2, d) -> 'tickets') t), 5,
  'ses pages se suivent sans doublon ni oubli');
select throws_ok(format($$ select public.console_tickets(%L, 'a_traiter', null, 2, 0) $$, tests.id('proprio_a')), '42501', null,
  'toujours réservée à l''équipe de la plateforme');

-- ---------------------------------------------------------------------
-- Devis, comptes pro, paniers : le total, et la borne
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select ok(public.gestion_liste_devis(tests.id('A'), 'clos', 1, 0) ? 'total'
          and jsonb_array_length(public.gestion_liste_devis(tests.id('A'), 'clos', 1, 0) -> 'devis') <= 1, 'les devis : un total, une page');
select is((public.gestion_liste_devis(tests.id('A'), 'a_chiffrer') ->> 'total')::int,
          (public.gestion_liste_devis(tests.id('A'), 'a_chiffrer') -> 'compteurs' ->> 'a_chiffrer')::int, 'leur total est celui de l''onglet');
select ok(public.gestion_comptes_pro(tests.id('A'), 'valides', 1, 0) ? 'total'
          and jsonb_array_length(public.gestion_comptes_pro(tests.id('A'), 'valides', 1, 0) -> 'comptes') <= 1, 'les comptes pro : un total, une page');
select is((public.gestion_comptes_pro(tests.id('A'), 'demandes') ->> 'total')::int,
          (public.gestion_comptes_pro(tests.id('A'), 'demandes') -> 'compteurs' ->> 'demandes')::int, 'leur total est celui de l''onglet');
select is((public.gestion_paniers(tests.id('A'), 1, 0) ->> 'total')::int,
          (select ((r -> 'compteurs' ->> 'a_relancer')::int + (r -> 'compteurs' ->> 'relances')::int) from (select public.gestion_paniers(tests.id('A')) as r) x),
  'les paniers : le total est celui des paniers à relancer et relancés');

-- ---------------------------------------------------------------------
-- Les fiches à corriger pour Google : par pages, et par manque
-- ---------------------------------------------------------------------
select cmp_ok(jsonb_array_length(public.gestion_referencement(tests.id('A'), null, 1, 0) -> 'fiches'), '<=', 1, 'les fiches : une page d''une ligne');
select is((public.gestion_referencement(tests.id('A'), 'code_barres') ->> 'a_corriger')::int,
          (public.gestion_referencement(tests.id('A')) -> 'manques' ->> 'code_barres')::int,
  'un manque choisi : la liste compte toutes ses fiches, même celles sans manque plus grave');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_referencement(tests.id('A'), 'code_barres') -> 'fiches') f
                       where not (f -> 'problemes') ? 'code_barres'), 'et ne rend que les siennes');
select throws_ok($$ select public.gestion_referencement(tests.id('A'), 'nimporte') $$, '23514', null, 'un manque inconnu est refusé');

-- ---------------------------------------------------------------------
-- Les droits ont suivi les nouvelles signatures
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.gestion_liste_devis(uuid, text, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_comptes_pro(uuid, text, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_paniers(uuid, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_tickets(uuid, text, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_referencement(uuid, text, integer, integer)', 'execute'),
  'rien pour un visiteur');
select ok(not has_function_privilege('authenticated', 'public.console_tickets(uuid, text, text, integer, integer)', 'execute')
          and has_function_privilege('service_role', 'public.console_tickets(uuid, text, text, integer, integer)', 'execute'),
  'la file de la console reste au service');

select * from finish();
rollback;
