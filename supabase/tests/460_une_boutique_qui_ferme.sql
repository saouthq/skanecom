-- =====================================================================
-- 460 · Une boutique qui ferme : elle le dit à ses clients la dernière
--       semaine, et fermée elle ne se relance plus (alpha, console N128 ;
--       …_fermee_ne_se_relance_plus, …_la_vitrine_dit_qu_elle_ferme)
-- =====================================================================
begin;
\ir outils.psql

select plan(23);

select tests.cree_utilisateur('admin460');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin460'), 'super_admin');
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.passe(p_statut text) returns void language sql security definer as $$
  update plateforme.boutiques set statut = p_statut::plateforme.statut_boutique, ouverte_le = coalesce(ouverte_le, now()) where id = tests.id('A') $$;
create function pg_temp.peut() returns jsonb language sql security definer as $$ select private.demandes_pour_acheteur(c) -> 'peut_dire' from public.commandes c where c.id = tests.id('commande_a') $$;
create function pg_temp.dit() returns text language sql as $$ select public.boutique_publique('essai-a') ->> 'ferme_le' $$;
create function pg_temp.dans(n integer) returns date language sql security definer as $$ select private.jour_tunis() + n $$;

-- ---------------------------------------------------------------------
-- 1. Fermée : « la relancer » disparaît, « lui écrire » prend sa place
-- ---------------------------------------------------------------------
select pg_temp.passe('active');
update public.commandes set created_at = now() - interval '5 days' where id = tests.id('commande_a');
select ok(pg_temp.peut() ? 'relance' and not pg_temp.peut() ? 'message', 'ouverte et silencieuse : il la relance');
select pg_temp.passe('suspendue');
select ok(pg_temp.peut() ? 'relance', 'suspendue, elle peut rouvrir : la relance reste, et ouvre l''annulation');
select pg_temp.passe('fermee');
select ok(not pg_temp.peut() ? 'relance', 'fermée : plus de « La boutique tarde : la relancer »');
select ok(pg_temp.peut() ? 'message', 'il lui écrit à la place');
select is((select private.demande_refusee(c, 'relance') from public.commandes c where c.id = tests.id('commande_a')), 'fermee', 'et la base dit pourquoi à une page restée ouverte');
select is((select private.annulable_des(c) <= now() from public.commandes c where c.id = tests.id('commande_a')), true, 'pas confirmée : elle s''annule sans relance');
select tests.connecte('client_a');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "relance"}'), '{"ok": false, "raison": "fermee"}'::jsonb, 'une relance forcée est refusée');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "message", "message": "Et ma commande ?"}') ->> 'ok', 'true', 'son message part');
reset role;
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'relance'), 0, 'aucune relance écrite');

-- ---------------------------------------------------------------------
-- 2. Elle ferme à une date : ses clients le lisent la dernière semaine
-- ---------------------------------------------------------------------
select pg_temp.passe('active');
select is(pg_temp.dit(), null, 'rien de prévu : la vitrine ne dit rien');
insert into plateforme.fermetures_prevues (boutique_id, le) values (tests.id('A'), pg_temp.dans(3));
select is(pg_temp.dit(), null, 'une fermeture déjà notée reste muette : personne n''a demandé de l''annoncer');
select tests.connecte('proprio_a');
select ok(public.gestion_suspension(tests.id('A')) ? 'annoncee_des' and public.gestion_suspension(tests.id('A')) ->> 'annoncee_des' is null, 'et le commerçant ne lit pas le contraire');
reset role;
-- L'ancienne console, à cinq paramètres.
set role service_role;
select lives_ok(format($$ select public.console_prevoir_fermeture(p_acteur => %L, p_boutique_id => %L, p_le => %L, p_message => null, p_prevenir => true) $$, tests.id('admin460'), tests.id('A'), pg_temp.dans(3)), 'l''ancienne console note toujours une date');
select is(pg_temp.dit(), null, 'sans l''annoncer');
select public.console_prevoir_fermeture(tests.id('admin460'), tests.id('A'), pg_temp.dans(7), null, true, true);
select is(pg_temp.dit(), pg_temp.dans(7)::text, 'annoncée, sept jours avant');
select public.console_prevoir_fermeture(tests.id('admin460'), tests.id('A'), pg_temp.dans(8), null, true, true);
select is(pg_temp.dit(), null, 'huit jours avant : trop tôt');
select public.console_prevoir_fermeture(tests.id('admin460'), tests.id('A'), pg_temp.dans(0), null, true, true);
select is(pg_temp.dit(), pg_temp.dans(0)::text, 'le dernier jour, encore');
select is(public.console_depart(tests.id('admin460'), tests.id('A')) #>> '{prevue,annoncer}', 'true', 'la page de départ montre le choix');
reset role;
select tests.connecte('proprio_a');
select is(public.gestion_suspension(tests.id('A')) ->> 'annoncee_des', pg_temp.dans(0)::text, 'le commerçant sait que ses clients le lisent, et depuis quel jour');
reset role;
update plateforme.fermetures_prevues set le = pg_temp.dans(-1) where boutique_id = tests.id('A');
select is(pg_temp.dit(), null, 'ce jour passé, la boutique ferme : la phrase ne traîne pas');
select is(has_function_privilege('anon', 'public.console_prevoir_fermeture(uuid, uuid, date, text, boolean, boolean)', 'execute'), false, 'un visiteur ne ferme personne');
select is(has_function_privilege('authenticated', 'public.console_prevoir_fermeture(uuid, uuid, date, text, boolean, boolean)', 'execute'), false, 'un commerçant non plus');
select is((select count(*)::int from pg_proc where proname = 'console_prevoir_fermeture'), 1, 'une seule fonction : aucun appel n''hésite');

select * from finish();
rollback;
