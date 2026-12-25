-- =====================================================================
-- 393 · Une commande part du lieu qui a tout (N094) : la vitrine, la
--       saisie, l'échange, une adresse changée ; sinon, celui qui dessert
-- =====================================================================
begin;
\ir outils.psql

select plan(25);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.part_de(p_numero text) returns text language sql volatile security definer set search_path = '' as $$
  select x.nom from public.commandes c join public.lieux_stock x on x.id = c.lieu_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.l(p_v text, p_q integer) returns jsonb language sql stable as $$ select jsonb_build_object('variante_id', tests.id(p_v), 'quantite', p_q) $$;
create function tests.passe(p_cle text, p_gouv text, p_lignes jsonb, p_total bigint) returns text language sql volatile as $$
  select public.passer_commande(tests.id('A'), 'cle-393-' || p_cle, p_lignes,
    '{"nom": "Walid Hamdi", "telephone": "20123456", "accepte_conditions": true}', jsonb_build_object('ligne1', '12 rue de la Paix', 'ville', 'Ville', 'gouvernorat', p_gouv), p_total) ->> 'numero' $$;
create function tests.saisie(p_cle text, p_lignes jsonb, p_livraison jsonb, p_total bigint) returns text language sql volatile as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-393-' || p_cle, 'telephone', '{"nom": "Mourad Zarzis", "telephone": "20999888"}', p_lignes,
    '{"mode": "domicile", "ligne1": "Route de Djerba", "ville": "Zarzis", "gouvernorat": "medenine"}'::jsonb || p_livraison, '{}', true, null, p_total) ->> 'numero' $$;
create function tests.propose(p_lignes jsonb, p_livraison jsonb default '{"mode": "domicile", "gouvernorat": "medenine"}') returns jsonb language sql volatile as $$
  select public.gestion_chiffrer_saisie(tests.id('A'), '20999888', p_lignes, p_livraison) -> 'depart' $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('vis'), tests.id('A'), tests.id('produit_a'), 'T393-VIS', '{"couleur": "Rouge"}', 1000, 0),
  (tests.nouvel_id('gond'), tests.id('A'), tests.id('produit_a'), 'T393-GOND', '{"couleur": "Vert"}', 2000, 0);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'), (tests.id('A'), 'stock.lieux', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.reglages set valeur = '"fixe"' where boutique_id = tests.id('A') and cle = 'livraison.mode_frais';
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Gabès');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Magasin Gabès'), '{gabes,medenine}');
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Magasin Sfax'), 'reception', 100);
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('gond'), tests.lieu('Magasin Sfax'), 'reception', 20);
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Magasin Gabès'), 'reception', 10);
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Dépôt'), 'reception', 100);
reset role;

-- ---------------------------------------------------------------------
-- La vitrine
-- ---------------------------------------------------------------------
select tests.anonyme();
create temp table n on commit drop as
  select 'tout_sfax' as qui, tests.passe('vitrine-0001', 'medenine', jsonb_build_array(tests.l('vis', 60), tests.l('gond', 5)), 76000) as numero;
insert into n select 'egalite', tests.passe('vitrine-0002', 'medenine', jsonb_build_array(tests.l('vis', 2)), 8000);
insert into n select 'nord', tests.passe('vitrine-0003', 'tunis', jsonb_build_array(tests.l('vis', 1)), 7000);
grant all on n to authenticated;
reset role;
select is(tests.part_de(numero), 'Magasin Sfax', 'Zarzis, dessert par Gabès qui n''a presque rien : elle part de Sfax, qui a tout') from n where qui = 'tout_sfax';
select is((select count(*)::integer from public.commandes c cross join lateral private.pieces_attendues(c) where c.boutique_id = tests.id('A') and c.numero = n.numero), 0, 'et rien n''est à faire venir') from n where qui = 'tout_sfax';
select is(tests.part_de(numero), 'Magasin Gabès', 'tout le monde a ses deux vis : à égalité, le lieu du gouvernorat') from n where qui = 'egalite';
select is(tests.part_de(numero), 'Magasin Sfax', 'un gouvernorat que personne ne dessert : le lieu qui sert les commandes, comme avant') from n where qui = 'nord';

