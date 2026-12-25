-- =====================================================================
-- 363 · Le tiroir du magasin : le jour où l'argent en sort, et « Votre caisse
--       ce soir » pour celui qui le tient (alpha, Mourad N071 et N082 ;
--       …_tiroir_du_magasin)
-- =====================================================================
begin;
\ir outils.psql

select plan(29);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.jour(p integer default 0) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date + p $$;
do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'tarek', 'olfa', 'bilel', 'depot']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);
create temp table n (qui text primary key, numero text); grant all on n to authenticated;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.vend(p_qui text, p_par text default null, p_lieu text default null) returns text language sql volatile as $$
  insert into n select p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-363-' || p_qui || '-0000001', 'magasin', '{"nom": "Karim", "telephone": "20999888"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)), jsonb_strip_nulls(jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu(p_lieu))),
    jsonb_strip_nulls(jsonb_build_object('paye_par', p_par)), true, null, 100000) ->> 'numero' returning numero $$;
create function tests.rend(p_qui text, p_montant bigint) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), jsonb_build_array(jsonb_build_object('ligne_id', (public.gestion_retours_commande(tests.id('A'), tests.n(p_qui)) #>> '{lignes,0,ligne_id}'), 'quantite', 1, 'remettre', true)),
    'taille', null, p_montant, 'especes') $$;
create function tests.caisse(p_nom text, p_jour text default 'caisse') returns text language sql stable as $$
  select x -> p_jour ->> 'dans_la_caisse' from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'au_magasin') x where x ->> 'nom' is not distinct from p_nom $$;
-- « nom : espèces / carte / rendu = tiroir (d'autres ?) magasin »
create function tests.mienne() returns text language sql stable as $$
  select concat_ws(' ', coalesce(m ->> 'nom', '-'), m #>> '{caisse,especes}', m #>> '{caisse,carte}', m #>> '{caisse,rendu}', '=', m #>> '{caisse,dans_la_caisse}', case when (m ->> 'd_autres')::boolean then 'd''autres' end, m #>> '{magasin,dans_la_caisse}')
    from public.gestion_ma_caisse(tests.id('A')) m $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Le jour où l'argent sort (N071)
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select tests.vend('walid');
select tests.rend('walid', 15000);
reset role;
-- Noté il y a deux semaines, donné aujourd'hui.
update public.commande_remboursements set created_at = now() - interval '14 days' where commande_id = (select id from public.commandes where numero = tests.n('walid') and boutique_id = tests.id('A'));
select tests.connecte('proprio_a');
select is(tests.caisse(null), '100000', 'le soir où il les donne : la caisse ne les compte pas');
select is(public.gestion_retours_commande(tests.id('A'), tests.n('walid')) #> '{remboursements,0,sortie_le}', 'null'::jsonb, 'sortis le jour du remboursement, tant qu''on ne dit rien');
select is(tests.indice(format($$ select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), true, null, %L) $$, tests.jour(-15))), 'date', 'pas avant le remboursement');
select is(tests.indice(format($$ select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), true, null, %L) $$, tests.jour(1))), 'date', 'ni demain');
select lives_ok(format($$ select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), true, null, %L) $$, tests.jour()), 'donnés aujourd''hui');
select is(tests.caisse(null), '85000', 'ce soir, il en manque 15 : la caisse le sait');
select is(public.gestion_retours_commande(tests.id('A'), tests.n('walid')) #>> '{remboursements,0,sortie_le}', tests.jour()::text, 'la fiche dit le jour');
select is((public.gestion_tva_periode(tests.id('A'), tests.jour(-14), tests.jour(-14)) ->> 'retours')::integer, 1, 'la TVA, elle, reste au jour du remboursement');
select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), true, null, tests.jour(-1));
select is(tests.caisse(null) || ' ' || tests.caisse(null, 'hier'), '100000 -15000', 'non, hier : il descend de la caisse d''hier');
select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), true);
select is(tests.caisse(null, 'hier'), '-15000', 'changer la caisse sans dire de jour n''y touche pas');
select public.gestion_sortie_caisse(tests.id('A'), tests.n('walid'), false, null, tests.jour());
select is(public.gestion_retours_commande(tests.id('A'), tests.n('walid')) #> '{remboursements,0,sortie_le}', 'null'::jsonb, 'pas sortis d''une caisse : plus de jour');
reset role;
select is((select j.apres ->> 'le' from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'commande.sortie_caisse' order by j.id limit 1), tests.jour()::text, 'le journal le garde');

-- ---------------------------------------------------------------------
-- 2. « Votre caisse ce soir » (N082) : une seule caisse
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('bilel'), 'preparateur');
select is(tests.indice($$ select public.gestion_ma_caisse(tests.id('A')) $$), 'role', 'la direction a Encaissements : la carte n''est pas pour elle');
select tests.connecte('compta_a');
select is(tests.indice($$ select public.gestion_ma_caisse(tests.id('A')) $$), 'role', 'la comptabilité non plus');
select tests.connecte('tarek');
select is(tests.mienne(), '- 0 0 0 = 0 d''autres', 'Tarek n''a rien encaissé ; quelqu''un d''autre, oui, sans dire combien');
select is(public.gestion_ma_caisse(tests.id('A')) -> 'magasin', 'null'::jsonb, 'la caisse entière ne sort pas');
select tests.vend('t1'), tests.vend('t2', 'carte');
select tests.rend('t1', 20000);
select is(tests.mienne(), '- 100000 100000 20000 = 80000 d''autres', '100 en espèces, 100 par carte, 20 rendus : 80 dans le tiroir');
select is(tests.indice($$ select public.gestion_encaissements(tests.id('A')) $$), 'role', 'Encaissements lui reste fermé');
select tests.connecte('bilel');
select is(public.gestion_ma_caisse(tests.id('A')), null, 'Bilel prépare et n''encaisse pas : pas de carte vide');

