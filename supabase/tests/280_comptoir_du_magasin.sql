-- =====================================================================
-- 280 · Le comptoir ne vend que ce que le magasin a (…_comptoir_du_magasin) :
--       la pièce sort de ce magasin et y revient ; le client de passage
-- =====================================================================
begin;
\ir outils.psql

select plan(48);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
-- « Sfax 12, Gabès 8 » : ce que chaque lieu a d'un article, et le stock à vendre en ligne.
create function tests.etat(p_article text) returns text language sql volatile security definer set search_path = '' as $$
  select string_agg(x.nom || ' ' || coalesce(s.quantite, 0), ', ' order by x.position, x.created_at) || ' ; en ligne ' || (select v.stock from public.variantes v where v.id = tests.id(p_article))
    from public.lieux_stock x left join public.stock_lieux s on s.lieu_id = x.id and s.variante_id = tests.id(p_article) where x.boutique_id = tests.id('A') $$;
create function tests.somme() returns boolean language sql volatile security definer set search_path = '' as $$
  select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.boutique_id = tests.id('A') $$;
create function tests.fiches() returns integer language sql volatile security definer set search_path = '' as $$
  select count(*)::integer from public.clients where boutique_id = tests.id('A') $$;
create function tests.commande_de(p_numero text) returns public.commandes language sql volatile security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.panier(p_article text, p_q integer) returns jsonb language sql stable as $$ select jsonb_build_object('variante_id', tests.id(p_article), 'quantite', p_q) $$;
-- Une vente au comptoir : la même clé, la même vente.
create function tests.vend(p_cle text, p_lieu text, p_lignes jsonb, p_total bigint, p_client jsonb default '{"nom": "Hichem", "telephone": "20999888"}', p_mode text default 'comptoir') returns jsonb language sql volatile as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-280-' || p_cle, 'magasin', p_client, p_lignes,
    jsonb_build_object('mode', p_mode) || case when p_lieu is null then '{}'::jsonb else jsonb_build_object('lieu', tests.lieu(p_lieu), 'magasin', tests.lieu(p_lieu)) end, '{}', true, null, p_total) $$;
