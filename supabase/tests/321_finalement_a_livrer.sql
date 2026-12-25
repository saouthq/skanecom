-- =====================================================================
-- 321 · Prise au magasin par erreur, finalement livrée
--       (…_finalement_a_livrer ; bêta, Slim S033, Hajer H036)
-- =====================================================================
begin;
\ir outils.psql

select plan(45);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.commande_de(p_numero text) returns public.commandes language sql stable security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create function tests.dernier(p_numero text, p_debut text) returns public.commande_evenements language sql stable security definer set search_path = '' as $$
  select e from public.commande_evenements e where e.commande_id = (tests.commande_de(p_numero)).id and e.commentaire like p_debut || '%' order by e.created_at desc, e.id desc limit 1 $$;
create function tests.retiree(p_cle text, p_tel text, p_lieu uuid default null) returns text language sql security definer set search_path = '' as $$
  select public.passer_commande(tests.id('A'), p_cle, jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
    jsonb_build_object('nom', 'Zohra Mbarek', 'telephone', p_tel, 'accepte_conditions', true),
    jsonb_strip_nulls(jsonb_build_object('mode', 'retrait', 'magasin', p_lieu)), 189000) ->> 'numero' $$;
create function tests.chez_elle() returns jsonb language sql as $$ select '{"mode": "domicile", "ligne1": "8 rue Ibn Khaldoun", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb $$;

select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 10, 'reception', 'Pour le jeu d''essai');
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '8000'),
  (tests.id('A'), 'retrait.adresse', '"14, avenue Habib-Thameur"'), (tests.id('A'), 'retrait.ville', '"Nabeul"'), (tests.id('A'), 'retrait.delai_heures', '4'),
  (tests.id('A'), 'commande.courriel_equipe', 'true');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

create table tests.n as select 'zohra' as qui, tests.retiree('cle-321-retrait-0001', '20111222') as numero
  union all select 'equipe', tests.retiree('cle-321-retrait-0002', '20111223')
  union all select 'offerte', tests.retiree('cle-321-retrait-0003', '20111224');
grant select on tests.n to anon, authenticated, service_role;
create function tests.num(p text) returns text language sql stable as $$ select numero from tests.n where qui = p $$;
grant execute on function tests.num(text) to anon, authenticated, service_role;

select ok(not has_function_privilege('authenticated', 'private.frais_a_domicile(public.commandes, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.lieu_des_livraisons(uuid, uuid)', 'execute'), 'les outils restent à la base');

-- ---------------------------------------------------------------------
-- 1. La cliente, au suivi, sans compte
-- ---------------------------------------------------------------------
select tests.service();
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('zohra'), '20 111 222', '{"ligne1": "8 rue Ibn Khaldoun", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'inchangee',
  'true', 'sans le demander, une adresse ne transforme pas un retrait');
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('zohra'), '20 111 222', '{"mode": "domicile"}', true) ->> 'raison', 'ligne1', 'la faire livrer demande une adresse');
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('zohra'), '20 111 222', '{"mode": "domicile", "ligne1": "8 rue Ibn Khaldoun", "ville": "Tunis"}', true) ->> 'raison', 'gouvernorat', 'et le gouvernorat, qui décide des frais');
create temp table vu on commit drop as select public.corriger_commande_suivie(tests.id('A'), tests.num('zohra'), '20 111 222', tests.chez_elle(), true) as r;
select is(r ->> 'enregistree', 'false', 'elle voit d''abord ce que cela change') from vu;
select is(r ->> 'frais_avant_millimes', '0', 'le retrait était gratuit') from vu;
select is(r ->> 'frais_livraison_millimes', '6000', 'la livraison à Tunis coûte le tarif de sa zone') from vu;
select is(r ->> 'total_millimes', '195000', 'et le total suit') from vu;
reset role;
select is((select c.mode_livraison from tests.commande_de(tests.num('zohra')) c), 'retrait', 'rien n''est écrit');
select tests.service();
-- (Au suivi, ce serait une demande que la boutique applique, N062, test 340 : ici, le navigateur qui vient de commander.)
reset role;
update public.commandes set jeton_suivi_hash = sha256(convert_to(repeat('ef', 32), 'UTF8')) where id = (tests.commande_de(tests.num('zohra'))).id;
select tests.service();
select is(public.corriger_commande_passee(tests.id('A'), tests.num('zohra'), repeat('ef', 32), tests.chez_elle(), false, 195000) ->> 'enregistree', 'true', 'elle accepte : elle sera livrée');
reset role;
select is((select c.mode_livraison || '|' || c.livraison_ville || '|' || c.frais_livraison_millimes || '|' || c.total_millimes || '|' || coalesce(c.livraison_zone_nom, '') from tests.commande_de(tests.num('zohra')) c),
  'domicile|Tunis|6000|195000|' || (select z.nom_fr from public.zones_livraison z where z.id = tests.id('zone_a')), 'l''adresse, la zone, les frais et le total sont sur la commande');
