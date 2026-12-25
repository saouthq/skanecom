-- =====================================================================
-- 354 · La carte, dans les deux sens : l'écart d'un échange payé par carte,
--       une vente payée par carte rendue sur la carte (alpha, Mourad N086 ;
--       …_carte_dans_les_deux_sens). Un disjoncteur à 100, un à 120, un à 70.
-- =====================================================================
begin;
\ir outils.psql

select plan(43);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm) end;
end $$;
create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.c(p_qui text) returns public.commandes language sql stable security definer as $$ select * from public.commandes where id = (select id from n where qui = p_qui) $$;
create function tests.retient(p_qui text, p_reponse jsonb) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_reponse ->> 'numero' returning numero $$;
create function tests.vend(p_qui text, p_par text default null, p_tel text default '20999888') returns text language sql volatile as $$
  select tests.retient(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-354-' || rpad(p_qui, 14, '0'), 'magasin', jsonb_build_object('nom', 'Hichem', 'telephone', p_tel),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('d100'), 'quantite', 1)), '{"mode": "comptoir"}', jsonb_strip_nulls(jsonb_build_object('paye_par', p_par)), true, null, 100000)) $$;
create function tests.lignes(p_qui text) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', l.quantite, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = p_qui) $$;
create function tests.echange(p_qui text, p_de text, p_contre text, p_a_encaisser bigint, p_a_rendre bigint, p_ecart jsonb) returns text language sql volatile as $$
  select tests.retient(p_qui, public.gestion_echanger(tests.id('A'), tests.n(p_de), 'ech-354-' || rpad(replace(p_qui, '_', '-'), 14, '0'), tests.lignes(p_de),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'erreur', null, '{"mode": "place"}', p_ecart, false, p_a_encaisser, p_a_rendre)) $$;
create function tests.rend(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), tests.lignes(p_qui), 'erreur', null, p_montant, p_mode) $$;
create function tests.peut(p_qui text) returns jsonb language sql stable as $$ select public.gestion_retours_commande(tests.id('A'), tests.n(p_qui)) -> 'rendre' $$;
create function tests.caisse() returns text language sql stable as $$
  select concat_ws(' ', x #>> '{caisse,especes}', x #>> '{caisse,carte}', x #>> '{caisse,cheque}', x #>> '{caisse,rendu}', coalesce(x #>> '{caisse,carte_rendue}', '0'), x #>> '{caisse,dans_la_caisse}')
    from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'au_magasin') x $$;
create function tests.dernier(p_qui text) returns text language sql stable security definer as $$
  select mode || ' ' || montant_millimes || case when de_la_caisse then ' de la caisse' else '' end from public.commande_remboursements where commande_id = (select id from n where qui = p_qui) and mode <> 'echange' order by created_at desc, montant_millimes desc limit 1 $$;
create function tests.histoire(p_qui text) returns text language sql stable security definer as $$
  select string_agg(commentaire, ' | ' order by created_at) from public.commande_evenements where commande_id = (select id from n where qui = p_qui) $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'disj-100', 'Disjoncteur 100', true), (tests.nouvel_id('p2'), tests.id('A'), 'disj-120', 'Disjoncteur 120', true), (tests.nouvel_id('p3'), tests.id('A'), 'disj-70', 'Disjoncteur 70', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('d100'), tests.id('A'), tests.id('p1'), 'D-100', '{}', 100000, 500), (tests.nouvel_id('d120'), tests.id('A'), tests.id('p2'), 'D-120', '{}', 120000, 500), (tests.nouvel_id('d70'), tests.id('A'), tests.id('p3'), 'D-70', '{}', 70000, 500);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. L'écart d'un échange, payé par carte
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.vend('v1'), tests.vend('v2'), tests.vend('v3');
select is(tests.caisse(), '300000 0 0 0 0 300000', 'trois ventes en espèces');
select tests.echange('e1', 'v1', 'd120', 20000, 0, '{"paye_par": "carte", "paye_reference": "ticket 0412"}');
select is((tests.c('e1')).paye_par || ' ' || (tests.c('e1')).paye_reference, 'carte ticket 0412', 'l''écart de 20 est payé par carte, et le numéro du ticket suit');
select is(tests.caisse(), '300000 20000 0 0 0 300000', 'il ne compte pas dans le tiroir');
select tests.echange('e2', 'v2', 'd120', 20000, 0, '{}');
select is((tests.c('e2')).paye_par, null, 'rien de dit : en espèces, comme une vente');
select is(tests.caisse(), '320000 20000 0 0 0 320000', 'et il est dans le tiroir');
select is(tests.indice($$ select tests.echange('e3', 'v3', 'd120', 20000, 0, '{"paye_par": "troc"}') $$), 'paye_par', 'un moyen inconnu est refusé');
select is(tests.indice(format($$ select tests.echange('e3', 'v3', 'd120', 20000, 0, '{"paye_par": "cheque", "paye_reference": "%s"}') $$, repeat('9', 81))), 'paye_par', 'une référence sans fin aussi');
select tests.echange('e3', 'v3', 'd70', 0, 30000, '{"mode": "especes", "paye_par": "carte"}');
select is((tests.c('e3')).paye_par, null, 'contre moins cher : rien n''est payé, aucun moyen ne reste écrit');
select is(tests.dernier('v3'), 'especes 30000 de la caisse', 'l''écart rendu sort du tiroir');

