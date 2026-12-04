-- =====================================================================
-- 175 · Supprimer un produit : refusé tant qu'il est engagé, les ventes restent
-- =====================================================================
begin;
\ir outils.psql

select plan(15);

-- Le produit A est dans deux commandes en cours (reçues) : on ne le supprime pas.
select tests.connecte('proprio_a');
select is((public.gestion_suppression_produit(tests.id('A'), tests.id('produit_a')) ->> 'supprimable')::boolean, false,
  'dans une commande en cours : pas supprimable');
select is(jsonb_array_length(public.gestion_suppression_produit(tests.id('A'), tests.id('produit_a')) -> 'commandes'), 2,
  'les deux commandes en cours sont nommées');
select throws_like($$ select public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a')) $$,
  'Ce produit est dans 2 commandes en cours%', 'la suppression est refusée, la raison dite');

-- Ni un préparateur, ni le propriétaire d'une autre boutique.
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a_brouillon')) $$, null, null,
  'refusé hors propriétaire/admin');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a_brouillon')) $$, null, null,
  'refusé à l''équipe d''une autre boutique');
reset role;
select ok(exists (select 1 from public.produits where id = tests.id('produit_a_brouillon')), 'rien n''a été supprimé');

-- Dans un lot : retenu aussi.
insert into public.lots (id, boutique_id, nom, prix_millimes) values (tests.nouvel_id('lot_a'), tests.id('A'), 'Duo voyage', 150000);
insert into public.lot_produits (boutique_id, lot_id, produit_id) values (tests.id('A'), tests.id('lot_a'), tests.id('produit_a_brouillon'));
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a_brouillon')) $$,
  'Ce produit fait partie du lot « Duo voyage »%', 'dans un lot : refusé, le lot nommé');
reset role;
delete from public.lots where id = tests.id('lot_a');

-- Un brouillon que rien ne retient : il part.
select tests.connecte('proprio_a');
select is(public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a_brouillon')) ->> 'nom', 'Brouillon', 'un produit libre est supprimé, son nom rendu');
reset role;
select ok(not exists (select 1 from public.produits where id = tests.id('produit_a_brouillon'))
          and not exists (select 1 from public.variantes where id = tests.id('variante_a_brouillon')),
  'le produit et ses déclinaisons ont quitté le catalogue');

-- Les commandes closes : le produit vendu se supprime, ses lignes restent.
update public.commandes set statut = 'annulee' where id = tests.id('commande_ab_a');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_suppression_produit(tests.id('A'), tests.id('produit_a')) - 'commandes' - 'devis' - 'lots',
  jsonb_build_object('supprimable', true, 'declinaisons', 2, 'photos', 1, 'avis', 0, 'vendues', 1,
                     'stock', (select sum(tests.stock(v.id)) from public.variantes v where v.produit_id = tests.id('produit_a'))),
  'commandes closes : supprimable ; ce qui partira et ce qui a été vendu sont comptés');
create temp table fait on commit drop as
  select public.gestion_supprimer_produit(tests.id('A'), tests.id('produit_a')) as r;
reset role;
select is((select r -> 'fichiers' from fait), '["essai-a/valise-noire.webp"]'::jsonb, 'sa photo, que plus rien n''emploie, est rendue pour quitter le dépôt');
select ok(not exists (select 1 from public.variantes where produit_id = tests.id('produit_a')), 'ses déclinaisons sont parties');
select is((select count(*)::int from public.commande_lignes l
            where l.commande_id in (tests.id('commande_a'), tests.id('commande_ab_a')) and l.variante_id is null and l.produit_nom = 'Valise cabine'), 2,
  'les lignes des commandes passées restent, avec leur nom ; seul le lien vers la fiche tombe');
select ok(exists (select 1 from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'produit.supprimer' and j.cible = 'Valise cabine'),
  'la suppression est tracée au journal');
-- La boutique B, qui vend le même modèle sous la même adresse, n'a rien perdu.
select ok(exists (select 1 from public.produits where id = tests.id('produit_b')), 'le produit de l''autre boutique est intact');

select * from finish();
rollback;
