-- =====================================================================
-- 238 · La rédaction par l'IA, comptée (…_redaction_claude) : l'état du
--       module pour l'équipe, la limite par boutique et par jour, la
--       réservation avant chaque appel, le coût noté après.
-- =====================================================================
begin;
\ir outils.psql

select plan(34);

create function pg_temp.reserve(p_boutique text, p_n integer) returns text language plpgsql as $$
begin
  return public.gestion_redaction_reserver(tests.id(p_boutique), p_n)::text;
exception when check_violation then
  return 'refus:' || sqlerrm;
end;
$$;
create function pg_temp.compte(p_boutique text) returns private.redaction_usage language sql as $$
  select * from private.redaction_usage where boutique_id = tests.id(p_boutique) and jour = private.redaction_jour()
$$;
grant execute on function pg_temp.reserve(text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- L'état, pour toute l'équipe
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_redaction_etat(tests.id('A')) ->> 'actif', 'false', 'module coupé par défaut : actif = false');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'limite')::int, 100, 'la limite par défaut : 100 propositions par boutique et par jour');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'restantes')::int, 100, 'rien de demandé aujourd''hui : les 100 restent');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'a_completer')::int, 1,
  'a_completer : la fiche en vente sans description pour Google (le brouillon ne compte pas)');
reset role;
update public.produits set meta_description_fr = 'Une valise cabine.' where id = tests.id('produit_a');
select tests.connecte('proprio_a');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'a_completer')::int, 1, 'une description de moins de 70 caractères compte encore');
reset role;
update public.produits set meta_description_fr = repeat('Une valise cabine rigide. ', 3) where id = tests.id('produit_a');
select tests.connecte('lecture_a');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'a_completer')::int, 0, '70 caractères et plus : la fiche est faite (un lecteur le lit aussi)');

-- ---------------------------------------------------------------------
-- Réserver : module, rôle, nombre
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.reserve('A', 1), 'refus:La rédaction n''est pas ouverte pour votre boutique', 'module coupé : aucune proposition');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'redaction'), (tests.id('B'), 'redaction');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_redaction_reserver(%L, 1) $$, tests.id('A')), '42501', null,
  'un confirmateur ne demande pas de proposition (il ne modifie pas la fiche)');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_redaction_reserver(%L, 1) $$, tests.id('A')), '42501', null,
  'une autre boutique non plus');
select tests.connecte('proprio_a');
select is(pg_temp.reserve('A', 0), 'refus:De 1 à 25 propositions à la fois', 'zéro : refusé');
select is(pg_temp.reserve('A', 26), 'refus:De 1 à 25 propositions à la fois', 'vingt-six d''un coup : refusé');

-- ---------------------------------------------------------------------
-- La limite par défaut (100) : accordée en entier, puis en partie, puis refusée
-- ---------------------------------------------------------------------
select is(pg_temp.reserve('A', 20), '20', 'redaction.par_jour par défaut (100) : vingt accordées');
reset role;
select is((pg_temp.compte('A')).propositions, 20, 'comptées dans la ligne du jour');
select tests.connecte('proprio_a');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'restantes')::int, 80, 'l''état dit ce qu''il reste : 80');
select is((select string_agg(pg_temp.reserve('A', 20), ',') from generate_series(1, 4)), '20,20,20,20', 'quatre lots de vingt encore');
select is(pg_temp.reserve('A', 5), 'refus:Limite du jour atteinte : 100 propositions par boutique et par jour. Elle se renouvelle à minuit.',
  'redaction.par_jour par défaut (100) : la cent-unième est refusée, et le message dit quand elle revient');
select tests.connecte('proprio_b');
select is(pg_temp.reserve('B', 3), '3', 'une autre boutique a sa propre limite');
reset role;
-- Hier : une autre ligne, qui ne compte pas aujourd'hui.
update private.redaction_usage set jour = jour - 1 where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(pg_temp.reserve('A', 2), '2', 'un nouveau jour : la limite repart à zéro');
reset role;
update private.redaction_usage set propositions = 99 where boutique_id = tests.id('A') and jour = private.redaction_jour();
select tests.connecte('proprio_a');
select is(pg_temp.reserve('A', 20), '1', 'la limite proche : n''est accordé que ce qui reste');