-- Un client professionnel règle plus tard : l'écart suit ses conditions, le moyen envoyé ne compte pas.
reset role;
select tests.nouvel_id('fiche_pro');
insert into public.clients (id, boutique_id, nom, telephone) values (tests.id('fiche_pro'), tests.id('A'), 'Bâtiplus', '+21620111222');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, reglement_moyen, reglement_delai) values (tests.id('A'), tests.id('fiche_pro'), 'valide', 'Bâtiplus SARL', 'virement', 30);
select tests.connecte('proprio_a');
select tests.vend('pro', null, '20111222');
select tests.echange('pro_e', 'pro', 'd120', 20000, 0, '{"paye_par": "carte"}');
select is((tests.c('pro_e')).mode_paiement::text || ' ' || coalesce((tests.c('pro_e')).paye_par, 'rien'), 'echeance rien', 'à échéance : rien n''est payé sur place');

-- ---------------------------------------------------------------------
-- 2. Une vente payée par carte se rend sur la carte
-- ---------------------------------------------------------------------
select tests.vend('c1', 'carte'), tests.vend('c2', 'carte'), tests.vend('c3', 'carte'), tests.vend('c4', 'carte'), tests.vend('c5', 'carte'), tests.vend('liquide');
create temp table avant as select tests.caisse() as dit;
select is((select dit from avant), '420000 520000 0 30000 0 390000', 'cinq ventes par carte de plus, une en espèces');
select is((tests.peut('c1') ->> 'carte_millimes')::bigint, 100000::bigint, 'l''écran sait que 100 peuvent revenir sur la carte');
select is(tests.peut('liquide'), 'null'::jsonb, 'une vente en espèces n''a rien de particulier');
select is((tests.rend('c1', 100000, 'carte') ->> 'mode'), 'carte', 'rendue sur la carte');
select is(tests.dernier('c1'), 'carte 100000', 'jamais notée « de la caisse »');
select is(tests.caisse(), '420000 520000 0 30000 100000 390000', 'le tiroir ne bouge pas ; le terminal, si');
select matches(tests.histoire('c1'), '100,000 TND rendus sur sa carte', 'l''historique le dit');
select is(tests.indice($$ select tests.rend('liquide', 100000, 'carte') $$), 'mode', 'payée en espèces, elle ne se rend pas sur une carte');
select is(tests.indice($$ select tests.rend('liquide', 0, 'carte') $$), 'montant', 'sans montant non plus');
select is(tests.indice($$ select tests.rend('c2', 100001, 'carte') $$), 'montant', 'ni plus que la vente');
select lives_ok($$ select tests.rend('c2', 100000, 'especes') $$, 'par carte, on peut toujours rendre en espèces');

-- Contre plus cher, 20 en espèces : la carte n'en a payé que 100.
select tests.echange('c3_e', 'c3', 'd120', 20000, 0, '{"paye_par": "especes"}');
select is((tests.peut('c3_e') ->> 'carte_millimes') || ' sur ' || (tests.peut('c3_e') ->> 'recu_millimes'), '100000 sur 120000', 'la carte de la première vente compte encore après un échange');
select is(tests.indice($$ select tests.rend('c3_e', 120000, 'carte') $$), 'mode', 'le terminal ne rend pas les 20 payés en espèces');
select throws_like($$ select tests.rend('c3_e', 120000, 'carte') $$, 'Sur sa carte, on peut encore rendre 100,000 TND, pas plus%', 'et la phrase dit combien');
select lives_ok($$ select tests.rend('c3_e', 100000, 'carte') $$, 'mais les 100, oui');
select is(tests.peut('c3') -> 'carte_millimes', null, 'et une seule fois');

