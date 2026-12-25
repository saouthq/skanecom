-- =====================================================================
-- 368 · L'alerte de stock mène au stock du bon magasin (alpha, Mourad N083 ;
--       …_stock_bas_au_bon_magasin) : le nombre du lien est celui de la liste
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

do $$ begin perform tests.cree_utilisateur('tarek'); end $$;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
-- Un article en deux tailles, un article seul, un brouillon ; le seuil d'alerte est à 5.
update public.variantes set actif = false where boutique_id = tests.id('A');
insert into public.produits (id, boutique_id, nom_fr, slug, publie) values
  (tests.nouvel_id('coude'), tests.id('A'), 'Coude laiton', 'coude-368', true), (tests.nouvel_id('vanne'), tests.id('A'), 'Vanne', 'vanne-368', true), (tests.nouvel_id('cache'), tests.id('A'), 'Pas encore en vitrine', 'cache-368', false);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock, actif) values
  (tests.nouvel_id('c20'), tests.id('A'), tests.id('coude'), 'C-20', '{"diametre": "20"}', 1000, 40, 5, true),
  (tests.nouvel_id('c25'), tests.id('A'), tests.id('coude'), 'C-25', '{"diametre": "25"}', 1000, 40, 5, true),
  (tests.nouvel_id('v1'), tests.id('A'), tests.id('vanne'), 'V-1', '{}', 9000, 3, 5, true),
  (tests.nouvel_id('h1'), tests.id('A'), tests.id('cache'), 'H-1', '{}', 9000, 20, 5, true);
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
reset role;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.liens() returns text language sql stable as $$ select concat_ws(' ', j ->> 'bas', j ->> 'rupture') from (select public.gestion_aujourdhui(tests.id('A')) #> '{stock,articles}' as j) x $$;
create function tests.listes(p_lieu uuid default null) returns text language sql stable as $$
  select concat_ws(' ', public.gestion_etat_stock(tests.id('A'), null, null, 'bas', 40, 0, p_lieu) ->> 'total', public.gestion_etat_stock(tests.id('A'), null, null, 'rupture', 40, 0, p_lieu) ->> 'total') $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Tout est à Sfax ; Gabès reçoit deux coudes de chaque taille, et rien d'autre.
select tests.connecte('proprio_a');
select public.gestion_transferer_stock(tests.id('A'), tests.id('c20'), tests.lieu('Sfax'), tests.lieu('Gabès'), 2);
select public.gestion_transferer_stock(tests.id('A'), tests.id('c25'), tests.lieu('Sfax'), tests.lieu('Gabès'), 2);
select public.gestion_transferer_stock(tests.id('A'), tests.id('h1'), tests.lieu('Sfax'), tests.lieu('Gabès'), 1);
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{stock,bas}', '1', 'la direction : la vanne est sous son seuil');
select is(tests.liens(), '1 0', 'le lien annonce un article');
select is(tests.listes(), '1 0', 'et la liste en montre un');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur', tests.lieu('Gabès')::text);

select tests.connecte('tarek');
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{stock,bas}', '2', 'à Gabès, deux versions du coude sont sous leur seuil');
select is(tests.liens(), '2 0', 'le lien annonce deux articles : le coude, et celui qui n''est pas en vitrine');
select is(tests.listes(), '2 0', 'sa liste montre les mêmes : son magasin, sans rien choisir');
select is(public.gestion_etat_stock(tests.id('A'), null, null, 'bas') #>> '{lieu,nom}', 'Gabès', 'et elle le dit');

-- L'écran Stock dit ceux qu'il ne propose pas : sous leur seuil, sans une vente.
select is(public.gestion_stock_tableau(tests.id('A')) #>> '{chiffres,bas_sans_vente}', '2', 'les deux coudes, sans vente : dits, pas proposés');
select is(public.gestion_stock_tableau(tests.id('A')) #>> '{chiffres,a_commander}', '0', 'rien à réassortir');

-- Plus un coude de 20 à Gabès : une déclinaison épuisée.
reset role;
update public.stock_lieux set quantite = 0 where variante_id = tests.id('c20') and lieu_id = tests.lieu('Gabès');
select tests.connecte('tarek');
select is(tests.liens(), '2 1', 'une taille épuisée : l''article est dans les deux listes');
select is(tests.listes(), '2 1', 'comme sur « Tout le stock »');

select * from finish();
rollback;
