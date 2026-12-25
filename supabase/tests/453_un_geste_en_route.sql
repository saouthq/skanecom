-- =====================================================================
-- 453 · Un geste sur le prix, colis en route (…_un_geste_en_route ; alpha,
--       Nadia N099 et N115). Une robe à 90, la livraison à 8.
-- =====================================================================
begin;
\ir outils.psql

select plan(43);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_numero text) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero returning numero $$;
create function tests.vend(p_qui text, p_total bigint, p_ajust jsonb default '{}', p_livraison jsonb default '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-453-' || rpad(p_qui, 14, '0'), 'telephone', '{"nom": "Leïla", "telephone": "20777666", "email": "leila@essai.tn"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('robe'), 'quantite', 1)), p_livraison, p_ajust, true, null, p_total) ->> 'numero') $$;
create function tests.part(p_qui text) returns void language sql volatile security definer as $$ update public.commandes set statut = 'expediee', expediee_at = now() where id = (select id from n where qui = p_qui) $$;
-- « raison », ou « avant → après ».
create function tests.geste(p_qui text, p_remise bigint, p_offerte boolean, p_vu bigint) returns text language sql volatile as $$
  select case when (r ->> 'ok')::boolean then concat_ws(' ', case when (r ->> 'inchange')::boolean then 'inchangé' end, r ->> 'total_avant_millimes', '→', r ->> 'total_millimes', case when (r ->> 'livreur')::boolean then 'livreur' end) else r ->> 'raison' end
    from (select public.gestion_changer_prix_en_route(tests.id('A'), tests.n(p_qui), p_remise, p_offerte, p_vu) as r) x $$;
create function tests.peut(p_qui text) returns jsonb language sql stable as $$ select public.gestion_prix_en_route(tests.id('A'), tests.n(p_qui)) $$;
create function tests.etat(p_qui text) returns text language sql stable security definer as $$
  select concat_ws(' ', statut, sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes) from public.commandes where id = (select id from n where qui = p_qui) $$;
create function tests.stock() returns integer language sql stable security definer as $$ select stock from public.variantes where id = tests.id('robe') $$;
create function tests.a_rendre(p_qui text) returns bigint language sql stable security definer as $$ select private.a_rendre(c) from public.commandes c where c.id = (select id from n where qui = p_qui) $$;
create function tests.dit(p_qui text) returns text language sql stable security definer as $$
  select string_agg(commentaire, ' | ' order by created_at, id) from public.commande_evenements where commande_id = (select id from n where qui = p_qui) and statut_avant = statut_apres $$;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'robe-453', 'Robe', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('robe'), tests.id('A'), tests.id('p1'), 'ROB-453', '{}', 90000, 50);
insert into public.codes_promo (id, boutique_id, code, type, valeur) values (tests.nouvel_id('dix'), tests.id('A'), 'DIX453', 'montant', 10000), (tests.nouvel_id('port'), tests.id('A'), 'PORT453', 'livraison', null);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '8000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '250000'),
  (tests.id('A'), 'commande.courriels_client', 'true'), (tests.id('A'), 'retrait.adresse', '"1 rue"'), (tests.id('A'), 'retrait.ville', '"Sfax"'),
  (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select tests.vend('leila', 98000);
select is(tests.peut('leila') ->> 'raison', 'pas_partie', 'pas encore partie : « Modifier les articles ou le prix », comme avant');
select is(tests.geste('leila', 10000, null, 98000), 'pas_partie', 'et la base le dit pareil');
select tests.part('leila');

-- ---------------------------------------------------------------------
-- Colis en route : la remise, la livraison offerte
-- ---------------------------------------------------------------------
select is(tests.peut('leila'), '{"raison": null, "code": null, "promotions": true, "remise_millimes": 0, "livraison_offerte": false}'::jsonb, 'la direction voit où en est le prix');
create temp table stock_avant as select tests.stock() as s;
select is(tests.geste('leila', 10000, false, 98000), '98000 → 88000 livreur', '10 dinars offerts : le livreur encaisse 88 au lieu de 98');
select is(tests.etat('leila'), 'expediee 90000 8000 10000 88000', 'la commande le porte, et reste en route');
select is(tests.stock(), (select s from stock_avant), 'aucun stock ne bouge');
select is(tests.dit('leila'), 'Prix changé : sans remise → remise de 10,000 TND', 'l''historique le raconte');
select is(tests.geste('leila', 10000, false, 98000), 'change', 'le même envoi deux fois : une seule remise');
select is(tests.geste('leila', 10000, true, 88000), '88000 → 80000 livreur', 'et la livraison offerte');
select is(tests.geste('leila', 10000, true, 80000), 'inchangé 80000 → 80000', 'rien de changé : rien d''écrit');
select is(tests.geste('leila', 0, false, 80000), '80000 → 98000 livreur', 'une faute de frappe se reprend');
select is(tests.geste('leila', 90001, null, 98000), 'remise', 'pas plus que les articles');
select is(tests.geste('leila', -1, null, 98000), 'remise', 'ni en négatif');
select is(tests.geste('leila', null, null, 98000), 'inchangé 98000 → 98000', 'rien demandé : rien');
select is(tests.geste('leila', 5000, null, 98000), '98000 → 93000 livreur', 'sans rien dire de la livraison, elle reste');
select is((select x ->> 'sujet' from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), tests.n('leila')) -> 'sujets') x where x ->> 'sujet' = 'modifiee'), 'modifiee', 'le client est à prévenir, comme d''un autre changement');
select is((select x ->> 'total_avant' from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), tests.n('leila')) -> 'changements') with ordinality as c(x, i) order by i limit 1), '98000', 'et la fiche sait ce que porte le bordereau');