-- ---------------------------------------------------------------------
-- La saisie : proposé avant d'enregistrer, demandé quand personne n'a tout
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.propose(jsonb_build_array(tests.l('gond', 5))), jsonb_build_object('lieu', tests.lieu('Magasin Sfax'), 'dessert', tests.lieu('Magasin Gabès'), 'habituel', tests.lieu('Magasin Gabès')),
  'l''écran sait qui a tout, et qui dessert Médenine');
select is(tests.propose(jsonb_build_array(tests.l('vis', 3))) ->> 'lieu', tests.lieu('Magasin Gabès')::text, 'à égalité, il propose Gabès');
-- (vis : 39 à Sfax, 8 à Gabès, 100 au dépôt ; gond : 15 à Sfax)
select is(tests.propose(jsonb_build_array(tests.l('vis', 60), tests.l('gond', 5))) -> 'lieu', 'null'::jsonb, 'personne n''a tout : aucun lieu proposé');
select is(tests.propose(jsonb_build_array(tests.l('vis', 1)), '{"mode": "comptoir"}'), 'null'::jsonb, 'une vente au comptoir : la question ne se pose pas');
select is(tests.propose(jsonb_build_array(tests.l('vis', 1)), '{"mode": "domicile"}'), 'null'::jsonb, 'sans gouvernorat : pas encore');

insert into n select 'saisie', tests.saisie('saisie-0001', jsonb_build_array(tests.l('gond', 2)), '{}', 10000);
select is(tests.part_de(numero), 'Magasin Sfax', 'rien de choisi : le lieu qui a tout') from n where qui = 'saisie';
insert into n select 'choisie', tests.saisie('saisie-0002', jsonb_build_array(tests.l('vis', 60), tests.l('gond', 5)), jsonb_build_object('depart', tests.lieu('Dépôt')), 76000);
select is(tests.part_de(numero), 'Dépôt', 'le lieu choisi par l''équipe l''emporte') from n where qui = 'choisie';
insert into n select 'personne', tests.saisie('saisie-0003', jsonb_build_array(tests.l('vis', 40), tests.l('gond', 5)), '{}', 56000);
select is(tests.part_de(numero), 'Magasin Gabès', 'personne n''a tout, rien de choisi : celui qui dessert') from n where qui = 'personne';
select throws_ok(format($$ select tests.saisie('saisie-0004', jsonb_build_array(tests.l('vis', 1)), '{"depart": "%s"}', 7000) $$, gen_random_uuid()), 'P0002', null, 'un lieu inconnu est refusé');

-- La fiche dit qui dessert, pour expliquer.
select is(public.gestion_commande(tests.id('A'), numero) #>> '{lieu,dessert}', tests.lieu('Magasin Gabès')::text, 'la fiche sait que Gabès dessert cette adresse') from n where qui = 'saisie';
select is(public.gestion_commande(tests.id('A'), numero) #> '{lieu,dessert}', 'null'::jsonb, 'personne ne dessert Tunis') from n where qui = 'nord';

-- ---------------------------------------------------------------------
-- Une adresse changée : de Tunis à Zarzis
-- ---------------------------------------------------------------------
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('vis'), tests.lieu('Magasin Gabès'), 'reception', 5);
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('gond'), tests.lieu('Magasin Sfax'), 'reception', 10);
insert into n select 'demenage', tests.saisie('saisie-0005', jsonb_build_array(tests.l('gond', 3)), '{"gouvernorat": "tunis", "ville": "Tunis"}', 12000);
select public.gestion_modifier_livraison(tests.id('A'), numero, '{"ligne1": "Rue du port", "ville": "Zarzis", "gouvernorat": "medenine"}', false, 12000) from n where qui = 'demenage';
select is(tests.part_de(numero), 'Magasin Sfax', 'elle part à Zarzis, mais Gabès n''a pas de gonds : elle reste à Sfax') from n where qui = 'demenage';
insert into n select 'suit', tests.saisie('saisie-0006', jsonb_build_array(tests.l('vis', 1)), '{"gouvernorat": "tunis", "ville": "Tunis"}', 7000);
select public.gestion_modifier_livraison(tests.id('A'), numero, '{"ligne1": "Rue du port", "ville": "Zarzis", "gouvernorat": "medenine"}', false, 7000) from n where qui = 'suit';
select is(tests.part_de(numero), 'Magasin Gabès', 'Gabès a sa vis : elle suit l''adresse') from n where qui = 'suit';
select matches((select h ->> 'commentaire' from jsonb_array_elements(public.gestion_commande(tests.id('A'), numero) -> 'historique') h where h ->> 'commentaire' like 'Lieu changé%'),
  'Magasin Sfax → Magasin Gabès, qui dessert la nouvelle adresse', 'et l''historique dit pourquoi') from n where qui = 'suit';

