-- =====================================================================
-- 180 · Les gestes de base : supprimer une déclinaison, un fournisseur ;
--       créer un client, corriger ses coordonnées ; reprendre un panier ignoré
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

-- ---------------------------------------------------------------------
-- Une déclinaison
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_supprimer_declinaison(tests.id('A'), tests.id('variante_a_inactive')) $$, null, null,
  'supprimer une déclinaison revient au propriétaire et à l''administrateur');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_supprimer_declinaison(tests.id('A'), tests.id('variante_a_inactive')) $$, null, null,
  'refusé à l''équipe d''une autre boutique');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_supprimer_declinaison(tests.id('A'), tests.id('variante_a')) $$,
  '%commande% en cours%', 'dans une commande en cours : refusée, la raison dite');
select throws_like($$ select public.gestion_supprimer_declinaison(tests.id('A'), tests.id('variante_a_brouillon')) $$,
  '%seule déclinaison de ce produit%', 'la dernière déclinaison d''un produit ne se supprime pas');
select is(public.gestion_supprimer_declinaison(tests.id('A'), tests.id('variante_a_inactive')) ->> 'libelle', 'Or',
  'une déclinaison libre est supprimée, son libellé rendu');
reset role;
select ok(not exists (select 1 from public.variantes where id = tests.id('variante_a_inactive')), 'elle a quitté le produit');
select ok(exists (select 1 from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'declinaison.supprimer'),
  'le journal garde la suppression');

-- ---------------------------------------------------------------------
-- Un fournisseur
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
create temp table fo on commit drop as
  select public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'Grossiste en double', null, null, null) as libre,
         public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'Grossiste qui livre', null, null, null) as engage;
create temp table ar on commit drop as
  select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Camion du grossiste', current_date + 3,
            jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '2'))) ->> 'id')::uuid as id;
select public.gestion_arrivage_achats(tests.id('A'), (select id from ar), (select engage from fo), '[]'::jsonb);
select throws_like(format($$ select public.gestion_supprimer_fournisseur(%L, %L) $$, tests.id('A'), (select engage from fo)),
  '%a un arrivage à son nom%', 'un fournisseur qui a un arrivage reste : l''historique le garde');
select is(public.gestion_supprimer_fournisseur(tests.id('A'), (select libre from fo)) ->> 'nom', 'Grossiste en double',
  'un fournisseur sans arrivage se retire');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_supprimer_fournisseur(%L, %L) $$, tests.id('A'), (select engage from fo)), null, null,
  'retirer un fournisseur revient au propriétaire et à l''administrateur');

-- ---------------------------------------------------------------------
-- Un client
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Samia Trabelsi', '20 111 222', null) $$, null, null,
  'créer un client : pas la préparation');
select tests.connecte('confirm_a');
create temp table cl on commit drop as
  select (public.gestion_enregistrer_client(tests.id('A'), null, '  Samia   Trabelsi ', '20 111 222', 'Samia@Exemple.TN') ->> 'id')::uuid as id;
reset role;
select is((select array[nom, telephone, email] from public.clients where id = (select id from cl)),
  array['Samia Trabelsi', '+21620111222', 'samia@exemple.tn'], 'la confirmation crée un client : nom rangé, numéro et e-mail normalisés');
select tests.connecte('confirm_a');
select throws_like($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Une autre', '+216 20 111 222', null) $$,
  '%déjà celui d''un client de la boutique : Samia Trabelsi%', 'un numéro ne sert qu''à un client : le refus le nomme');
select throws_like($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Sans numéro', '12', null) $$,
  'Numéro illisible%', 'un numéro illisible est refusé');
select throws_like($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'X', '20 111 333', null) $$,
  'Le nom du client%', 'un nom d''une lettre est refusé');
select lives_ok(format($$ select public.gestion_enregistrer_client(%L, %L, 'Samia Trabelsi-Ben Ali', '20 111 999', null) $$, tests.id('A'), (select id from cl)),
  'son nom et son numéro se corrigent');
reset role;
select is((select array[nom, telephone, coalesce(email, '')] from public.clients where id = (select id from cl)),
  array['Samia Trabelsi-Ben Ali', '+21620111999', ''], 'la fiche porte les nouvelles coordonnées, l''e-mail vidé');
select tests.connecte('confirm_a');
select throws_like(format($$ select public.gestion_enregistrer_client(%L, %L, 'Samia', '+21620000003', null) $$, tests.id('A'), (select id from cl)),
  '%déjà celui d''un autre client%', 'on ne prend pas le numéro d''un autre client');
-- Un client qui a un compte : son nom se corrige, pas son numéro.
select throws_like($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('fiche_client_a'), 'Client A', '20 555 666', null) $$,
  '%a un compte sur votre vitrine%', 'le numéro d''un client qui a un compte ne se change pas ici');
select lives_ok($$ select public.gestion_enregistrer_client(tests.id('A'), tests.id('fiche_client_a'), 'Client A corrigé', '+21620000001', null) $$,
  'son nom, si');
reset role;
select is((select array[nom, telephone] from public.clients where id = tests.id('fiche_client_a')), array['Client A corrigé', '+21620000001'],
  'le nom est corrigé, le numéro du compte intact');

-- ---------------------------------------------------------------------
-- Un panier ignoré, repris
-- ---------------------------------------------------------------------
insert into public.paniers_suivis (id, boutique_id, telephone, lignes, sous_total_millimes, articles, updated_at)
values (tests.nouvel_id('panier_ignore'), tests.id('A'), '+21699999999',
        jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 1000, 1, now() - interval '3 hours');
select tests.connecte('confirm_a');
select public.gestion_geste_panier(tests.id('A'), tests.id('panier_ignore'), 'ignore');
select is((select count(*)::int from jsonb_array_elements(public.gestion_paniers(tests.id('A')) -> 'paniers') p where p ->> 'id' = tests.id('panier_ignore')::text), 0,
  'ignoré : le panier quitte la liste');
select lives_ok($$ select public.gestion_reprendre_panier(tests.id('A'), tests.id('panier_ignore')) $$, '« Annuler » le reprend');
select is((select p ->> 'etat' from jsonb_array_elements(public.gestion_paniers(tests.id('A')) -> 'paniers') p where p ->> 'id' = tests.id('panier_ignore')::text),
  'a_relancer', 'il revient parmi ceux à relancer');

select * from finish();