-- ---------------------------------------------------------------------
-- Une autre limite, et 0 (suspendue)
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.reglages_plateforme (cle, valeur) values ('redaction.par_jour', '5');
select tests.connecte('proprio_b');
select is(pg_temp.reserve('B', 20), '2', 'redaction.par_jour à 5 : B (3 déjà faites) n''en obtient que deux');
select is((public.gestion_redaction_etat(tests.id('B')) ->> 'limite')::int, 5, 'l''état lit la limite réglée');
reset role;
update plateforme.reglages_plateforme set valeur = '0' where cle = 'redaction.par_jour';
select tests.connecte('proprio_b');
select is(pg_temp.reserve('B', 1), 'refus:La rédaction par l''IA est suspendue pour le moment. Réessayez plus tard.',
  'redaction.par_jour à 0 : la rédaction est suspendue pour toutes les boutiques');
select is((public.gestion_redaction_etat(tests.id('B')) ->> 'restantes')::int, 0, 'suspendue : il ne reste rien');
reset role;
delete from plateforme.reglages_plateforme where cle = 'redaction.par_jour';

-- ---------------------------------------------------------------------
-- Noter le coût : ajouter, jamais retrancher ; des valeurs bornées
-- ---------------------------------------------------------------------
select tests.connecte('proprio_b');
select lives_ok(format($$ select public.gestion_redaction_noter(%L, '{"refusees": 1, "jetons_entree": 1200, "jetons_sortie": 300, "jetons_cache": 900, "cout_micro_usd": 10980, "modele": "claude-opus-5-5"}') $$, tests.id('B')),
  'le serveur note ce qu''un appel a coûté');
select lives_ok(format($$ select public.gestion_redaction_noter(%L, '{"jetons_entree": 100, "jetons_sortie": 50, "cout_micro_usd": 1400}') $$, tests.id('B')),
  'un second appel s''ajoute');
reset role;
select is(row((pg_temp.compte('B')).refusees, (pg_temp.compte('B')).jetons_entree, (pg_temp.compte('B')).jetons_sortie,
              (pg_temp.compte('B')).jetons_cache, (pg_temp.compte('B')).cout_micro_usd, (pg_temp.compte('B')).modele)::text,
  '(1,1300,350,900,12380,claude-opus-5-5)', 'les jetons, le cache, le coût s''additionnent ; le modèle reste noté');
select tests.connecte('proprio_b');
select throws_like(format($$ select public.gestion_redaction_noter(%L, '{"jetons_entree": -5}') $$, tests.id('B')),
  'Compte illisible : jetons_entree', 'une valeur négative est refusée : on ne retranche jamais');
select throws_like(format($$ select public.gestion_redaction_noter(%L, '{"cout_micro_usd": "beaucoup"}') $$, tests.id('B')),
  'Compte illisible : cout_micro_usd', 'une valeur illisible aussi');
select throws_like(format($$ select public.gestion_redaction_noter(%L, '{"jetons_sortie": 99999999}') $$, tests.id('B')),
  'Compte illisible : jetons_sortie', 'et une valeur démesurée');
select throws_like(format($$ select public.gestion_redaction_noter(%L, '{"modele": "<script>"}') $$, tests.id('B')),
  'Modèle illisible', 'un nom de modèle illisible aussi');
select lives_ok(format($$ select public.gestion_redaction_noter(%L, '{"refusees": 25}') $$, tests.id('B')),
  'des refus en trop ne passent pas au-delà des propositions demandées');
reset role;
select is((pg_temp.compte('B')).refusees, (pg_temp.compte('B')).propositions, 'jamais plus de refus que de propositions demandées');
delete from private.redaction_usage where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_redaction_noter(%L, '{"jetons_entree": 10}') $$, tests.id('A')),
  'Aucune proposition demandée aujourd''hui', 'rien à noter sans proposition demandée le jour même');

-- ---------------------------------------------------------------------
-- Les portes
-- ---------------------------------------------------------------------
reset role;
select ok(not has_table_privilege('authenticated', 'private.redaction_usage', 'select, insert, update, delete')
          and not has_function_privilege('authenticated', 'private.redaction_limite()', 'execute')
          and not has_function_privilege('anon', 'public.gestion_redaction_reserver(uuid, integer)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_redaction_noter(uuid, jsonb)', 'execute'),
  'le compte n''est lu et écrit que par les fonctions ; rien pour un visiteur');

select * from finish();
rollback;
