-- =====================================================================
-- 336 · L'échange « Remise sur place » ne donne que ce que le magasin a
--       (alpha, Mourad N079 ; …_echange_du_magasin)
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.etat(p_article text) returns text language sql volatile security definer set search_path = '' as $$
  select string_agg(x.nom || ' ' || coalesce(s.quantite, 0), ', ' order by x.position, x.created_at)
    from public.lieux_stock x left join public.stock_lieux s on s.lieu_id = x.id and s.variante_id = tests.id(p_article) where x.boutique_id = tests.id('A') $$;
create function tests.ligne(p_numero text) returns uuid language sql stable security definer set search_path = '' as $$
  select l.id from public.commande_lignes l join public.commandes c on c.id = l.commande_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.lieu_de(p_numero text) returns text language sql volatile security definer set search_path = '' as $$
  select x.nom from public.commandes c join public.lieux_stock x on x.id = c.lieu_id where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create temp table n (qui text primary key, numero text);
grant all on n to authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
-- Un échange, à la pièce près ; p_encaisser null : chiffré seulement.
create function tests.echange(p_cle text, p_contre text, p_remise jsonb default '{"mode": "place"}', p_encaisser bigint default null, p_q integer default 1) returns jsonb language sql volatile as $$
  select public.gestion_echanger(tests.id('A'), tests.n('achat'), 'cle-336-' || p_cle, jsonb_build_array(jsonb_build_object('ligne_id', tests.ligne(tests.n('achat')), 'quantite', p_q, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', p_q)), 'erreur', null, p_remise, '{}', p_encaisser is null, p_encaisser, 0) $$;
select tests.cree_utilisateur('tarek');

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 100000, 20),
  (tests.nouvel_id('verte'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERTE', '{"couleur": "Verte"}', 100000, 20);
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Rouge aux deux, verte à Sfax seulement.
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 6);
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur', tests.lieu('Gabès')::text);

select tests.connecte('tarek');
insert into n select 'achat', public.gestion_saisir_commande(tests.id('A'), 'cle-336-vente-0001', 'magasin', '{"nom": "Karim", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 2)), '{"mode": "comptoir"}', '{}', true, null, 200000) ->> 'numero';

-- L'écran sait où l'on est, et ce que chaque lieu a.
select is(public.gestion_echange(tests.id('A'), tests.n('achat')) ->> 'ici', tests.lieu('Gabès')::text, 'Tarek échange depuis Gabès');
select is((select string_agg(l ->> 'nom', ', ') from jsonb_array_elements(public.gestion_echange(tests.id('A'), tests.n('achat')) -> 'tous_les_lieux') l), 'Sfax, Gabès', 'et lit le stock des deux');

-- Ce que Mourad a vécu : la verte n'est qu'à Sfax.
select is(tests.echange('x', 'verte') -> 'complet', 'false'::jsonb, 'chiffré : pas possible sur place');
select is(tests.echange('x', 'verte') #>> '{nouvelles,0,ou}', '0 à « Gabès », 20 à « Sfax »', 'et l''on sait où elle est');
select throws_ok($$ select tests.echange('verte-000001', 'verte', p_encaisser => 0) $$, '23514',
  'Pas ici : « Valise cabine · Verte », 0 à « Gabès », 20 à « Sfax ». Choisissez « À retirer au magasin », ou transférez la pièce d''abord', 'enregistrer est refusé, avec quoi faire');
select is(tests.etat('verte') || ' / ' || tests.etat('rouge'), 'Sfax 20, Gabès 0 / Sfax 14, Gabès 4', 'rien n''a bougé, ni la pièce rendue');

-- La même pièce, rendue et redonnée : elle est là.
select is(tests.echange('x', 'rouge') -> 'complet', 'true'::jsonb, 'la rouge est à Gabès : possible');
insert into n select 'rouge', tests.echange('rouge-000001', 'rouge', p_encaisser => 0) ->> 'numero';
select is(tests.etat('rouge') || ' ' || tests.lieu_de(tests.n('rouge')), 'Sfax 14, Gabès 4 Gabès', 'une rendue, une donnée, à Gabès ; Sfax n''a pas bougé');

-- À retirer au magasin : Sfax l'envoie.
select is(tests.echange('x', 'verte', '{"mode": "retrait"}') -> 'complet', 'true'::jsonb, 'à retirer : elle peut venir de Sfax');
select is(tests.echange('x', 'verte', '{"mode": "retrait"}') #> '{nouvelles,0,ou}', null, 'et rien ne dit « pas ici »');

-- La direction dit où elle est.
select tests.connecte('proprio_a');
select is(tests.echange('x', 'verte', jsonb_build_object('mode', 'place', 'lieu', tests.lieu('Sfax'))) -> 'complet', 'true'::jsonb, 'la direction, à Sfax : la verte y est');
select is(tests.echange('x', 'verte') -> 'complet', 'false'::jsonb, 'sans rien dire : le magasin de la vente, Gabès');
insert into n select 'verte', tests.echange('verte-000002', 'verte', jsonb_build_object('mode', 'place', 'lieu', tests.lieu('Sfax')), 0) ->> 'numero';
select is(tests.etat('verte') || ' ' || tests.lieu_de(tests.n('verte')), 'Sfax 19, Gabès 0 Sfax', 'donnée à Sfax, sortie de Sfax');
select is(tests.etat('rouge'), 'Sfax 15, Gabès 4', 'et la rouge rendue est à Sfax, où on l''a reprise');

-- Un seul stock : rien ne change.
reset role;
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'stock.lieux';
select tests.connecte('proprio_a');
insert into n select 'x', tests.n('achat');
delete from n where qui = 'achat';
insert into n select 'achat', public.gestion_saisir_commande(tests.id('A'), 'cle-336-vente-0002', 'magasin', '{"nom": "Karim", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), '{"mode": "comptoir"}', '{}', true, null, 100000) ->> 'numero';
select is(tests.echange('x', 'verte') #>> '{nouvelles,0,stock}' || ' ' || (tests.echange('x', 'verte') ->> 'complet'), '19 true', 'un seul stock : le total compte, comme avant');
select is(tests.echange('x', 'verte') #> '{nouvelles,0,ici}', null, 'et personne ne parle de lieu');
select is(public.gestion_echange(tests.id('A'), tests.n('achat')) -> 'tous_les_lieux', 'null'::jsonb, 'ni l''écran');

select * from finish();
rollback;
