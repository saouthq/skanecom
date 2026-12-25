-- =====================================================================
-- 350 · « Encaissés » ne compte que de l'argent, dans « Aujourd'hui » et dans
--       la console (alpha, Nadia N098, Mourad N070 ; …_encaisse_sans_les_avoirs).
--       Un foulard à 35 TND, une robe à 89.
-- =====================================================================
begin;
\ir outils.psql

select plan(16);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_reponse jsonb) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_reponse ->> 'numero' returning numero $$;
create function tests.vend(p_qui text, p_article text, p_ajust jsonb, p_total bigint) returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-350-' || rpad(p_qui, 14, '0'), 'magasin', '{"nom": "Ines", "telephone": "20777666"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_article), 'quantite', 1)), '{"mode": "comptoir"}', p_ajust, true, null, p_total)) $$;
create function tests.rend(p_qui text, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui),
    (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.boutique_id = tests.id('A') and l.commande_id = (select id from n where qui = p_qui)),
    'taille', null, p_montant, p_mode) $$;
create function tests.code(p_qui text) returns text language sql stable security definer as $$
  select p.code from public.codes_promo p join public.commande_remboursements r on r.boutique_id = p.boutique_id and r.code_promo_id = p.id where r.commande_id = (select id from n where qui = p_qui) and r.mode = 'avoir' $$;
create function tests.jour() returns bigint language sql stable as $$ select (public.gestion_aujourdhui(tests.id('A')) #>> '{journee,livrees_millimes}')::bigint $$;
-- La tuile de la console, lue comme la plateforme la lit.
create function tests.semaine() returns bigint language sql stable security definer set search_path = '' as $$
  select (x #>> '{commandes,encaisse_semaine}')::bigint from jsonb_array_elements(public.console_pilotage()) x where x ->> 'id' = tests.id('A')::text $$;
-- Ce que le tableau de bord appelle « Reçu », moins ce qui a été rendu en argent : la caisse.
create function tests.tableau() returns bigint language sql stable as $$
  select (a ->> 'recu_millimes')::bigint + (a ->> 'rendu_avoir_millimes')::bigint - (a ->> 'par_avoir_millimes')::bigint
    from (select public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1) -> 'argent' as a) t $$;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'foulard-350', 'Foulard', true), (tests.nouvel_id('p2'), tests.id('A'), 'robe-350', 'Robe', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('p1'), 'FOU-350', '{}', 35000, 50), (tests.nouvel_id('robe'), tests.id('A'), tests.id('p2'), 'ROB-350', '{}', 89000, 50);
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select tests.vend('robe', 'robe', '{}', 89000);
select is(tests.jour(), 89000::bigint, 'une robe vendue au comptoir : 89 encaissés');

-- Rendue en avoir : les 89 sont toujours dans le tiroir.
select tests.rend('robe', 89000, 'avoir');
select is(tests.jour(), 89000::bigint, 'rendue en avoir : aucun dinar n''est sorti');
select is(tests.jour(), tests.tableau(), 'comme « Reçu » au tableau de bord');

-- Le cas de Nadia : 35 dont une part en avoir. Ici tout passe en avoir.
select tests.vend('foulard', 'foulard', jsonb_build_object('code', tests.code('robe')), 0);
select is(tests.jour(), 89000::bigint, 'un foulard réglé tout en avoir : rien de plus');
select tests.vend('robe2', 'robe', jsonb_build_object('code', tests.code('robe')), 35000);
select is(tests.jour(), 124000::bigint, 'une robe réglée 54 en avoir et 35 en espèces : 35 de plus');
select is(tests.jour(), tests.tableau(), 'toujours comme le tableau de bord');
select is(public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1) #>> '{argent,par_avoir_millimes}', '89000', 'qui dit à part ce qui est payé en avoir');

-- Rendue à son tour, en avoir : 89, sa part d'avoir comprise. Sans sortir un dinar.
select tests.rend('robe2', 89000, 'avoir');
select is(tests.jour(), 124000::bigint, 'rapportée contre un avoir de 89 : l''encaissé ne descend pas sous ce qui est entré');

-- Rendue en espèces : cela sort.
select tests.vend('robe3', 'robe', '{}', 89000);
select tests.rend('robe3', 89000, 'especes');
select is(tests.jour(), 124000::bigint, 'vendue puis remboursée en espèces : entré, ressorti');
select is(tests.jour(), tests.tableau(), 'et le tableau de bord le dit aussi');
reset role;
select is(tests.semaine(), 124000::bigint, 'la console dit le même chiffre');

-- Ce qu'un professionnel doit encore n'est pas encaissé, sur la console non plus.
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.commandes (id, boutique_id, numero, client_id, statut, mode_paiement, mode_livraison, contact_nom, contact_telephone, sous_total_millimes, total_millimes, livree_at, reglement_moyen, echeance_le)
select tests.nouvel_id('pro'), boutique_id, numero || '-PRO', client_id, 'livree', 'echeance', 'retrait', contact_nom, contact_telephone, 200000, 200000, now(), 'cheque', current_date + 30
  from public.commandes where id = (select id from n where qui = 'robe');
select is(private.touche_de(c), 0::bigint, 'à échéance : rien d''encaissé') from public.commandes c where id = tests.id('pro');
select is(tests.semaine(), 124000::bigint, 'et la tuile de la console n''ajoute pas les 200 dus');
update public.commandes set regle_millimes = 50000 where id = tests.id('pro');
select is(tests.semaine(), 174000::bigint, 'réglés : ils y sont');
select tests.connecte('proprio_a');
select is(tests.jour(), 174000::bigint, '« Aujourd''hui » aussi');

reset role;
select ok(not has_function_privilege('authenticated', 'private.touche_de(public.commandes)', 'execute'), 'le calcul reste interne');

select * from finish();
rollback;