select is((tests.dernier(tests.num('zohra'), 'Corrigée')).commentaire,
  'Corrigée par le client : Zohra Mbarek, Retrait au magasin (Nabeul) → Zohra Mbarek, 8 rue Ibn Khaldoun, Tunis, Tunis (total 189,000 TND → 195,000 TND)', 'l''historique dit d''où elle vient');
select is((tests.dernier(tests.num('zohra'), 'Corrigée')).detail ->> 'quoi', 'livraison', 'c''est un changement de livraison');
select ok(exists (select 1 from public.commande_demandes d, tests.commande_de(tests.num('zohra')) c where d.commande_id = c.id and d.genre = 'correction' and d.traitee_le is null), 'la boutique le voit dans Aujourd''hui');
select ok(exists (select 1 from public.courriels_commandes m, tests.commande_de(tests.num('zohra')) c where m.commande_id = c.id and m.evenement = 'equipe_corrigee'), 'et le reçoit par e-mail');
select is(private.changements_pour_acheteur(tests.commande_de(tests.num('zohra')), false) -> 0 ->> 'avant', 'Retrait au magasin (Nabeul)', 'au suivi : ce qu''elle était');
select is(private.changements_pour_acheteur(tests.commande_de(tests.num('zohra')), false) -> 0 ->> 'apres', 'Tunis', '… et la ville seule, jamais la rue');
select ok(private.changements_pour_acheteur(tests.commande_de(tests.num('zohra')), true) -> 0 ->> 'apres' like '%8 rue Ibn Khaldoun%', 'dans son compte, l''adresse entière');

-- Une fois livrable, c'est une commande comme une autre : un autre gouvernorat change les frais.
select tests.service();
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('zohra'), '20 111 222', '{"mode": "domicile", "ligne1": "4 rue des Pins", "ville": "Sfax", "gouvernorat": "sfax"}', true) ->> 'frais_livraison_millimes', '8000', 'ensuite, l''adresse se corrige comme d''habitude');
reset role;

-- ---------------------------------------------------------------------
-- 2. La boutique, au téléphone
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_modifier_livraison(%L, %L, %L) $$, tests.id('A'), tests.num('equipe'), tests.chez_elle()), '42501', null, 'la préparation ne le fait pas');
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), tests.num('equipe'), '{"ligne1": "", "ville": "Tunis", "gouvernorat": "tunis"}') ->> 'raison', 'incomplete', 'sans rue, non');
create temp table chiffre on commit drop as select public.gestion_modifier_livraison(tests.id('A'), tests.num('equipe'), tests.chez_elle()) as r;
select is((r ->> 'frais_avant_millimes') || '|' || (r ->> 'frais_livraison_millimes') || '|' || (r ->> 'total_millimes'), '0|6000|195000', 'les frais se lisent d''abord') from chiffre;
select is(r ->> 'avant', 'Retrait au magasin (Nabeul)', 'et d''où elle part') from chiffre;
select is(public.gestion_modifier_livraison(tests.id('A'), tests.num('equipe'), tests.chez_elle(), false, 189000) ->> 'total_change', 'true', 'au mauvais total, rien ne s''écrit');
select is(public.gestion_modifier_livraison(tests.id('A'), tests.num('equipe'), tests.chez_elle(), false, 195000) ->> 'enregistree', 'true', 'au total lu, elle sera livrée');
reset role;
select is((select c.mode_livraison || '|' || c.total_millimes from tests.commande_de(tests.num('equipe')) c), 'domicile|195000', 'la commande le porte');
select is((tests.dernier(tests.num('equipe'), 'À livrer')).commentaire, 'À livrer, au lieu du retrait : Retrait au magasin (Nabeul) → 8 rue Ibn Khaldoun, Tunis', 'l''historique aussi');
select is((tests.dernier(tests.num('equipe'), 'À livrer')).detail ->> 'quoi', 'livraison', 'le client en est prévenu comme d''un changement');
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), tests.num('equipe'), '{"ligne1": "9 rue du Lac", "ville": "Tunis", "gouvernorat": "tunis"}', false, 195000) ->> 'enregistree', 'true', 'l''adresse se change encore');
reset role;
select is((tests.dernier(tests.num('equipe'), 'Adresse')).detail ->> 'quoi', 'adresse', '… et c''est alors une adresse changée');

