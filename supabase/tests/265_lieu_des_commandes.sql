-- =====================================================================
-- 265 · Chaque commande sait d'où elle part (…_lieu_des_commandes) : le lieu
--       qui dessert le gouvernorat, où prendre les pièces, changer de lieu
-- =====================================================================
begin;
\ir outils.psql

select plan(57);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.dans(p_nom text) returns integer language sql volatile security definer set search_path = '' as $$
  select coalesce((select s.quantite from public.stock_lieux s where s.lieu_id = tests.lieu(p_nom) and s.variante_id = tests.id('rouge')), 0) $$;
create function tests.somme() returns boolean language sql volatile security definer set search_path = '' as $$
  select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.boutique_id = tests.id('A') $$;
create function tests.commande_de(p_numero text) returns public.commandes language sql volatile security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.passe(p_cle text, p_gouv text, p_q integer) returns text language sql volatile as $$
  select public.passer_commande(tests.id('A'), 'cle-265-' || p_cle, jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', p_q)),
    '{"nom": "Walid Hamdi", "telephone": "20123456", "accepte_conditions": true}', jsonb_build_object('ligne1', '12 rue de la Paix', 'ville', 'Ville', 'gouvernorat', p_gouv), p_q * 150000 + 6000) ->> 'numero' $$;
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 12);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.reglages set valeur = '"fixe"' where boutique_id = tests.id('A') and cle = 'livraison.mode_frais';
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Un seul stock : rien
-- ---------------------------------------------------------------------
insert into n select 'avant', tests.passe('avant-000001', 'tunis', 2);
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'avant'), null, 'un seul stock : la commande n''a pas de lieu');
select tests.connecte('proprio_a');
select is(public.gestion_commande(tests.id('A'), numero) -> 'lieux', 'null'::jsonb, 'la fiche ne propose aucun lieu') from n where qui = 'avant';
select is(public.gestion_commande(tests.id('A'), numero) #> '{lignes,0,prises}', 'null'::jsonb, 'ni où prendre les pièces') from n where qui = 'avant';
select is(public.gestion_liste_commandes(tests.id('A')) -> 'lieux', 'null'::jsonb, 'ni la liste');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') -> 'lieux', 'null'::jsonb, 'ni les bordereaux');
select is(public.gestion_saisie(tests.id('A')) -> 'lieux', 'null'::jsonb, 'ni la saisie');
select throws_ok(format($$ select public.gestion_changer_lieu_commande(%L, %L, %L) $$, tests.id('A'), (select numero from n where qui = 'avant'), gen_random_uuid()), 'P0002', null, 'et on n''en change pas');

-- ---------------------------------------------------------------------
-- Trois lieux ; Gabès sert le sud
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
reset role;
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'avant'), tests.lieu('Sfax'), 'le premier lieu reçoit les commandes en cours');
select tests.connecte('proprio_a');
select is(public.gestion_commande(tests.id('A'), numero) -> 'lieux', 'null'::jsonb, 'un seul lieu nommé : toujours rien à choisir') from n where qui = 'avant';
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 4);
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Dépôt'), 3);
-- (rouge : 3 à Sfax, 4 à Gabès, 3 au dépôt ; 10 à vendre)
select is(public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Gabès'), '{gabes,medenine}'), 2, 'Gabès sert d''abord Gabès et Médenine');
select is(public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Dépôt'), '{medenine,tataouine}'), 2, 'le dépôt prend Médenine');
select is(public.gestion_lieux(tests.id('A')) #>> '{lieux,1,dessert}', '["gabes"]', 'un gouvernorat n''a qu''un lieu : Gabès l''a perdu');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Dépôt'), '{}');
select throws_like(format($$ select public.gestion_regler_desserte_lieu(%L, %L, '{atlantide}') $$, tests.id('A'), tests.lieu('Gabès')), '%inconnu%', 'un gouvernorat inconnu se dit');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_regler_desserte_lieu(%L, %L, '{gabes}') $$, tests.id('A'), tests.lieu('Gabès')), '42501', null, 'la préparation ne règle pas la desserte');
reset role;

select tests.anonyme();
insert into n select 'gabes', tests.passe('gabes-000001', 'gabes', 3);
insert into n select 'tunis', tests.passe('tunis-000001', 'tunis', 2);
reset role;
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'gabes'), tests.lieu('Gabès'), 'livrée à Gabès : elle part de Gabès');
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'tunis'), tests.lieu('Sfax'), 'livrée ailleurs : du lieu qui sert les commandes, comme avant');
select is(tests.dans('Gabès') || ' ' || tests.dans('Sfax') || ' ' || tests.dans('Dépôt'), '1 1 3', 'les pièces sortent de Gabès pour l''une, de Sfax pour l''autre');
select ok(tests.somme(), 'la somme des lieux reste le stock à vendre');
insert into n select 'grosse', tests.passe('grosse-00001', 'gabes', 4);
select is(tests.dans('Gabès') || ' ' || tests.dans('Sfax') || ' ' || tests.dans('Dépôt'), '0 0 1', 'quatre pour Gabès, qui n''en a qu''une : puis Sfax, puis le dépôt');

