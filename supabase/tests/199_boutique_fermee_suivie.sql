-- =====================================================================
-- 199 · Une boutique fermée laisse suivre ses commandes (migration
--       …_boutique_fermee_suivie, revue de Luna, doc. 6, S3), et les prix
--       par quantité se lisent sans leur auteur (…_prix_quantite_sans_auteur).
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

create temp table la_commande on commit drop as select numero from public.commandes where id = tests.id('commande_a');
grant select on la_commande to anon;
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'contact.telephone', '"71 000 000"'),
  (tests.id('A'), 'legal.email', '"contact@essai-a.tn"');

-- ---------------------------------------------------------------------
-- Ouverte : la page « fermée » ne la connaît pas
-- ---------------------------------------------------------------------
set role anon;
select is(public.boutique_non_servie('essai-a'), null, 'une boutique ouverte n''a pas de page « fermée »');
reset role;

-- ---------------------------------------------------------------------
-- Fermée, une commande en cours
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'fermee' where id = tests.id('A');
set role anon;
select is(public.boutique_non_servie('essai-a') - 'id', jsonb_build_object('slug', 'essai-a', 'nom', 'Essai A', 'statut', 'fermee',
  'telephone', '71 000 000', 'whatsapp', null, 'email', 'contact@essai-a.tn', 'en_cours', true, 'fraude', false, 'comptes', true),
  'fermée : de quoi la joindre, et une commande en cours');
select is(public.suivre_commande(tests.id('A'), (select numero from la_commande), '20 000 001') ->> 'numero', (select numero from la_commande),
  'le client suit encore sa commande');
select is(public.suivre_commande(tests.id('A'), (select numero from la_commande), '20 000 009'), null, 'avec un autre téléphone : rien');
select ok(not (public.suivre_commande(tests.id('A'), (select numero from la_commande), '20000001') ?| array['contact', 'adresse', 'livraison_adresse']),
  'et toujours rien de personnel');
reset role;

-- La commande livrée, les autres annulées : plus rien en cours.
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree' where id = tests.id('commande_a');
-- Les autres commandes de la boutique d'essai, annulées : plus rien n'attend.
update public.commandes set statut = 'annulee' where boutique_id = tests.id('A') and statut in ('a_arbitrer', 'recue', 'confirmee');
set role anon;
select is((public.boutique_non_servie('essai-a') ->> 'en_cours')::boolean, false, 'livrée : plus de commande en cours');
reset role;

-- ---------------------------------------------------------------------
-- En préparation : ni page, ni suivi
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'en_preparation' where id = tests.id('A');
set role anon;
select is(public.boutique_non_servie('essai-a'), null, 'en préparation : pas de page « fermée »');
select throws_like(format($$ select public.suivre_commande(%L, 'X-1', '20000001') $$, tests.id('A')), 'Boutique introuvable%', 'ni de suivi');

-- ---------------------------------------------------------------------
-- Les prix par quantité : le prix, pas l'auteur
-- ---------------------------------------------------------------------
select ok(has_column_privilege('anon', 'public.prix_quantite', 'prix_millimes', 'select'), 'un visiteur lit le prix par quantité');
select ok(not has_column_privilege('anon', 'public.prix_quantite', 'updated_by', 'select')
          and not has_column_privilege('authenticated', 'public.prix_quantite', 'updated_by', 'select'),
  'mais pas qui l''a changé');
reset role;

select * from finish();
rollback;