-- La livraison offerte par un code le reste.
insert into public.codes_promo (id, boutique_id, code, type) values (tests.nouvel_id('port'), tests.id('A'), 'PORTOFFERT', 'livraison');
update public.commandes set code_promo_id = tests.id('port'), code_promo = 'PORTOFFERT' where id = (tests.commande_de(tests.num('offerte'))).id;
select tests.connecte('confirm_a');
-- (Les frais de la boutique, et la remise du code qui les couvre : ce qu'elle paie ne bouge pas.)
select is((select (r -> 'total_millimes') = (r -> 'total_avant_millimes') from public.gestion_modifier_livraison(tests.id('A'), tests.num('offerte'), tests.chez_elle()) r), true, 'son code offrait la livraison : elle reste offerte');
reset role;
-- Prête au magasin, ou un échange : pas par là.
update public.commandes set statut = 'confirmee' where id = (tests.commande_de(tests.num('offerte'))).id;
update public.commandes set statut = 'expediee' where id = (tests.commande_de(tests.num('offerte'))).id;
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), tests.num('offerte'), tests.chez_elle()) ->> 'raison', 'partie', 'prête au magasin : trop tard');
reset role;
create table tests.e as select tests.retiree('cle-321-retrait-0004', '20111225') as numero;
grant select on tests.e to anon, authenticated, service_role;
-- (Commandée ici sous la session de l'équipe : la cliente, elle, n'a pas de compte.)
update public.clients set user_id = null where boutique_id = tests.id('A') and telephone = '+21620111225';
update public.commandes set echange_de = (tests.commande_de(tests.num('zohra'))).id where id = (tests.commande_de((select numero from tests.e))).id;
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), numero, tests.chez_elle()) ->> 'raison', 'echange', 'un échange a ses comptes : pas par là') from tests.e;
select tests.service();
select is(public.corriger_commande_suivie(tests.id('A'), numero, '20 111 225', tests.chez_elle(), true) ->> 'raison', 'echange', 'le client non plus') from tests.e;
reset role;

-- ---------------------------------------------------------------------
-- 3. Plusieurs magasins : le stock part du lieu des livraisons
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Nabeul');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Magasin Nabeul'), true, '{"adresse": "14, avenue Habib-Thameur", "ville": "Nabeul", "delai_heures": "3", "delai_transfert_heures": "72"}');
select public.gestion_transferer_stock(tests.id('A'), tests.id('variante_a'), tests.lieu('Dépôt'), tests.lieu('Magasin Nabeul'), 2);
reset role;
create table tests.m as select tests.retiree('cle-321-retrait-0005', '20111226', tests.lieu('Magasin Nabeul')) as numero;
grant select on tests.m to anon, authenticated, service_role;
create function tests.reste(p_nom text) returns integer language sql stable security definer set search_path = '' as $$
  select s.quantite from public.stock_lieux s where s.lieu_id = tests.lieu(p_nom) and s.variante_id = tests.id('variante_a') $$;
create temp table avant on commit drop as select tests.reste('Dépôt') as depot, tests.reste('Magasin Nabeul') as nabeul;
select is(nabeul, 1, 'une valise prise au magasin choisi') from avant;
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), numero, tests.chez_elle(), false, 195000) ->> 'enregistree', 'true', 'finalement, à livrer') from tests.m;
reset role;
select is((select c.lieu_id from tests.m, tests.commande_de(numero) c), tests.lieu('Dépôt'), 'le dépôt la prépare');
select is((select c.magasin from tests.m, tests.commande_de(numero) c), null, 'elle ne garde pas le magasin');
select is(tests.reste('Magasin Nabeul'), nabeul + 1, 'la valise revient au magasin') from avant;
select is(tests.reste('Dépôt'), depot - 1, 'et sort du dépôt') from avant;
select is((tests.dernier(numero, 'Lieu')).commentaire, 'Lieu changé : Magasin Nabeul → Dépôt, qui dessert la nouvelle adresse', 'l''historique le dit') from tests.m;
select ok((select bool_and(v.stock = coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0)) from public.variantes v where v.id = tests.id('variante_a')), 'le total du stock n''a pas bougé');

-- Sans article au catalogue (une commande spéciale, un article effacé depuis) : les frais du gouvernorat, pas une erreur.
create table tests.s as select tests.retiree('cle-321-retrait-0005', '20111226') as numero;
grant select on tests.s to anon, authenticated, service_role;
update public.commande_lignes set variante_id = null where commande_id = (tests.commande_de((select numero from tests.s))).id;
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), numero, tests.chez_elle()) ->> 'frais_livraison_millimes', '6000', 'sans article au catalogue, les frais de sa zone se lisent') from tests.s;
select is(public.gestion_modifier_livraison(tests.id('A'), numero, tests.chez_elle(), false, 195000) ->> 'enregistree', 'true', '… et elle part chez le client') from tests.s;
reset role;
select is((select c.frais_livraison_millimes || '|' || c.total_millimes from tests.s, tests.commande_de(numero) c), '6000|195000', 'au bon total');

select * from finish();
rollback;