select tests.connecte('prepa_a');
select is((select string_agg((x ->> 'quantite') || ' ' || (x ->> 'lieu'), ', ') from n, jsonb_array_elements(public.gestion_commande(tests.id('A'), numero) #> '{lignes,0,prises}') x where qui = 'grosse'),
  '1 Gabès, 1 Sfax, 2 Dépôt', 'la fiche dit où prendre chaque pièce, le lieu de la commande d''abord');
select is(public.gestion_commande(tests.id('A'), numero) #>> '{lieu,nom}', 'Gabès', 'et d''où elle part') from n where qui = 'grosse';
select is(public.gestion_commande(tests.id('A'), numero) #> '{lieux,2,complets}', '0', 'le dépôt n''a pas de quoi la servir en entier') from n where qui = 'grosse';
select is((public.gestion_liste_commandes(tests.id('A'), 'a_confirmer', null, 50, 0, false, tests.lieu('Gabès')) ->> 'total')::int, 2, 'la liste se filtre par lieu');
select is((public.gestion_liste_commandes(tests.id('A'), 'a_confirmer', null, 50, 0, false, tests.lieu('Gabès')) #>> '{compteurs,a_confirmer}')::int, 2, 'ses compteurs aussi');
select is((select string_agg((l ->> 'nom') || ' ' || (l ->> 'nombre'), ', ') from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A')) -> 'lieux') l),
  'Sfax 4, Gabès 2, Dépôt 0', 'et dit combien chacun en a');

-- ---------------------------------------------------------------------
-- Changer de lieu : les pièces suivent
-- ---------------------------------------------------------------------
reset role;
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = stock + 5 where id = tests.id('rouge');
select set_config('skanecom.ecriture_stock', '', true);
select set_config('skanecom.lieu', tests.lieu('Dépôt')::text, true);
insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif) values (tests.id('A'), tests.id('rouge'), 5, 6, 'reception');
select set_config('skanecom.lieu', '', true);
-- (rouge : 0 à Sfax, 0 à Gabès, 6 au dépôt)
select tests.connecte('lecture_a');
select throws_ok(format($$ select public.gestion_changer_lieu_commande(%L, %L, %L) $$, tests.id('A'), numero, tests.lieu('Dépôt')), '42501', null, 'la lecture seule ne change pas le lieu') from n where qui = 'gabes';
select tests.connecte('prepa_a');
create temp table change on commit drop as select public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Dépôt'), 'recue') as r from n where qui = 'gabes';
select is(r ->> 'pieces' || ' ' || (r ->> 'ailleurs'), '3 0', 'ses trois pièces passent au dépôt') from change;
select is(tests.dans('Gabès') || ' ' || tests.dans('Dépôt'), '3 3', 'Gabès retrouve les siennes, le dépôt en donne trois');
select ok(tests.somme(), 'le stock à vendre ne bouge pas');
select is(tests.stock(tests.id('rouge')), 6, 'six à vendre, comme avant le changement');
select is(public.gestion_commande(tests.id('A'), numero) #>> '{lieu,nom}', 'Dépôt', 'la commande part du dépôt') from n where qui = 'gabes';
select is((select string_agg(x ->> 'lieu', ' / ' order by x ->> 'lieu') from jsonb_array_elements(public.gestion_journal_stock(tests.id('A'), 'transfert', 30, (select numero from n where qui = 'gabes')) -> 'lignes') x),
  'Dépôt / Gabès', 'le journal du stock garde les deux lignes, au numéro de la commande');
select matches((select h ->> 'commentaire' from n, jsonb_array_elements(public.gestion_commande(tests.id('A'), numero) -> 'historique') h where qui = 'gabes' and h ->> 'commentaire' like 'Lieu%'),
  'Lieu changé : Gabès → Dépôt', 'et l''historique de la commande le dit');
select is(public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Dépôt')) ->> 'inchange', 'true', 'le même lieu deux fois : rien à refaire') from n where qui = 'gabes';
select is(public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Sfax')) ->> 'ailleurs', '3', 'Sfax n''en a aucune : la commande part de Sfax, ses pièces se prennent toujours au dépôt') from n where qui = 'gabes';
select throws_ok(format($$ select public.gestion_changer_lieu_commande(%L, %L, %L, 'confirmee') $$, tests.id('A'), numero, tests.lieu('Gabès')), '23514', null, 'l''écran était en retard : refusé') from n where qui = 'gabes';
-- La marchandise arrive à Sfax : les trois pièces s'y prennent, sans passer par un autre lieu (alpha, Mourad N064).
select is((public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Sfax')) - 'lieu')::text, '{"pieces": 0, "ailleurs": 3, "inchange": true}', 'Sfax n''a toujours rien : rien ne change') from n where qui = 'gabes';
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), 'reception', 3);
create temp table ici on commit drop as select public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Sfax'), 'recue') as r from n where qui = 'gabes';
select is((r - 'lieu')::text, '{"pieces": 3, "ailleurs": 0, "pris_ici": true}', 'le même lieu, qui a maintenant tout : les trois pièces s''y prennent') from ici;
select is(tests.dans('Sfax') || ' ' || tests.dans('Dépôt'), '0 6', 'le dépôt retrouve les siennes');
select is((select h ->> 'commentaire' from n, jsonb_array_elements(public.gestion_commande(tests.id('A'), numero) -> 'historique') h where qui = 'gabes' and h ->> 'commentaire' like 'Prise à%'),
  'Prise à Sfax : 3 pièces qui devaient venir d''ailleurs', 'l''historique le dit');
-- (retour à la situation d'avant : les pièces au dépôt, rien à Sfax)
select public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Dépôt')) from n where qui = 'gabes';
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), 'casse', 3);
reset role;
select is((select sum(reserve)::int from private.stock_reserve_lieux(tests.id('A')) where variante_id = tests.id('rouge') and lieu_id = tests.lieu('Gabès')), 1, 'l''inventaire de Gabès n''attend plus que la pièce qu''il a promise');

-- Annulée : chaque pièce revient là où elle a été prise en dernier.
select tests.connecte('proprio_a');
select public.gestion_annuler(tests.id('A'), numero, 'recue', 'Doublon') from n where qui = 'gabes';
select is(tests.dans('Gabès') || ' ' || tests.dans('Dépôt'), '3 6', 'annulée après un changement : les pièces reviennent au dépôt, pas à Gabès');
select ok(tests.somme(), 'et la somme tient');

-- Une adresse corrigée : le lieu suit, sauf un lieu choisi par l'équipe.
select is(public.gestion_modifier_livraison(tests.id('A'), numero, '{"ligne1": "5 avenue de la mer", "ville": "Gabès", "gouvernorat": "gabes"}', false, 306000) ->> 'enregistree', 'true', 'la commande de Tunis va finalement à Gabès') from n where qui = 'tunis';
reset role;
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'tunis'), tests.lieu('Gabès'), 'elle partira de Gabès');
select is(tests.dans('Gabès') || ' ' || tests.dans('Sfax'), '1 2', 'ses pièces aussi');
select tests.connecte('proprio_a');
select public.gestion_changer_lieu_commande(tests.id('A'), numero, tests.lieu('Dépôt')) from n where qui = 'tunis';
select public.gestion_modifier_livraison(tests.id('A'), numero, '{"ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', false, 306000) from n where qui = 'tunis';
reset role;
select is((select c.lieu_id from n, tests.commande_de(numero) c where qui = 'tunis'), tests.lieu('Dépôt'), 'le lieu choisi par l''équipe, lui, reste');

-- Les bordereaux, le comptoir, le départ.
select tests.connecte('proprio_a');
select public.gestion_appel(tests.id('A'), numero, 'appel', 'confirmee') from n where qui in ('tunis', 'grosse');
select is(jsonb_array_length(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer', tests.lieu('Gabès')) -> 'commandes'), 1, 'les bordereaux d''un seul lieu');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer', tests.lieu('Gabès')) #>> '{commandes,0,lignes,0,prises,0,lieu}', 'Gabès', 'avec où prendre chaque pièce');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer', tests.lieu('Gabès')) #>> '{commandes,0,lieu,nom}', 'Gabès', 'et le lieu d''où part le colis');
create temp table comptoir on commit drop as select public.gestion_saisir_commande(tests.id('A'), 'cle-265-comptoir-001', 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Gabès')), '{}', true, null, 150000) ->> 'numero' as numero;
select is(public.gestion_commande(tests.id('A'), numero) #>> '{lignes,0,prises,0,lieu}', 'Gabès', 'vendue au comptoir de Gabès : la pièce sort de Gabès') from comptoir;
select throws_ok(format($$ select public.gestion_changer_lieu_commande(%L, %L, %L) $$, tests.id('A'), numero, tests.lieu('Sfax')), '23514', null, 'partie, elle ne change plus de lieu') from comptoir;
select is(public.gestion_commande(tests.id('A'), numero) -> 'lieux', 'null'::jsonb, 'et la fiche ne le propose plus') from comptoir;
select is(public.gestion_chiffrer_saisie(tests.id('A'), '20999888', jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 3)), '{"mode": "comptoir"}') #>> '{lieux,1,manquent}',
  '1', 'la saisie prévient : il n''en reste que deux à Gabès');

-- Une précommande servie à la réception : trois reçues au dépôt, deux déjà à Sfax, cinq promises.
reset role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('verte'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERTE', '{"couleur": "Verte"}', 150000, 0);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes, precommande)
values (tests.id('A'), tests.id('commande_a'), tests.id('verte'), 'Valise cabine', 150000, 5, 750000, true);
select tests.connecte('prepa_a');
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('verte'), tests.lieu('Sfax'), 'reception', 2);
select lives_ok(format($$ select public.gestion_mouvement_stock_lieu(%L, %L, %L, 'reception', 3) $$, tests.id('A'), tests.id('verte'), tests.lieu('Dépôt')), 'la réception au dépôt sert la précommande avec les pièces des deux lieux');
select is(tests.stock(tests.id('verte')), 0, 'les cinq pièces sont promises');
reset role;
select ok(tests.somme(), 'à la fin, la somme des lieux est toujours le stock à vendre');

select * from finish();
rollback;
