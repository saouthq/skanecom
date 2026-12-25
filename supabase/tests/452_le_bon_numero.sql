-- =====================================================================
-- 452 · Le bon numéro à appeler (…_le_bon_numero ; alpha, Nadia N097) : le
--       dernier donné, sur une commande ou sur la fiche. Client A a un compte
--       au 20 000 001 ; sa commande est corrigée au 56 973 743.
-- =====================================================================
begin;
\ir outils.psql

select plan(24);
create function tests.fiche() returns jsonb language sql stable as $$ select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) $$;
create function tests.appel() returns text language sql stable security definer as $$ select private.telephone_a_appeler(c) from public.clients c where c.id = tests.id('fiche_client_a') $$;
create function tests.numero() returns text language sql stable security definer as $$ select numero from public.commandes where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a') order by created_at desc limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
-- Tout, dans cet essai, se passe au même instant : on date à la main ce qui vient avant et après.
update public.clients set created_at = now() - interval '10 days' where id = tests.id('fiche_client_a');
update public.commandes set created_at = now() - interval '5 days' where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a');

-- ---------------------------------------------------------------------
-- Corrigé sur une commande : c'est lui qu'on appelle
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.fiche() ->> 'telephone_appel', '+21620000001', 'même numéro partout : celui de la fiche');
select is((public.gestion_modifier_contact(tests.id('A'), tests.numero(), '{"nom": "Client A", "telephone": "56 973 743"}') ->> 'ok')::boolean, true, 'le numéro est corrigé sur la commande');
select is(tests.fiche() ->> 'telephone', '+21620000001', 'la fiche garde celui avec lequel il se connecte');
select is(tests.fiche() ->> 'telephone_appel', '+21656973743', 'mais on l''appelle au bon');
select is(public.gestion_liste_clients(tests.id('A'), 'tous', '20000001') #>> '{clients,0,telephone_appel}', '+21656973743', 'dans la liste des clients aussi');
select is(public.gestion_liste_clients(tests.id('A'), 'tous', '20000001') #>> '{clients,0,telephone}', '+21620000001', 'où le numéro de la fiche reste dit');

-- Partout où l'on part du client.
reset role;
insert into plateforme.modules_actifs (boutique_id, module)
select tests.id('A'), m from unnest(array['sav', 'devis', 'comptes_pro', 'avis']) m on conflict (boutique_id, module) do update set actif = true;
insert into public.sav_demandes (boutique_id, rang, numero, commande_id, client_id, ligne_id, produit_nom, description, quantite)
select c.boutique_id, 452, 'SAV-452', c.id, c.client_id, l.id, l.produit_nom, 'La couture lâche', 1
  from public.commandes c join public.commande_lignes l on l.commande_id = c.id
 where c.boutique_id = tests.id('A') and c.numero = tests.numero() limit 1;
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale) values (tests.id('A'), tests.id('fiche_client_a'), 'demande', 'Société A');
select tests.connecte('proprio_a');
select is(public.gestion_liste_sav(tests.id('A'), 'nouvelles') #>> '{demandes,0,client_telephone}', '+21656973743', 'la liste du SAV');
select is(public.gestion_sav(tests.id('A'), public.gestion_liste_sav(tests.id('A'), 'nouvelles') #>> '{demandes,0,numero}') #>> '{client,telephone}', '+21656973743', 'sa demande');
select is(public.gestion_comptes_pro(tests.id('A'), 'demandes') #>> '{comptes,0,telephone}', '+21656973743', 'son compte professionnel');
reset role;
update public.commandes set sous_total_millimes = 50000, total_millimes = 50000, mode_paiement = 'echeance', reglement_moyen = 'cheque', reglement_delai = 30, echeance_le = current_date + 5 where boutique_id = tests.id('A') and numero = tests.numero();
select tests.connecte('proprio_a');
select is(public.gestion_reglements_dus(tests.id('A')) #>> '{clients,0,telephone}', '+21656973743', 'ce qu''il doit');
select ok((select public.gestion_commande(tests.id('A'), tests.numero()) #>> '{contact,telephone}') = '+21656973743', 'et la commande, comme avant');

-- ---------------------------------------------------------------------
-- Changé dans « Mon compte » depuis : c'est le nouveau
-- ---------------------------------------------------------------------
reset role;
update public.commandes set contact_telephone_le = now() - interval '2 days' where boutique_id = tests.id('A') and numero = tests.numero();
update public.clients set telephone = '+21620000009' where id = tests.id('fiche_client_a');
select is((select telephone_le from public.clients where id = tests.id('fiche_client_a')), now(), 'la fiche sait depuis quand elle porte ce numéro');
select is(tests.appel(), '+21620000009', 'changé après la commande : c''est celui de la fiche');
update public.clients set nom = 'Client A bis', telephone_le = now() - interval '1 day' where id = tests.id('fiche_client_a');
select is((select telephone_le from public.clients where id = tests.id('fiche_client_a')), now() - interval '1 day', 'son nom corrigé ne touche pas à cette date');

-- Une commande plus récente, avec un autre numéro : c'est celui-là.
insert into public.commandes (boutique_id, client_id, contact_nom, contact_telephone, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes)
values (tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21622333444', 'domicile', '1 rue A', 'Tunis', 'tunis', 1000, 1000);
select is(tests.appel(), '+21622333444', 'une commande depuis : le numéro qu''il vient de donner');
-- Un échange recopie le numéro de sa commande : il ne dit rien de neuf.
update public.commandes set created_at = now() - interval '3 days' where boutique_id = tests.id('A') and contact_telephone = '+21622333444';
select is(tests.appel(), '+21620000009', '(passée avant le changement de la fiche : la fiche)');
insert into public.commandes (boutique_id, client_id, contact_nom, contact_telephone, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, echange_de)
select tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21655000111', 'domicile', '1 rue A', 'Tunis', 'tunis', 1000, 1000, c.id
  from public.commandes c where c.boutique_id = tests.id('A') and c.contact_telephone = '+21622333444';
select is(tests.appel(), '+21620000009', 'un échange ne ramène pas l''ancien numéro');
update public.commandes set contact_telephone_le = now() where boutique_id = tests.id('A') and contact_telephone = '+21655000111';
select is(tests.appel(), '+21655000111', 'sauf si on l''y a corrigé');

-- ---------------------------------------------------------------------
-- Une nouvelle commande prise au téléphone : le bon numéro est dit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_saisie_client(tests.id('A'), '20 000 009') ->> 'telephone', '+21620000009', 'on cherche par un numéro');
select is(public.gestion_saisie_client(tests.id('A'), '20 000 009') ->> 'telephone_appel',
          case when public.gestion_saisie_client(tests.id('A'), '20 000 009') ->> 'connu' = 'true' then '+21655000111' end, 'et l''écran dit celui où il répond');

-- Une fiche sans aucune commande ; une autre boutique ; la fonction elle-même.
reset role;
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('neuf'), tests.id('A'), 'Neuf', '+21629000001');
select is((select private.telephone_a_appeler(c) from public.clients c where c.id = tests.id('neuf')), '+21629000001', 'sans commande : sa fiche');
select is((select private.telephone_a_appeler(c) from public.clients c where c.id = gen_random_uuid()), null, 'personne : rien');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) $$, '42501', null, 'une autre boutique ne lit rien');
select throws_ok($$ select private.telephone_a_appeler(null::public.clients) $$, '42501', null, 'et personne n''appelle la fonction directement');
reset role;
select * from finish();
rollback;
