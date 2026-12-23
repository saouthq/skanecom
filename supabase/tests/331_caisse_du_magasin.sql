-- =====================================================================
-- 331 · La caisse du magasin : espèces, carte, chèque ; l'argent rendu en
--       sort ; la traite, et ce qui est à porter à la banque
--       (…_caisse_du_magasin ; alpha, Mourad N071, N073, N062)
-- =====================================================================
begin;
\ir outils.psql

select plan(39);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.cmd(p_numero text) returns public.commandes language sql security definer as $$
  select * from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Une vente au comptoir ; p_plus : ce que l'écran ajoute (le moyen, le lieu).
create function pg_temp.vend(p_par text default null, p_ref text default null, p_lieu text default null) returns text language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-331-' || gen_random_uuid()::text, 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)),
    jsonb_strip_nulls(jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu(p_lieu))),
    jsonb_strip_nulls(jsonb_build_object('paye_par', p_par, 'paye_reference', p_ref)), true, null, 100000) ->> 'numero' $$;
create function pg_temp.caisse(p_nom text default null, p_jour text default 'caisse') returns jsonb language sql as $$
  select x -> p_jour from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'au_magasin') x where x ->> 'nom' is not distinct from p_nom $$;
create function pg_temp.rend(p_numero text, p_montant bigint, p_mode text default 'especes') returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), p_numero, jsonb_build_array(jsonb_build_object('ligne_id', (public.gestion_retours_commande(tests.id('A'), p_numero) #>> '{lignes,0,ligne_id}'), 'quantite', 1, 'remettre', true)),
    'taille', null, p_montant, p_mode) $$;
create temp table n (nom text primary key, numero text);
grant all on n to authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;

-- ---------------------------------------------------------------------
-- Un seul magasin : une caisse sans nom, dès la première vente
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_encaissements(tests.id('A')) -> 'au_magasin', 'null'::jsonb, 'rien vendu au magasin : pas de caisse');
insert into n select 'especes', pg_temp.vend();
select is((tests.cmd(pg_temp.n('especes'))).paye_par, null, 'rien de dit : en espèces, comme avant');
insert into n select 'carte', pg_temp.vend('carte', 'ticket 0412');
select is((tests.cmd(pg_temp.n('carte'))).paye_par || ' ' || (tests.cmd(pg_temp.n('carte'))).paye_reference, 'carte ticket 0412', 'par carte, et le numéro du ticket');
insert into n select 'cheque', pg_temp.vend('cheque', '0012345, BIAT');
select is(tests.indice($$ select pg_temp.vend('troc') $$), 'paye_par', 'un moyen inconnu est refusé');
select is(pg_temp.caisse() - 'reglements', '{"especes": 100000, "carte": 100000, "cheque": 100000, "virement": 0, "rendu": 0, "dans_la_caisse": 100000}'::jsonb, 'trois ventes, et 100 dans le tiroir');
select is(public.gestion_commande(tests.id('A'), pg_temp.n('carte')) ->> 'paye_par', 'carte', 'la fiche le dit');

-- Se corriger, après coup.
select lives_ok($$ select public.gestion_paye_par(tests.id('A'), pg_temp.n('especes'), 'virement', 'VIR 88') $$, 'en fait, un virement');
select is(pg_temp.caisse() ->> 'dans_la_caisse', '0', 'il n''est plus dans le tiroir');
select ok(public.gestion_commande(tests.id('A'), pg_temp.n('especes')) -> 'historique' @> '[{"commentaire": "Payée par virement (VIR 88)."}]', 'et l''historique le garde');
select lives_ok($$ select public.gestion_paye_par(tests.id('A'), pg_temp.n('especes'), 'especes', 'oubliée') $$, 'non : en espèces');
select is((tests.cmd(pg_temp.n('especes'))).paye_reference, null, 'des espèces n''ont pas de référence');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), pg_temp.n('especes'), 'dollars') $$), 'paye_par', 'un moyen inconnu : refusé là aussi');

-- L'argent rendu sort de la caisse où il a acheté.
select lives_ok($$ select pg_temp.rend(pg_temp.n('especes'), 15000) $$, 'on lui rend 15 en espèces');
select is(pg_temp.caisse() - 'reglements', '{"especes": 100000, "carte": 100000, "cheque": 100000, "virement": 0, "rendu": 15000, "dans_la_caisse": 85000}'::jsonb, 'il en reste 85 dans le tiroir');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.n('especes')) #>> '{remboursements,0,de_la_caisse}', 'true', 'la fiche dit d''où ils sortent');
select lives_ok($$ select pg_temp.rend(pg_temp.n('carte'), 10000, 'virement') $$, 'un virement rendu');
select is(pg_temp.caisse() ->> 'dans_la_caisse', '85000', 'ne touche pas la caisse');
select is(tests.indice($$ select public.gestion_sortie_caisse(tests.id('A'), pg_temp.n('carte'), true) $$), 'caisse', 'ni ne peut en sortir');

