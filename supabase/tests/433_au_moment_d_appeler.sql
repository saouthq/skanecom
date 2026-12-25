-- =====================================================================
-- 433 · L'échange du comptoir défait aussitôt, le prix baissé depuis la
--       commande, et où se lit la réponse (alpha, clients N063, N078 ;
--       …_au_moment_d_appeler)
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.commande(p_nom text, p_quantite integer, p_total bigint) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
    select tests.nouvel_id(p_nom), c.boutique_id, c.client_id, 'recue', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, p_total, 8000, p_total + 8000 from public.commandes c where c.id = tests.id('commande_a');
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
    values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', round(p_total::numeric / p_quantite), p_quantite, p_total);
end $$;

-- ---------------------------------------------------------------------
-- 1. L'échange du comptoir, défait aussitôt
-- ---------------------------------------------------------------------
create function pg_temp.voit(p text) returns boolean language sql security definer as $$ select exists (select 1 from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.num(p)) $$;
select pg_temp.commande('echange', 1, 35000);
update public.commandes set echange_de = tests.id('commande_a'), sur_place = true, origine = 'manuelle', canal = 'magasin', frais_livraison_millimes = 0, total_millimes = sous_total_millimes, mode_livraison = 'retrait' where id = tests.id('echange');
select tests.connecte('client_a');
select ok(pg_temp.voit('echange'), 'un échange fait au comptoir se lit dans son compte');
reset role;
update public.commandes set statut = 'annulee', motif_annulation = 'Échange annulé' where id = tests.id('echange');
select tests.connecte('client_a');
select ok(not pg_temp.voit('echange'), 'défait par le vendeur : il n''a rien demandé, il ne le voit plus');
select ok(pg_temp.voit('commande_a'), 'sa commande, elle, est là');
reset role;
select tests.connecte('proprio_a');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('echange')) ->> 'statut', 'annulee', 'la boutique garde l''échange et son histoire');
reset role;
insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, ht_millimes, total_millimes, contenu) values (tests.id('A'), tests.id('echange'), 'facture', 2027, 901, 'FA-2027-0901', 35000, 35000, '{}');
select tests.connecte('client_a');
select ok(pg_temp.voit('echange'), 'facturé entre-temps : sa facture ne disparaît pas de son compte');
reset role;
-- À livrer : on le lui avait annoncé.
select pg_temp.commande('a_livrer', 1, 35000);
update public.commandes set echange_de = tests.id('commande_a') where id = tests.id('a_livrer');
update public.commandes set statut = 'annulee', motif_annulation = 'Échange annulé' where id = tests.id('a_livrer');
select tests.connecte('client_a');
select ok(pg_temp.voit('a_livrer'), 'un échange à livrer, annulé : il l''attendait, il lit qu''il ne viendra pas');
reset role;

-- ---------------------------------------------------------------------
-- 2. Le prix a baissé depuis la commande
-- ---------------------------------------------------------------------
create function pg_temp.jour(p text) returns text language sql as $$ select public.gestion_commande(tests.id('A'), pg_temp.num(p)) #>> '{lignes,0,au_prix_du_jour_millimes}' $$;
create function pg_temp.prix(p_prix bigint) returns void language sql security definer as $$ update public.variantes set prix_millimes = p_prix where id = tests.id('variante_a') $$;
delete from public.prix_quantite where boutique_id = tests.id('A');
select pg_temp.prix(35000);
select pg_temp.commande('deux', 2, 70000);
select tests.connecte('proprio_a');
select is(pg_temp.jour('deux'), null, 'le même prix : rien à dire');
select pg_temp.prix(36000);
select is(pg_temp.jour('deux'), null, 'plus cher aujourd''hui : non plus');
select pg_temp.prix(30000);
select is(pg_temp.jour('deux'), '60000', 'il a baissé : ses deux pièces au prix d''aujourd''hui');
reset role;
-- Le prix par quantité : dix pour 250 DT ; il en a pris douze.
select pg_temp.commande('douze', 12, 420000);
insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) select tests.id('A'), produit_id, 10, 250000 from public.variantes where id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is(pg_temp.jour('douze'), '300000', 'le prix par quantité compte, au même calcul que le panier');
select is(pg_temp.jour('deux'), '60000', 'deux pièces n''y ont pas droit');
reset role;
-- Le prix d'un professionnel.
delete from public.prix_quantite where boutique_id = tests.id('A');
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('variante_a'), 20000) on conflict do nothing;
select tests.connecte('proprio_a');
select is(pg_temp.jour('deux'), '60000', 'un particulier ne lit pas le prix des professionnels');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, statut) select tests.id('A'), client_id, 'Ayari SARL', 'valide' from public.commandes where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(pg_temp.jour('deux'), '40000', 'un professionnel, si');
reset role;
-- Confirmée : c'est fait, on n'y revient pas.
update public.commandes set statut = 'confirmee' where id = tests.id('deux');
select tests.connecte('proprio_a');
select is(pg_temp.jour('deux'), null, 'confirmée : le prix de la commande est le sien');
reset role;

-- ---------------------------------------------------------------------
-- 3. Où se lit la réponse, au suivi sans compte
-- ---------------------------------------------------------------------
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('fiche_moncef'), tests.id('A'), 'Moncef Ayari', '+21620318745');
select pg_temp.commande('moncef', 1, 30000);
update public.commandes set client_id = tests.id('fiche_moncef'), contact_telephone = '+21620318745', contact_email = null where id = tests.id('moncef');
create function pg_temp.ou(p text) returns text language sql security definer as $$ select private.vue_du_suivi(tests.id('A'), tests.id(p)) ->> 'reponse_ou' $$;
select is(pg_temp.ou('moncef'), 'boutique', 'rien d''allumé : elle l''appelle');
select pg_temp.regle('commande.messages_reponse', 'true');
select is(pg_temp.ou('moncef'), 'boutique', 'sans SMS ni WhatsApp : pareil');
select pg_temp.regle('commande.messages_client', '"sms"');
select is(pg_temp.ou('moncef'), 'telephone', 'avec : la réponse arrive sur son téléphone');
update public.commandes set contact_email = 'moncef@essai.tn' where id = tests.id('moncef');
select is(pg_temp.ou('moncef'), 'courriel', 'un e-mail : par e-mail, comme hier');
select is(pg_temp.ou('commande_a'), 'compte', 'un compte : dans son compte');

select * from finish();
rollback;
