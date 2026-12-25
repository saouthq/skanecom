-- =====================================================================
-- 372 · L'ouverture demandée se voit, le matricule de la boutique est repris
--       (console, N098)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

create function pg_temp.ligne(p_nom text) returns jsonb language sql as $$
  select l from jsonb_array_elements(public.console_pilotage()) l where (l ->> 'id')::uuid = tests.id(p_nom)
$$;
create function pg_temp.contact(p_nom text) returns jsonb language sql as $$
  select public.console_contact(tests.id('admin_plateforme'), tests.id(p_nom))
$$;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'legal.matricule_fiscal';
delete from plateforme.contacts_boutiques where boutique_id = tests.id('A');

reset role; select tests.service();
-- La demande d'ouverture -------------------------------------------------
select ok(pg_temp.ligne('A') ? 'ouverture_demandee', 'le pilotage dit la demande d''ouverture');
select is(pg_temp.ligne('A') -> 'ouverture_demandee', 'null'::jsonb, 'personne n''a rien demandé');

reset role;
insert into plateforme.tickets (boutique_id, sujet, categorie, ouvert_le) values
  (tests.id('A'), 'Une autre question', 'question', now() - interval '3 days'),
  (tests.id('A'), 'Ouvrir ma boutique au public', 'question', now() - interval '2 hours');
select tests.service();
select is((pg_temp.ligne('A') #>> '{ouverture_demandee,le}')::timestamptz, now() - interval '2 hours', 'sa demande, et depuis quand');
reset role;
select is((select numero from plateforme.tickets where boutique_id = tests.id('A') and sujet = 'Ouvrir ma boutique au public'),
  (pg_temp.ligne('A') #>> '{ouverture_demandee,numero}')::integer, 'le numéro du ticket, pour l''ouvrir');
select is(pg_temp.ligne('B') -> 'ouverture_demandee', 'null'::jsonb, 'une autre boutique n''en est pas touchée');
update plateforme.tickets set etat = 'attente' where boutique_id = tests.id('A') and sujet = 'Ouvrir ma boutique au public';
select is(pg_temp.ligne('A') -> 'ouverture_demandee', 'null'::jsonb, 'SkanEcom a répondu : c''est à la boutique');

-- Le matricule -----------------------------------------------------------
select tests.service();
select is(pg_temp.contact('A'), null, 'rien de noté, rien de rempli : rien');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.matricule_fiscal', '" 1234567A/M/000 "');
select tests.service();
select is(pg_temp.contact('A') ->> 'matricule_boutique', '1234567A/M/000', 'la boutique l''a rempli : la fiche le reprend');
select is(pg_temp.contact('A') ->> 'nom', null, 'sans rien inventer du reste');
select lives_ok($$ select public.console_enregistrer_contact(tests.id('admin_plateforme'), tests.id('A'), '{"nom": "Rim", "matricule": "7654321/B/N/000"}') $$,
  'la console note un autre matricule');
select is(pg_temp.contact('A') ->> 'matricule', '7654321/B/N/000', 'les deux se lisent');
select is((select x ->> 'matricule' from jsonb_array_elements(public.console_contacts(tests.id('admin_plateforme'))) x where (x ->> 'id')::uuid = tests.id('A')),
  '1234567A/M/000', 'la liste prend celui de la boutique, comme la facture');

select * from finish();
rollback;