-- L'argent suit : livrée, le livreur doit 93.
reset role;
update public.commandes set statut = 'livree', livree_at = now() where id = (select id from n where qui = 'leila');
select is((select private.encaisse_de(c) from public.commandes c where c.id = (select id from n where qui = 'leila')), 93000::bigint, 'livrée : 93 encaissés');
select tests.connecte('proprio_a');
select is(tests.peut('leila') ->> 'raison', 'finie', 'livrée : trop tard pour une remise');
select is(tests.geste('leila', 0, null, 93000), 'finie', 'la base le refuse');

-- ---------------------------------------------------------------------
-- Un code, un retrait, une échéance, une avance
-- ---------------------------------------------------------------------
select tests.vend('code', 88000, '{"code": "DIX453"}');
select tests.part('code');
select is(tests.peut('code'), '{"raison": null, "code": "DIX453", "promotions": true, "remise_millimes": null, "livraison_offerte": false}'::jsonb, 'un code porte déjà la remise');
select is(tests.geste('code', 20000, null, 88000), 'code_remise', 'elle ne se change pas à la main');
select is(tests.geste('code', null, true, 88000), '88000 → 80000 livreur', 'mais la livraison s''offre');
select tests.vend('port', 90000, '{"code": "PORT453"}');
select tests.part('port');
select is(tests.peut('port') -> 'livraison_offerte', 'null'::jsonb, 'un code « livraison offerte » : rien de plus à offrir');
select is(tests.geste('port', null, false, 90000), 'inchangé 90000 → 90000', 'et il ne se retire pas d''ici');
select tests.vend('retrait', 90000, '{}', '{"mode": "retrait"}');
select tests.part('retrait');
select is(tests.peut('retrait') -> 'livraison_offerte', 'null'::jsonb, 'à retirer au magasin : pas de livraison à offrir');
select is(tests.geste('retrait', 9500, true, 90000), '90000 → 80500', 'la remise, oui : personne à appeler');
select is(tests.dit('retrait'), 'Prix changé : sans remise → remise de 9,500 TND', 'et l''historique le dit');

select tests.vend('avance', 98000);
select ok(public.gestion_deja_paye(tests.id('A'), tests.n('avance'), 'virement', 98000, null, null, null, 'cle-453-avance-0001') is not null, '(payée d''avance par virement)');
select tests.part('avance');
select is(tests.geste('avance', 8000, null, 98000), '98000 → 90000', 'déjà payée : le livreur n''a rien à encaisser');
select is(tests.a_rendre('avance'), 8000::bigint, 'et 8 dinars sont à lui rendre');

-- ---------------------------------------------------------------------
-- Ce qui ne bouge pas
-- ---------------------------------------------------------------------
select tests.vend('facture', 98000);
select ok(public.gestion_faire_facture(tests.id('A'), tests.n('facture')) is not null, '(facturée)');
select tests.part('facture');
select is(tests.peut('facture') ->> 'raison', 'facturee', 'facturée : la facture dirait un autre total');
select is(tests.geste('facture', 1000, null, 98000), 'facturee', 'refusé');
reset role;
update public.commandes set mode_paiement = 'konnect', statut_paiement = 'paye' where id = (select id from n where qui = 'retrait');
select tests.connecte('proprio_a');
select is(tests.peut('retrait') ->> 'raison', 'payee', 'payée en ligne : le montant reçu ne change pas');
select is(tests.geste('retrait', 0, null, 80500), 'payee', 'refusé');

-- ---------------------------------------------------------------------
-- La direction seule
-- ---------------------------------------------------------------------
select tests.vend('roles', 98000);
select tests.part('roles');
select tests.connecte('confirm_a');
select throws_ok($$ select tests.peut('roles') $$, '42501', null, 'qui confirme ne voit pas ce geste');
select throws_ok($$ select tests.geste('roles', 1000, null, 98000) $$, '42501', null, 'et la base le refuse');
select tests.connecte('prepa_a');
select throws_ok($$ select tests.geste('roles', 1000, null, 98000) $$, '42501', null, 'la préparation non plus');
select tests.connecte('proprio_b');
select throws_ok($$ select tests.peut('roles') $$, '42501', null, 'une autre boutique n''en voit rien');
select throws_ok($$ select tests.geste('roles', 1000, null, 98000) $$, '42501', null, 'et n''y touche pas');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_changer_prix_en_route(tests.id('A'), 'RIEN-1', 0, null, 0) $$, 'P0002', null, 'une commande qui n''existe pas');
select tests.anonyme();
select throws_ok($$ select public.gestion_prix_en_route(tests.id('A'), 'RIEN-1') $$, '42501', null, 'un visiteur : rien');
reset role;
select * from finish();
rollback;