select tests.cree_utilisateur('tarek');
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 20),
  (tests.nouvel_id('verte'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERTE', '{"couleur": "Verte"}', 100000, 20);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Un seul stock : la vente ne change pas ; le client de passage
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_saisie(tests.id('A')) -> 'tous_les_lieux', 'null'::jsonb, 'un seul stock : la saisie ne parle d''aucun lieu');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where v ? 'par_lieu'), 'ni aucune version');
create temp table avant on commit drop as select tests.fiches() as fiches;
insert into n select 'passage', tests.vend('passage-0001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000, '{}') ->> 'numero';
select is((select c.contact_nom || '|' || c.contact_telephone || '|' || coalesce(c.client_id::text, 'sans fiche') || '|' || c.statut || '|' || c.statut_paiement from tests.commande_de(tests.n('passage')) c),
  'Client comptoir||sans fiche|livree|paye', 'ni nom ni numéro : la vente est faite, au « Client comptoir », sans fiche');
select is(tests.fiches(), (select fiches from avant), 'le fichier clients n''a pas bougé');
insert into n select 'nomme', tests.vend('nomme-000001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000, '{"nom": "Sami, le maçon", "telephone": " "}') ->> 'numero';
select is((select c.contact_nom || '|' || coalesce(c.client_id::text, 'sans fiche') from tests.commande_de(tests.n('nomme')) c), 'Sami, le maçon|sans fiche', 'un nom sans numéro : il se lit sur la vente, sans fiche');
select is(jsonb_array_length(public.gestion_commande(tests.id('A'), tests.n('nomme')) -> 'autres'), 0, 'deux clients de passage ne sont pas la même personne');
select is(public.gestion_commande(tests.id('A'), tests.n('nomme')) -> 'client', 'null'::jsonb, 'et la vente n''a pas de client à montrer');
select is((public.gestion_liste_commandes(tests.id('A'), 'toutes', 'comptoir') ->> 'total')::int, 1, 'on la retrouve dans les commandes par « comptoir »');
insert into n select 'laisse', tests.vend('laisse-00001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000) ->> 'numero';
select is(tests.fiches(), (select fiches + 1 from avant), 'celui qui laisse son numéro a sa fiche, comme avant');
select throws_ok($$ select tests.vend('illisible-01', null, jsonb_build_array(tests.panier('rouge', 1)), 150000, '{"nom": "Sami", "telephone": "123"}') $$, '23514', null, 'un numéro illisible se dit toujours');
select throws_ok($$ select tests.vend('sansnom-0001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000, '{"telephone": "20555444"}') $$, '23514', null, 'un numéro sans nom aussi : sa fiche serait sans nom');
select throws_ok($$ select tests.vend('retrait-0001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000, '{}', 'retrait') $$, '23514', null, 'hors du comptoir, le numéro reste demandé');
select is(tests.stock(tests.id('rouge')), 17, 'trois ventes : trois pièces en moins, pas une de plus');

-- ---------------------------------------------------------------------
-- Deux magasins : rouge aux deux, verte à Sfax seulement
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
insert into n select 'unlieu', tests.vend('unlieu-00001', null, jsonb_build_array(tests.panier('rouge', 1)), 150000) ->> 'numero';
select is((select c.lieu_id from tests.commande_de(tests.n('unlieu')) c), tests.lieu('Sfax'), 'un seul lieu nommé : la vente se fait sans rien demander');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 6);
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur', tests.lieu('Gabès')::text);
select is(tests.etat('rouge') || ' / ' || tests.etat('verte'), 'Sfax 10, Gabès 6 ; en ligne 16 / Sfax 20, Gabès 0 ; en ligne 20', 'au départ');

select tests.connecte('tarek');
select is((select string_agg(l ->> 'nom', ', ') from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'lieux') l), 'Gabès', 'Tarek vend à Gabès');
select is((select string_agg(l ->> 'nom', ', ') from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'tous_les_lieux') l), 'Sfax, Gabès', 'mais lit le stock des deux');
select is((select v -> 'par_lieu' from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where v ->> 'sku' = 'VAL-55-VERTE'), '[20, 0]', 'la verte : vingt à Sfax, aucune à Gabès');
select is(public.gestion_chiffrer_saisie(tests.id('A'), '', jsonb_build_array(tests.panier('verte', 2), tests.panier('rouge', 1)), '{"mode": "comptoir"}') -> 'par_lieu',
  jsonb_build_object(tests.id('verte'), '[20, 0]'::jsonb, tests.id('rouge'), '[10, 6]'::jsonb), 'le total en direct relit le stock de chaque lieu');

-- Ce que Mourad a vécu : la verte n'est qu'à Sfax.
select throws_ok($$ select tests.vend('verte-000001', 'Gabès', jsonb_build_array(tests.panier('verte', 1)), 100000) $$, '23514',
  '« Valise cabine · Verte » : 1 demandée. En stock : 0 à « Gabès », 20 à « Sfax ». Au comptoir, on ne vend que ce qui est sur place : enregistrez un retrait ou une livraison, ou transférez les pièces d''abord.',
  'une pièce qui n''est qu''à Sfax ne se vend pas au comptoir de Gabès, et le refus dit où elle est');
select throws_like($$ select tests.vend('melange-0001', 'Gabès', jsonb_build_array(tests.panier('rouge', 1), tests.panier('verte', 1)), 250000) $$, '%Verte%', 'même au milieu d''une vente');
select throws_like($$ select tests.vend('sept-0000001', 'Gabès', jsonb_build_array(tests.panier('rouge', 7)), 1050000) $$, '%7 demandées. En stock : 6 à « Gabès », 10 à « Sfax »%', 'ni sept quand Gabès n''en a que six');
select throws_like($$ select tests.vend('deuxfois-001', 'Gabès', jsonb_build_array(tests.panier('rouge', 4), tests.panier('rouge', 3)), 1050000) $$, '%7 demandées%', 'ni quatre et trois, sur deux lignes');
reset role;
select is(tests.etat('rouge') || ' / ' || tests.etat('verte'), 'Sfax 10, Gabès 6 ; en ligne 16 / Sfax 20, Gabès 0 ; en ligne 20', 'les ventes refusées n''ont rien bougé, nulle part');

-- Ce que Gabès a, Gabès le vend : tout, et rien d'autre ne bouge.
select tests.connecte('tarek');
insert into n select 'gabes', tests.vend('gabes-000001', 'Gabès', jsonb_build_array(tests.panier('rouge', 4)), 600000, '{}') ->> 'numero';
select is((tests.vend('gabes-000001', 'Gabès', jsonb_build_array(tests.panier('rouge', 4)), 600000, '{}') ->> 'rejouee')::boolean, true, 'deux clics : la même vente');
reset role;
select is(tests.etat('rouge'), 'Sfax 10, Gabès 2 ; en ligne 12', 'quatre pièces sorties de Gabès, une seule fois ; Sfax n''a pas bougé');
select is((select string_agg(x ->> 'lieu' || ' ' || (x ->> 'quantite'), ', ') from tests.commande_de(tests.n('gabes')) c, jsonb_array_elements(private.ou_prendre(c.boutique_id, c.id, c.lieu_id)) x), 'Gabès 4', 'toutes prises à Gabès');

-- Le retour : la pièce est sur le comptoir de Gabès, elle y rentre.
select tests.connecte('tarek');
select public.gestion_retour_client(tests.id('A'), tests.n('gabes'),
  jsonb_build_array(jsonb_build_object('ligne_id', (select l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id where c.numero = tests.n('gabes') and c.boutique_id = tests.id('A')), 'quantite', 1, 'remettre', true)),
  'erreur', null, 150000, 'especes');
reset role;
select is(tests.etat('rouge'), 'Sfax 10, Gabès 3 ; en ligne 13', 'une pièce rapportée : elle rentre à Gabès, pas à Sfax');
select tests.connecte('tarek');
select public.gestion_annuler_retour(tests.id('A'), tests.n('gabes'));
reset role;
select is(tests.etat('rouge'), 'Sfax 10, Gabès 2 ; en ligne 12', 'retour annulé : elle ressort de Gabès');

-- La vente enregistrée par erreur : défaite, puis « non remise ».
select tests.connecte('tarek');
select public.gestion_defaire_geste(tests.id('A'), tests.n('gabes'), 'livree');
select public.gestion_refuser(tests.id('A'), tests.n('gabes'), 'expediee', 'autre');
reset role;
select is(tests.etat('rouge'), 'Sfax 10, Gabès 6 ; en ligne 16', 'tout revient à Gabès');
select tests.connecte('tarek');
select throws_ok($$ select public.gestion_refuser(tests.id('A'), tests.n('gabes'), null, 'autre') $$, '23514', null, 'deux clics : le second est refusé');
reset role;
select is(tests.etat('rouge'), 'Sfax 10, Gabès 6 ; en ligne 16', 'et ne rend rien de plus');

-- Une pièce promise à une commande ne se vend pas au comptoir : elle n'est plus à vendre.
select tests.connecte('tarek');
insert into n select 'promise', tests.vend('promise-0001', 'Gabès', jsonb_build_array(tests.panier('rouge', 5)), 750000, '{"nom": "Karim", "telephone": "20777666"}', 'retrait') ->> 'numero';
select throws_like($$ select tests.vend('reste-000001', 'Gabès', jsonb_build_array(tests.panier('rouge', 2)), 300000) $$, '%2 demandées. En stock : 1 à « Gabès »%', 'cinq sont promises à un retrait : il en reste une au comptoir');
select lives_ok($$ select tests.vend('reste-000002', 'Gabès', jsonb_build_array(tests.panier('rouge', 1)), 150000) $$, 'la dernière se vend');

-- La même pièce, à retirer plus tard ou à livrer : elle peut venir de Sfax.
insert into n select 'venir', tests.vend('venir-000001', 'Gabès', jsonb_build_array(tests.panier('verte', 2)), 200000, '{"nom": "Karim", "telephone": "20777666"}', 'retrait') ->> 'numero';
reset role;
select is(tests.etat('verte'), 'Sfax 18, Gabès 0 ; en ligne 18', 'à retirer à Gabès, ses deux pièces sont prises à Sfax');

-- La direction, au comptoir de Sfax, sans dire le lieu : celui qui sert les commandes.
select tests.connecte('proprio_a');
insert into n select 'sfax', tests.vend('sfax-0000001', null, jsonb_build_array(tests.panier('verte', 18)), 1800000) ->> 'numero';
reset role;
select is((select x.nom from tests.commande_de(tests.n('sfax')) c join public.lieux_stock x on x.id = c.lieu_id), 'Sfax', 'sans lieu dit : le magasin qui sert les commandes');
select is(tests.etat('verte'), 'Sfax 0, Gabès 0 ; en ligne 0', 'ses dix-huit dernières pièces');
select ok(tests.somme(), 'la somme des lieux est le stock en ligne, jusqu''au bout');

-- Le réglage coupé : la boutique revient à un seul stock.
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'stock.lieux';
select tests.connecte('proprio_a');
select lives_ok($$ select tests.vend('coupe-000001', null, jsonb_build_array(tests.panier('rouge', 8)), 1200000) $$, 'plusieurs lieux coupés : on vend le stock de la boutique');
reset role;
select ok(tests.somme(), 'et la répartition suit');

-- ---------------------------------------------------------------------
-- Le client de passage, ailleurs
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is((select count(*)::int from jsonb_array_elements(public.gestion_export(tests.id('A'), 'clients')) x where x ->> 'nom' = 'Client comptoir'), 0, 'il n''est pas dans l''export des clients');
select is((select x ->> 'telephone' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = tests.n('passage')), '', 'l''export des commandes le note sans numéro');
select lives_ok($$ select public.gestion_tableau_de_bord(tests.id('A'), 30) $$, 'le tableau de bord se lit');
select lives_ok($$ select public.gestion_messages_commande(tests.id('A'), tests.n('passage')) $$, 'aucun message ne l''attend');
select lives_ok($$ select public.gestion_facturation(tests.id('A'), tests.n('passage')) $$, 'sa facture se lit');
select tests.anonyme();
select throws_ok($$ select public.suivre_commande(tests.id('A'), (select numero from n where qui = 'passage'), '') $$, '23514', null, 'un numéro vide ne suit aucune commande');
reset role;
select is((select count(*)::int from public.messages_commandes m join public.commandes c on c.id = m.commande_id where c.numero = tests.n('passage') and c.boutique_id = tests.id('A')), 0, 'aucun SMS en file');
select is((select count(*)::int from public.courriels_commandes m join public.commandes c on c.id = m.commande_id where c.numero = tests.n('passage') and c.boutique_id = tests.id('A')), 0, 'aucun e-mail non plus');

select * from finish();
rollback;
