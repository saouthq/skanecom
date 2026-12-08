-- =====================================================================
-- 240 · La rédaction par l'IA vue de la console (…_redaction_claude) :
--       l'usage du jour et des trente jours, le coût estimé, les boutiques
--       qui l'emploient, et la limite par boutique et par jour.
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

reset role;
insert into plateforme.administrateurs (user_id, role) values (tests.cree_utilisateur('support_plateforme'), 'support');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'redaction'), (tests.id('B'), 'redaction');
-- Aujourd'hui : A en a demandé 12 (1 refusée), B 3 ; il y a dix jours, A 40 ; il y a quarante jours, A 500 (hors des trente jours).
insert into private.redaction_usage (boutique_id, jour, propositions, refusees, jetons_entree, jetons_sortie, jetons_cache, cout_micro_usd, modele, derniere_le) values
  (tests.id('A'), private.redaction_jour(),       12, 1, 14000, 4000, 9000, 137800, 'claude-opus-5-5', now()),
  (tests.id('B'), private.redaction_jour(),        3, 0,  3500, 1000,    0,  34000, 'claude-opus-5-5', now() - interval '1 hour'),
  (tests.id('A'), private.redaction_jour() - 10,  40, 2, 46000, 13000, 30000, 450000, 'claude-sonnet-5-5', now() - interval '10 days'),
  (tests.id('A'), private.redaction_jour() - 40, 500, 0, 1, 1, 0, 9999999, 'claude-opus-5-5', now() - interval '40 days');
insert into private.redaction_propositions (boutique_id, produit_id, titre, description, decision, decide_le) values
  (tests.id('A'), tests.id('produit_a'), 'T1', 'D1', 'acceptee', now()),
  (tests.id('A'), tests.id('produit_a'), 'T2', 'D2', 'retouchee', now()),
  (tests.id('A'), tests.id('produit_a'), 'T3', 'D3', 'ecartee', now()),
  (tests.id('A'), tests.id('produit_a'), 'T4', 'D4', null, null);

-- Le jeu de démo peut en ouvrir d'autres (Maymar) : on compte ce que la base tient.
create temp table ouvertes as select count(*)::int as n from plateforme.modules_actifs where module = 'redaction' and actif;
grant select on ouvertes to service_role;

-- ---------------------------------------------------------------------
-- L'usage, pour l'équipe SkanEcom
-- ---------------------------------------------------------------------
select tests.service();
create temp table u as select public.console_redaction(tests.id('admin_plateforme')) as j;
select is((select (j ->> 'limite')::int from u), 100, 'la limite par défaut : 100');
select is((select (j ->> 'boutiques_ouvertes')::int from u), (select n from ouvertes), 'les boutiques qui ont le module (A, B, et celles du jeu de démo)');
select is((select j -> 'aujourdhui' from u),
  '{"propositions": 15, "refusees": 1, "jetons_entree": 17500, "jetons_sortie": 5000, "jetons_cache": 9000, "cout_micro_usd": 171800}'::jsonb,
  'aujourd''hui : toutes les boutiques additionnées');
select is((select (j #>> '{trente_jours,propositions}')::int from u), 55, 'sur trente jours : 55 (le compte d''il y a quarante jours n''y est pas)');
select is((select (j #>> '{trente_jours,cout_micro_usd}')::bigint from u), 621800::bigint, 'et le coût estimé des trente jours');
select is((select j -> 'relues' from u), '{"acceptees": 1, "retouchees": 1, "ecartees": 1, "en_attente": 1}'::jsonb,
  'ce que les commerçants ont fait des propositions en lot');
select is((select j ->> 'modele' from u), 'claude-opus-5-5', 'le dernier modèle employé');
select is((select jsonb_agg(b ->> 'nom') from u, jsonb_array_elements(j -> 'boutiques') b), '["Essai A", "Essai B"]'::jsonb,
  'les boutiques, celle qui en demande le plus d''abord');
select is((select j #> '{boutiques,0}' from u) - 'slug' - 'demonstration',
  '{"nom": "Essai A", "aujourdhui": 12, "propositions": 52, "refusees": 3, "cout_micro_usd": 587800}'::jsonb,
  'pour chacune : aujourd''hui, les trente jours, les refus, le coût');
select is(public.console_redaction(tests.id('support_plateforme')) ->> 'limite', '100', 'un membre de l''équipe SkanEcom lit l''usage');
select throws_ok(format($$ select public.console_redaction(%L) $$, tests.id('proprio_a')), '42501', null,
  'un commerçant ne lit pas l''usage de la plateforme, même par le serveur');

-- ---------------------------------------------------------------------
-- La limite : super-administrateur, bornée, au journal
-- ---------------------------------------------------------------------
select is(public.console_regler_redaction(tests.id('admin_plateforme'), 30), 30, 'le super-administrateur règle 30 par jour');
select is(public.console_redaction(tests.id('admin_plateforme')) ->> 'limite', '30', 'la console relit la nouvelle limite');
reset role;
select is((select apres from plateforme.journal_audit where action = 'plateforme.redaction' order by id desc limit 1),
  '{"par_jour": 30}'::jsonb, 'au journal, avec la valeur d''avant et celle d''après');
select tests.connecte('proprio_a');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'restantes')::int, 18, 'la boutique le voit aussitôt : 18 restantes sur 30');
select tests.service();
select throws_like(format($$ select public.console_regler_redaction(%L, 1001) $$, tests.id('admin_plateforme')),
  'De 0 (suspendue) à 1 000%', 'plus de 1 000 : refusé');
select is(public.console_regler_redaction(tests.id('admin_plateforme'), 0), 0, '0 : la rédaction est suspendue partout (sans toucher à la clé)');
select throws_ok(format($$ select public.console_regler_redaction(%L, 50) $$, tests.id('support_plateforme')), '42501', null,
  'un membre de l''équipe SkanEcom qui n''est pas super-administrateur ne la change pas');

reset role;
select ok(not has_function_privilege('authenticated', 'public.console_redaction(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.console_regler_redaction(uuid, integer)', 'execute')
          and has_function_privilege('service_role', 'public.console_regler_redaction(uuid, integer)', 'execute'),
  'les deux fonctions ne s''ouvrent qu''au serveur de la console');

select * from finish();
rollback;