-- Un colis livré, l'argent rendu au magasin : d'office hors caisse, et cela se dit.
insert into n select 'colis', public.gestion_saisir_commande(tests.id('A'), 'cle-331-colis-0001', 'telephone', '{"nom": "Olfa", "telephone": "20999777"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)), '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null,
  (public.gestion_chiffrer_saisie(tests.id('A'), '20999777', jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)), '{"mode": "domicile", "gouvernorat": "tunis"}') ->> 'total_millimes')::bigint) ->> 'numero';
select public.gestion_expedier(tests.id('A'), pg_temp.n('colis'), 'confirmee');
select public.gestion_livrer(tests.id('A'), pg_temp.n('colis'), 'expediee');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), pg_temp.n('colis'), 'carte') $$), 'paye_par', 'payée au livreur : pas au magasin');
select pg_temp.rend(pg_temp.n('colis'), 20000);
select is(pg_temp.caisse() ->> 'dans_la_caisse', '85000', 'rendus par le livreur, d''office : la caisse n''a pas bougé');
select lives_ok($$ select public.gestion_sortie_caisse(tests.id('A'), pg_temp.n('colis'), true) $$, 'non, sortis de la caisse');
select is(pg_temp.caisse() ->> 'dans_la_caisse', '65000', 'elle le sait');
select is(tests.indice(format($$ select public.gestion_sortie_caisse(tests.id('A'), pg_temp.n('colis'), true, %L) $$, gen_random_uuid())), 'caisse', 'une caisse qui n''existe pas');

-- Qui : pas la lecture, pas une autre boutique.
select tests.connecte('lecture_a');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), pg_temp.n('especes'), 'carte') $$), 'role', 'la lecture regarde');
select tests.connecte('proprio_b');
select ok(tests.indice($$ select public.gestion_sortie_caisse(tests.id('A'), pg_temp.n('colis'), false) $$) is not null, 'une autre boutique non plus');

-- ---------------------------------------------------------------------
-- Deux magasins : chacun sa caisse
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('gaine'), tests.lieu('Sfax'), tests.lieu('Gabès'), 20);
insert into n select 'gabes', pg_temp.vend(null, null, 'Gabès');
select is(pg_temp.caisse('Gabès') ->> 'dans_la_caisse', '100000', 'vendue à Gabès : dans la caisse de Gabès');
select pg_temp.rend(pg_temp.n('gabes'), 30000);
select is(pg_temp.caisse('Gabès') ->> 'dans_la_caisse', '70000', 'rendus là-bas, d''office');
select public.gestion_sortie_caisse(tests.id('A'), pg_temp.n('gabes'), true, tests.lieu('Sfax'));
select is(pg_temp.caisse('Gabès') ->> 'dans_la_caisse', '100000', 'non : rendus à Sfax');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.n('gabes')) #>> '{remboursements,0,caisse}', 'Sfax', 'la fiche le dit');

-- ---------------------------------------------------------------------
-- La traite, et la banque
-- ---------------------------------------------------------------------
insert into n select 'pro', public.gestion_saisir_commande(tests.id('A'), 'cle-331-pro-000001', 'magasin', '{"nom": "Walid", "telephone": "20 000 001"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 3)), jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Sfax')), '{"reglement": {"moyen": "traite", "delai": 30}}', true, null, 300000) ->> 'numero';
select is((tests.cmd(pg_temp.n('pro'))).reglement_moyen, 'traite', 'par traite, à trente jours : convenu');
select is(pg_temp.caisse('Sfax') ->> 'especes', '0', 'rien dans la caisse de Sfax : il paiera plus tard');
select is(tests.indice($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('pro')], 'traite', 100000, current_date) $$), 'traite', 'une traite a une échéance');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('pro')], 'traite', 100000, current_date, 'T-01', null, null, current_date + 30) $$, 'reçue aujourd''hui, pour dans trente jours');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('pro')], 'cheque', 50000, current_date, '0077, STB') $$, 'et un chèque');
select is((select array_agg(x ->> 'reference' order by k) from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'a_porter') with ordinality y(x, k)), '{"0077, STB",T-01}', 'à porter à la banque : le chèque d''abord');
create temp table r as select (x ->> 'id')::uuid as id from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'a_porter') x where x ->> 'moyen' = 'cheque';
grant select on r to authenticated;
select tests.connecte('compta_a');
select lives_ok($$ select public.gestion_porter_en_banque(tests.id('A'), (select id from r)) $$, 'la comptable l''a déposé');
select is(jsonb_array_length(public.gestion_reglements_dus(tests.id('A')) -> 'a_porter'), 1, 'il quitte la liste');
select is(tests.indice($$ select public.gestion_porter_en_banque(tests.id('A'), (select id from r)) $$), 'banque', 'une fois, pas deux');
select lives_ok($$ select public.gestion_porter_en_banque(tests.id('A'), (select id from r), false) $$, 'coché trop vite : il y revient');

select * from finish();
rollback;
