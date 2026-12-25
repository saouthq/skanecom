-- =====================================================================
-- 394 · La tournée ne compte que les colis prêts (N097) : les bordereaux
--       disent ce qui manque, comme la liste ; une précommande n'y est pas
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.passe(p_cle text, p_v text, p_q integer, p_total bigint) returns text language sql volatile as $$
  select public.passer_commande(tests.id('A'), 'cle-394-' || p_cle, jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_v), 'quantite', p_q)),
    '{"nom": "Walid Hamdi", "telephone": "20123456", "accepte_conditions": true}', '{"ligne1": "12 rue de la Paix", "ville": "Gabès", "gouvernorat": "gabes"}', p_total) ->> 'numero' $$;
create temp table n (qui text primary key, numero text) on commit drop;
grant all on n to anon, authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
-- Ce que rend un écran, commande par commande : « bouche · 1 pièce à « Magasin Sfax » ».
create function tests.attendent(p_bordereaux jsonb) returns text language sql stable as $$
  select string_agg((select qui from n where n.numero = c ->> 'numero') || coalesce(' · ' || (c ->> 'attend'), '') || case when (c ->> 'attend_arrivage')::boolean then ' · arrivage' else '' end, ', ' order by c ->> 'numero')
    from jsonb_array_elements(p_bordereaux -> 'commandes') c $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('vis'), tests.id('A'), tests.id('produit_a'), 'T394-VIS', '{"couleur": "Rouge"}', 1000, 0),
  (tests.nouvel_id('gond'), tests.id('A'), tests.id('produit_a'), 'T394-GOND', '{"couleur": "Vert"}', 2000, 0);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'),
  (tests.id('A'), 'stock.lieux', 'true'), (tests.id('A'), 'catalogue.precommandes', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.reglages set valeur = '"fixe"' where boutique_id = tests.id('A') and cle = 'livraison.mode_frais';
-- La commande du décor n'est pas de la tournée.
update public.commandes set statut = 'annulee', motif_annulation = 'Hors du décor' where boutique_id = tests.id('A');
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Gabès');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Magasin Gabès'), '{gabes}');
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Magasin Gabès'), 'reception', 4);
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Magasin Sfax'), 'reception', 2);
select public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Conteneur', current_date + 10, jsonb_build_array(jsonb_build_object('variante_id', tests.id('gond'), 'quantite', 5)));
reset role;

select tests.anonyme();
insert into n select 'prete', tests.passe('0001-prete', 'vis', 1, 7000);
insert into n select 'attend', tests.passe('0002-attend', 'vis', 4, 10000);
insert into n select 'avance', tests.passe('0003-avance', 'gond', 2, 10000);
reset role;
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero in (select numero from n);

select tests.connecte('prepa_a');
select is(tests.attendent(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer')), 'prete, attend · 1 pièce à « Magasin Sfax »',
  'à préparer : l''écran sait laquelle n''est pas prête, et ce qui lui manque ; la précommande n''y est pas');
select is((select string_agg((select qui from n where n.numero = c ->> 'numero') || coalesce(' · ' || (c ->> 'attend'), ''), ', ' order by c ->> 'numero')
             from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'a_preparer') -> 'commandes') c),
  tests.attendent(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer')), 'mot pour mot ce que dit la liste');
select is(tests.attendent(public.gestion_bordereaux(tests.id('A'), array[tests.n('avance'), tests.n('attend')])), 'attend · 1 pièce à « Magasin Sfax », avance · arrivage',
  'demandées par leur numéro, elles disent aussi pourquoi elles ne partent pas');
select is(public.gestion_expedier_lot(tests.id('A'), array[tests.n('prete'), tests.n('attend'), tests.n('avance')]),
  jsonb_build_object('faites', jsonb_build_array(tests.n('prete')), 'attendent', jsonb_build_array(tests.n('attend')), 'ignorees', jsonb_build_array(tests.n('avance'))),
  'et la remise au livreur dit la même chose : une seule part');

-- La pièce est en route, puis reçue : la commande entre dans la tournée.
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_envoyer_pieces(%L, %L, %L) $$, tests.id('A'), tests.lieu('Magasin Sfax'),
  jsonb_build_array(jsonb_build_object('numero', tests.n('attend'), 'variante_id', tests.id('vis')))), 'Sfax envoie la pièce');
select is(tests.attendent(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer')), 'attend · 1 pièce en route depuis « Magasin Sfax »', 'en route, elle n''est pas encore prête');
reset role;
create temp table e on commit drop as select array_agg(x.id) as ids from public.commande_envois x where x.boutique_id = tests.id('A');
grant select on e to authenticated;
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_recevoir_pieces(%L, %L) $$, tests.id('A'), (select ids from e)), 'Gabès la reçoit');
select is(tests.attendent(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer')), 'attend', 'elle ne manque plus de rien');
select is((select jsonb_agg(c ->> 'attend') from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), null, 'expediees') -> 'commandes') c), '[null]'::jsonb,
  'une commande déjà partie n''attend rien');
select is((select count(*)::integer from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), null, 'expediees') -> 'commandes')), 1, 'et la tournée en route la compte');

select * from finish();
rollback;