-- Réglé ainsi, il lit tout le tiroir.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.caisse_du_magasin', 'true');
select tests.connecte('tarek');
select is(tests.mienne(), '- 100000 100000 20000 = 80000 d''autres 180000', 'réglage allumé : 80 de lui, 180 dans le tiroir');
select tests.connecte('bilel');
select is(tests.mienne(), '- 0 0 0 = 0 d''autres 180000', 'et le préparateur aussi, dès qu''il y a quelque chose');

-- ---------------------------------------------------------------------
-- 3. Deux magasins : le sien, et lui seul
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('gaine'), tests.lieu('Sfax'), tests.lieu('Gabès'), 50);
select public.gestion_ajouter_membre(tests.id('A'), tests.id('olfa'), 'vendeur', tests.lieu('Gabès')::text);
select tests.vend('sfax', null, 'Sfax');
select tests.connecte('olfa');
select tests.vend('o1');
select is(tests.mienne(), 'Gabès 100000 0 0 = 100000 100000', 'Olfa, à Gabès : la sienne est tout Gabès, rien de Sfax');
select tests.connecte('tarek');
select is(split_part(tests.mienne(), ' ', 1) || ' ' || coalesce(public.gestion_ma_caisse(tests.id('A')) ->> 'magasin', 'non'), '- non', 'Tarek n''est d''aucun magasin : ce qu''il a encaissé, jamais la caisse des autres');
select tests.connecte('proprio_a');
select tests.vend('gabes2', null, 'Gabès');
select tests.connecte('olfa');
select is(tests.mienne(), 'Gabès 100000 0 0 = 100000 d''autres 200000', 'le patron y vend aussi : la sienne ne bouge pas, celle du magasin oui');
reset role;
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'equipe.caisse_du_magasin';
select tests.connecte('olfa');
select is(tests.mienne(), 'Gabès 100000 0 0 = 100000 d''autres', 'réglage éteint : la sienne seulement');
select tests.connecte('proprio_a');
select is(tests.caisse('Gabès'), '200000', 'la direction, elle, lit toute la caisse de Gabès');

-- Ce qui n'est à personne d'autre.
reset role;
select ok(not has_function_privilege('authenticated', 'private.caisse_tenue_par(uuid, uuid, date, uuid)', 'execute') and not has_function_privilege('service_role', 'private.encaissee_par(uuid, uuid)', 'execute'), 'le calcul n''est ouvert à personne');
select tests.connecte('proprio_b');
select is(tests.indice($$ select public.gestion_ma_caisse(tests.id('A')) $$), 'role', 'une autre boutique : non');

-- Une boutique qui n'a jamais rien remis sur place.
reset role;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('B'), tests.id('olfa'), 'vendeur');
select tests.connecte('olfa');
select is(public.gestion_ma_caisse(tests.id('B')), null, 'aucune vente au magasin, aucune caisse');

select * from finish();
rollback;
