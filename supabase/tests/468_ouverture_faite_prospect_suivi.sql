-- =====================================================================
-- 468 · Ouvrir la boutique résout sa demande d'ouverture ; le message du
--       prospect se relit sur la fiche de la boutique (console N128)
-- =====================================================================
begin;
\ir outils.psql

select plan(18);

create function pg_temp.etat(p_sujet text) returns text language sql as $$
  select t.etat from plateforme.tickets t where t.boutique_id = tests.id('A') and t.sujet = p_sujet $$;
create function pg_temp.demande(p_etat text default 'ouvert') returns void language sql as $$
  delete from plateforme.tickets where boutique_id = tests.id('A');
  insert into plateforme.tickets (boutique_id, sujet, categorie, etat) values (tests.id('A'), 'Ouvrir ma boutique au public', 'question', p_etat), (tests.id('A'), 'Une autre question', 'question', 'ouvert') $$;

-- Ouverte pour l'équipe d'abord, puis au public : la page d'attente se lève.
update plateforme.boutiques set statut = 'en_preparation', ouverte_le = null, demonstration = false where id = tests.id('A');
select pg_temp.demande();
insert into plateforme.maintenances (boutique_id, message) values (tests.id('A'), 'Ouverture prochaine : la boutique se prépare.') on conflict (boutique_id) do nothing;
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(pg_temp.etat('Ouvrir ma boutique au public'), 'ouvert', 'ouverte pour l''équipe seulement : elle attend toujours');
select is((select ouverte_le from plateforme.boutiques where id = tests.id('A')), null, 'le public ne la voit pas encore');
delete from plateforme.maintenances where boutique_id = tests.id('A');
select isnt((select ouverte_le from plateforme.boutiques where id = tests.id('A')), null, 'ouverte au public');
select is(pg_temp.etat('Ouvrir ma boutique au public'), 'resolu', 'sa demande est faite');
select is(pg_temp.etat('Une autre question'), 'ouvert', 'ses autres questions attendent encore une réponse');
select is(private.ouverture_demandee(tests.id('A')), null, '« À surveiller » n''en parle plus');
select is((select m.evenement || ' ' || m.cote from plateforme.ticket_messages m join plateforme.tickets t on t.id = m.ticket_id where t.boutique_id = tests.id('A')), 'resolu skanecom', 'le fil le dit');
select is((select count(*) from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'ticket.resoudre' and apres ->> 'par' = 'ouverture'), 1::bigint, 'le journal aussi, une fois');

-- Ouverte d'un coup, la demande en attente d'une réponse.
update plateforme.boutiques set statut = 'en_preparation', ouverte_le = null where id = tests.id('A');
select pg_temp.demande('attente');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(pg_temp.etat('Ouvrir ma boutique au public'), 'resolu', 'ouverte d''un coup : pareil');
-- Une suspension levée n'est pas une ouverture.
select pg_temp.demande();
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(pg_temp.etat('Ouvrir ma boutique au public'), 'ouvert', 'une boutique rouverte après une suspension ne touche à aucun ticket');

-- ---------------------------------------------------------------------
-- Le prospect
-- ---------------------------------------------------------------------
select tests.service();
select is(public.console_prospect_de(tests.id('admin_plateforme'), tests.id('A')), null, 'aucun prospect derrière cette boutique');
create temporary table p468 as select (public.site_demander('Dar Amel', 'Amel', '+21620111222', null, null, 'Sousse', 'L''Aïd est dans dix jours', null, 'essai-468') ->> 'prospect')::uuid as id;
grant all on p468 to service_role;
select public.console_lier_prospect(tests.id('admin_plateforme'), (select id from p468), tests.id('A'));
select matches(public.console_prospect_de(tests.id('admin_plateforme'), tests.id('A')) ->> 'note', 'L''Aïd est dans dix jours', 'sa boutique créée, son message se relit');
select is(public.console_prospect_de(tests.id('admin_plateforme'), tests.id('A')) ->> 'source', 'site', 'et d''où il venait');
select isnt(public.console_prospect_de(tests.id('admin_plateforme'), tests.id('A')) ->> 'le', null, 'et quand');
select is(public.console_prospect_de(tests.id('admin_plateforme'), tests.id('B')), null, 'pas chez une autre');
select throws_ok(format('select public.console_prospect_de(%L, %L)', tests.id('proprio_a'), tests.id('A')), '42501', null, 'un commerçant ne le lit pas');
reset role;
select ok(has_function_privilege('service_role', 'public.console_prospect_de(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'public.console_prospect_de(uuid,uuid)', 'execute'), 'à la console seulement');
select ok(not has_function_privilege('service_role', 'private.ouverture_faite(uuid)', 'execute'), 'et l''ouverture ne se simule pas');

select * from finish();
rollback;
