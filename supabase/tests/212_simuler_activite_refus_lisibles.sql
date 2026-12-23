-- =====================================================================
-- 212 · Les refus de « Simuler l'activité », dits tels quels
--       (migration …_simuler_activite_refus_lisibles) :
--       · les trois phrases écrites pour l'administrateur (démonstration
--         seule, boutique neuve, catalogue en vente) portent l'indice
--         'demonstration' : la console les rend sans préambule ;
--       · le refus d'un non-administrateur n'en porte pas : la console
--         garde sa phrase à elle ;
--       · la fonction reste fermée aux rôles de l'API, et un refus ne
--         trace rien.
-- =====================================================================
begin;
\ir outils.psql

select plan(16);

-- Ce qu'une erreur dit : son code, son indice, sa phrase.
create function pg_temp.refus(p_sql text) returns text
language plpgsql as $$
declare
  v_etat   text;
  v_indice text;
  v_texte  text;
begin
  execute p_sql;
  return 'accepté';
exception when others then
  get stacked diagnostics v_etat = returned_sqlstate, v_indice = pg_exception_hint, v_texte = message_text;
  return v_etat || ' | ' || coalesce(nullif(v_indice, ''), 'sans indice') || ' | ' || v_texte;
end;
$$;
grant execute on function pg_temp.refus(text) to service_role;

reset role;
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values
  (tests.nouvel_id('demo212'), 'demo-212', 'Démo 212', 'en_preparation', true),
  (tests.nouvel_id('vide212'), 'vide-212', 'Vide 212', 'en_preparation', true);
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('prod212'), tests.id('demo212'), 'sac-212', 'Sac 212', true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, actif) values (tests.id('demo212'), tests.id('prod212'), 'SAC-212', 45000, 30, true);
create temp table commandes_a_avant as select count(*)::int as n from public.commandes where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- Une démonstration neuve : la première simulation passe
-- ---------------------------------------------------------------------
select tests.service();
select is(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), tests.id('demo212'))),
  'accepté', 'une démonstration neuve, avec un catalogue en vente : la simulation passe');

-- ---------------------------------------------------------------------
-- Les trois refus écrits pour l'administrateur : indice 'demonstration'
-- ---------------------------------------------------------------------
select is(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), tests.id('demo212'))),
  '23514 | demonstration | La boutique a déjà des commandes : l''activité ne se simule qu''une fois.',
  'une seconde simulation est refusée, avec l''indice qui la fait dire telle quelle');
select is((select v.stock from public.variantes v where v.sku = 'SAC-212'), 30, 'les ventes simulées ne vident pas le rayon : un arrivage d''avant les a fournies');
select is((select coalesce(sum(m.delta), 0)::int from public.stock_mouvements m join public.variantes v on v.id = m.variante_id where v.sku = 'SAC-212'
            and (m.commande_id is not null or m.commentaire = 'Arrivage (activité simulée)')), 0, 'l''arrivage couvre exactement ce qui s''est vendu');
select is(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), tests.id('vide212'))),
  '23514 | demonstration | Aucun produit en vente : ajoutez d''abord le catalogue.',
  'une démonstration sans produit en vente : refusée, même indice');
select is(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), tests.id('A'))),
  '42501 | demonstration | Réservé aux boutiques de démonstration : une cliente garde sa vraie activité.',
  'une boutique cliente : refusée pour sa vraie raison, pas « vous n''êtes pas administrateur »');

-- ---------------------------------------------------------------------
-- Les autres refus gardent leur forme : la console garde sa phrase
-- ---------------------------------------------------------------------
select ok(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('proprio_a'), tests.id('demo212'))) like '42501 | %',
  'un non-administrateur est refusé (42501)');
select ok(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('proprio_a'), tests.id('demo212'))) not like '% | demonstration | %',
  'ce refus-là ne porte pas l''indice : la console dit « vous n''êtes pas administrateur »');
select ok(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), gen_random_uuid())) like 'P0002 | sans indice | Boutique introuvable',
  'une boutique inconnue : « Boutique introuvable », sans indice');

-- ---------------------------------------------------------------------
-- Rien n'a bougé à côté
-- ---------------------------------------------------------------------
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('demo212') and action = 'boutique.activite_simulee'), 1,
  'seule la simulation acceptée est tracée');
select is((select count(*)::int from plateforme.journal_audit where boutique_id in (tests.id('vide212'), tests.id('A')) and action = 'boutique.activite_simulee'), 0,
  'les refus ne tracent rien');
select is((select count(*)::int from public.commandes where boutique_id = tests.id('A')), (select n from commandes_a_avant),
  'la boutique cliente n''a reçu aucune commande inventée');
select ok(not has_function_privilege('authenticated', 'private.simuler_activite(uuid, integer)', 'execute'),
  'private.simuler_activite reste fermée aux comptes connectés');
select ok(not has_function_privilege('anon', 'private.simuler_activite(uuid, integer)', 'execute'),
  'et aux visiteurs');
select ok(not has_function_privilege('anon', 'public.console_simuler_activite(uuid, uuid, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.console_simuler_activite(uuid, uuid, integer)', 'execute'),
  'le geste de la console reste réservé au serveur');

-- ---------------------------------------------------------------------
-- Quelques commandes seulement : la démonstration se remplit quand même
-- ---------------------------------------------------------------------
reset role;
delete from public.stock_mouvements where boutique_id = tests.id('demo212') and commentaire = 'Arrivage (activité simulée)';
select tests.service();
select is(pg_temp.refus(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('admin_plateforme'), tests.id('demo212'))),
  case when (select count(*) from public.commandes where boutique_id = tests.id('demo212') and created_at > now() - interval '90 days') > 20 then '23514 | demonstration | La boutique a déjà des commandes : l''activité ne se simule qu''une fois.' else 'accepté' end,
  'quelques commandes sans le reste de l''activité (celles des avis, un essai) : la simulation passe');

select * from finish();
rollback;