-- Contre moins cher : l'écart revient sur la carte.
select tests.echange('c4_e', 'c4', 'd70', 0, 30000, '{"mode": "carte"}');
select is(tests.dernier('c4'), 'carte 30000', 'l''écart d''un échange revient sur la carte');
select is((tests.peut('c4') ->> 'carte_millimes')::bigint, 70000::bigint, 'il en reste 70');

-- Annuler un échange en gardant la pièce : l'argent peut revenir sur la carte.
select tests.echange('c5_e', 'c5', 'd100', 0, 0, '{}');
select lives_ok($$ select public.gestion_annuler_echange(tests.id('A'), tests.n('c5_e'), 'rendre', 100000, 'carte') $$, 'échange annulé, la pièce gardée, l''argent rendu sur la carte');
select is(tests.dernier('c5'), 'carte 100000', 'noté sur la première vente');

-- Rendue sur la carte, une vente ne redevient pas « en espèces » : le terminal aurait rendu ce qu'il n'a pas reçu.
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), tests.n('c1'), 'especes') $$), 'paye_par', 'rendue sur la carte : elle reste payée par carte');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), tests.n('c3'), 'especes') $$), 'paye_par', 'rendue sur la carte après un échange : aussi');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), tests.n('e1'), 'especes') $$), null, 'un écart payé par carte, rien de rendu : il se corrige');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), tests.n('e1'), 'carte', 'ticket 0412') $$), null, 'et se remet');
select is(tests.indice($$ select public.gestion_paye_par(tests.id('A'), tests.n('c2'), 'especes') $$), null, 'par carte mais rendue en espèces : se corrige aussi');

-- Le service après-vente rend aussi sur la carte, et seulement ce qu'elle a payé.
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav') on conflict (boutique_id, module) do update set actif = true;
select tests.connecte('proprio_a');
select tests.vend('panne', 'carte'), tests.vend('panne2');
reset role;
insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id, produit_nom, description, statut, quantite)
select tests.id('A'), 500 + row_number() over (), 'SAV-' || n.qui, tests.id('fiche_client_a'), n.id, l.id, 'Disjoncteur 100', 'Il saute tout seul', 'en_cours', 1
  from n join public.commande_lignes l on l.commande_id = n.id where n.qui in ('panne', 'panne2');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-panne', 'en_cours', 'resolue', 'remboursement', null, '{"mode": "carte", "montant_millimes": 100000}') $$, 'un SAV remboursé sur la carte');
select is(tests.dernier('panne'), 'carte 100000', 'noté sur la vente, hors du tiroir');
select is(tests.indice($$ select public.gestion_avancer_sav(tests.id('A'), 'SAV-panne2', 'en_cours', 'resolue', 'remboursement', null, '{"mode": "carte", "montant_millimes": 100000}') $$), 'mode', 'payée en espèces : pas sur une carte');

-- ---------------------------------------------------------------------
-- 3. Les règles en base
-- ---------------------------------------------------------------------
reset role;
select is(private.dit_rendu('carte', 100000, 27000), '27,000 TND déduits de ce qu''il devait, 73,000 TND rendus sur sa carte', 'une part déduite, le reste sur la carte');
select throws_ok(format($$ insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, de_la_caisse) values (%L, %L, 1000, 'carte', true) $$, tests.id('A'), (select id from n where qui = 'c1')), '23514', null, 'la carte ne sort jamais du tiroir');
select throws_ok(format($$ insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode) values (%L, %L, 0, 'carte') $$, tests.id('A'), (select id from n where qui = 'c1')), '23514', null, 'ni pour zéro');
select is((select sum(montant_millimes)::bigint from public.commande_remboursements where boutique_id = tests.id('A') and mode = 'carte'), 430000::bigint, 'en tout : 100, 100, 30, 100 et 100');
select is(private.touche_de(tests.c('c1')), 0::bigint, 'et « encaissés » a rendu ses 100');
select * from finish();
rollback;