-- ---------------------------------------------------------------------
-- L'échange envoyé
-- ---------------------------------------------------------------------
select public.gestion_expedier(tests.id('A'), numero, 'confirmee', 'Aramex') from n where qui = 'suit';
select public.gestion_livrer(tests.id('A'), numero, 'expediee') from n where qui = 'suit';
reset role;
create temp table ligne on commit drop as select l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id join n on n.numero = c.numero where n.qui = 'suit' and c.boutique_id = tests.id('A');
grant select on ligne to authenticated;
select tests.connecte('proprio_a');
create temp table simule on commit drop as
  select public.gestion_echanger(tests.id('A'), n.numero, 'cle-393-echange-0001', jsonb_build_array(jsonb_build_object('ligne_id', ligne.id, 'quantite', 1, 'remettre', true)),
    jsonb_build_array(tests.l('gond', 1)), null, null, '{"mode": "envoi"}'::jsonb, null, true) as r from n, ligne where n.qui = 'suit';
select is(r #>> '{depart,lieu}', tests.lieu('Magasin Sfax')::text, 'avant d''enregistrer, l''écran propose Sfax') from simule;
select is((select string_agg((l ->> 'nom') || ' ' || (l ->> 'manquent'), ', ') from simule, jsonb_array_elements(r -> 'lieux') l), 'Magasin Sfax 0, Magasin Gabès 1, Dépôt 1', 'et ce qui manque à chacun');
create temp table e on commit drop as
  select public.gestion_echanger(tests.id('A'), n.numero, 'cle-393-echange-0001', jsonb_build_array(jsonb_build_object('ligne_id', ligne.id, 'quantite', 1, 'remettre', true)),
    jsonb_build_array(tests.l('gond', 1)), 'taille', null, '{"mode": "envoi"}'::jsonb, null, false, 1000, 0) as r from n, ligne where n.qui = 'suit';
select is(r ->> 'enregistre', 'true', 'l''échange est enregistré') from e;
select is(tests.part_de(r ->> 'numero'), 'Magasin Sfax', 'Gabès n''a pas de gond : l''échange part de Sfax') from e;
reset role;

-- Quelqu'un qui ne travaille qu'à Gabès : sa vente part de Gabès, il n'y a rien à lui demander.
update plateforme.membres set lieu_id = tests.lieu('Magasin Gabès') where boutique_id = tests.id('A') and user_id = tests.id('confirm_a');
select tests.connecte('confirm_a');
select is(tests.propose(jsonb_build_array(tests.l('gond', 1))), 'null'::jsonb, 'une personne d''un seul lieu : pas de question');
reset role;

-- Annulée : ses pièces retournent là où elles ont été prises, pas chez celui qui dessert l'adresse.
create temp table avant on commit drop as select x.nom, s.variante_id, s.quantite from public.stock_lieux s join public.lieux_stock x on x.id = s.lieu_id where s.variante_id in (tests.id('vis'), tests.id('gond'));
select tests.connecte('proprio_a');
select public.gestion_annuler(tests.id('A'), numero, 'recue', 'Le client a changé d''avis') from n where qui = 'tout_sfax';
reset role;
select is((select string_agg(x.nom || ' ' || (s.quantite - coalesce(a.quantite, 0)), ', ' order by s.quantite - coalesce(a.quantite, 0))
             from public.stock_lieux s join public.lieux_stock x on x.id = s.lieu_id left join avant a on a.nom = x.nom and a.variante_id = s.variante_id
            where s.variante_id in (tests.id('vis'), tests.id('gond')) and s.quantite <> coalesce(a.quantite, 0)),
  'Magasin Sfax 5, Magasin Sfax 60', 'annulée : les cinq gonds et les soixante vis reviennent à Sfax');
select ok((select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.id in (tests.id('vis'), tests.id('gond'))),
  'à la fin, la somme des lieux est toujours le stock à vendre');

select * from finish();
rollback;
