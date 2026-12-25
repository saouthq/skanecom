-- =====================================================================
-- 403 · Un import de prix dix fois trop bas, une commande entre-temps, et
--       l'annulation qui le dit ; la chute de prix au Diagnostic ; une vraie
--       promotion ne s'accuse pas (console N110, N111)
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

delete from public.commandes where boutique_id = tests.id('A');
delete from plateforme.imports where boutique_id = tests.id('A');
update plateforme.boutiques set statut = 'active', demonstration = false where id = tests.id('A');
-- Trois articles neufs, à 120,000 ; le reste de la boutique ne compte pas ici.
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('lampe'), tests.id('A'), 'lampe-403', 'Lampe', true);
insert into public.variantes (id, boutique_id, produit_id, sku, prix_millimes, stock, options)
select tests.nouvel_id('v' || i), tests.id('A'), tests.id('lampe'), 'L403-' || i, 120000, 50, jsonb_build_object('n', i) from generate_series(1, 3) i;
delete from public.prix_historique where boutique_id = tests.id('A');

create function pg_temp.commande(p_cle text, p_variante text, p_paye bigint, p_le timestamptz, p_statut text default 'recue', p_quantite integer default 1) returns uuid language plpgsql as $$
declare v uuid := tests.nouvel_id(p_cle);
begin
  insert into public.commandes (id, boutique_id, numero, statut, contact_nom, contact_telephone, mode_livraison, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at)
  values (v, tests.id('A'), 'ESS-' || p_cle, p_statut::public.statut_commande, 'Amel', '+21620123456', 'retrait', p_paye * p_quantite, 0, p_paye * p_quantite, p_le);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), v, tests.id(p_variante), 'Lampe', p_paye, p_quantite, p_paye * p_quantite);
  return v;
end $$;

-- ---------------------------------------------------------------------
-- L'import, par le chemin du commerçant ; puis l'horloge recule d'une heure
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temporary table i403 as select public.gestion_import_deposer(tests.id('A'), 'prix.csv', '[["Référence"]]', 0) as id;
select public.gestion_import_verifier(tests.id('A'), (select id from i403), 0, '[]', '[]',
  jsonb_build_array('{"ligne": 2, "reference": "L403-1", "prix_millimes": 9600}'::jsonb, '{"ligne": 3, "reference": "L403-2", "prix_millimes": 9600}'::jsonb, '{"ligne": 4, "reference": "L403-3", "prix_millimes": 119000}'::jsonb), '{}');
select is(public.gestion_import_appliquer(tests.id('A'), (select id from i403), '{}') -> 'prix', '{"changes": 3, "moitie": 2}', 'l''import dit combien de prix il a changés, et combien tombent de moitié');
reset role;
grant select on i403 to service_role;
update plateforme.imports set applique_le = now() - interval '1 hour' where id = (select id from i403);
update public.prix_historique set created_at = now() - interval '1 hour' where boutique_id = tests.id('A');
select is((select prix_millimes from public.variantes where id = tests.id('v1')), 9600::bigint, 'la lampe est à 9,600');

select pg_temp.commande('avant', 'v1', 120000, now() - interval '2 hours');
select pg_temp.commande('casse', 'v1', 9600, now() - interval '30 minutes', 'recue', 2);
select pg_temp.commande('promo', 'v2', 9600, now() - interval '20 minutes', 'confirmee');
-- (un code promo baisse le total de la commande, jamais le prix de l'article)
update public.commandes set code_promo = 'MERCI10', remise_millimes = 960, total_millimes = 8640 where id = tests.id('promo');
select pg_temp.commande('ancien', 'v1', 120000, now() - interval '20 minutes');
select pg_temp.commande('annulee', 'v1', 9600, now() - interval '20 minutes', 'annulee');
select pg_temp.commande('partie', 'v2', 9600, now() - interval '20 minutes', 'expediee');
select pg_temp.commande('leger', 'v3', 119000, now() - interval '20 minutes');

-- ---------------------------------------------------------------------
-- Le Diagnostic, tant que les prix sont cassés
-- ---------------------------------------------------------------------
select tests.service();
create function pg_temp.diag() returns jsonb language sql as $$ select public.console_diagnostic(tests.id('admin_plateforme'), tests.id('A')) -> 'prix' $$;
select is(pg_temp.diag() #>> '{chute,n}', '2', 'deux prix ont perdu plus de la moitié ; 120 à 119 n''en est pas une');
select is(pg_temp.diag() #>> '{chute,import,fichier}', 'prix.csv', 'et on sait par quel fichier');
select is(pg_temp.diag() #>> '{chute,import,id}', (select id::text from i403), 'avec le chemin pour l''annuler');
select is(pg_temp.diag() #>> '{chute,commandes}', '3', 'trois commandes sont déjà passées à ces prix, l''annulée ne compte pas');
select is(pg_temp.diag() -> 'casses', 'null', 'rien n''est corrigé : aucune commande n''est encore « à un prix corrigé »');

-- ---------------------------------------------------------------------
-- La console voit les imports de la boutique
-- ---------------------------------------------------------------------
select is(public.console_imports(tests.id('admin_plateforme'), tests.id('A')) #>> '{0,fichier}', 'prix.csv', 'la page Catalogue de la console montre l''import');
select is(public.console_imports(tests.id('admin_plateforme'), tests.id('A')) #> '{0,prix}', '{"changes": 3, "moitie": 2}', 'et ce qu''il a fait aux prix');
select is(public.console_imports(tests.id('admin_plateforme'), tests.id('A')) #>> '{0,commandes}', '4', 'et les commandes passées depuis à ces prix');
select ok((public.console_imports(tests.id('admin_plateforme'), tests.id('A')) #>> '{0,annulable}')::boolean, 'il s''annule');
select throws_ok($$ select public.console_imports(tests.id('proprio_a'), tests.id('A')) $$, '42501', null, 'un commerçant n''entre pas par là');
reset role;

-- ---------------------------------------------------------------------
-- L'annulation : ce qu'elle ferait, puis ce qu'elle a fait
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temporary table s403 as select public.gestion_import_annuler(tests.id('A'), (select id from i403), true) as r;
select is((select jsonb_array_length(r -> 'commandes') from s403), 4, 'avant de dire oui : quatre commandes passées entre-temps à ces prix');
select is((select r #>> '{commandes,0,numero}' from s403), 'ESS-casse', 'chacune par son numéro');
select is((select r #>> '{commandes,0,manque}' from s403), '220800', 'et ce qu''elle perd : deux fois 110,400');
select is((select x ->> 'manque' from s403, jsonb_array_elements(r -> 'commandes') x where x ->> 'numero' = 'ESS-promo'), '110400', 'un code promo par-dessus : comptée aussi, au prix de l''article');
select is((select prix_millimes from public.variantes where sku = 'L403-1' and boutique_id = tests.id('A')), 9600::bigint, 'simuler ne change rien');
select is((select jsonb_array_length(public.gestion_import_annuler(tests.id('A'), (select id from i403), false) -> 'commandes')), 4, 'annulé : elles se disent encore');
select is((select prix_millimes from public.variantes where sku = 'L403-1' and boutique_id = tests.id('A')), 120000::bigint, 'et les prix sont revenus');
select is(jsonb_array_length(public.gestion_import(tests.id('A'), (select id from i403)) -> 'commandes'), 4, 'rouvert plus tard, l''import les montre toujours');
reset role;

-- ---------------------------------------------------------------------
-- Sur la commande
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is((public.gestion_commande_prix(tests.id('A'), 'ESS-casse') -> 0) - 'corrige_le', '{"article": "Lampe", "quantite": 2, "paye": 9600, "normal": 120000, "fichier": "prix.csv"}', 'la commande dit le prix payé, le vrai, et le fichier');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-promo') is not null, 'avec un code promo aussi');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-avant') is null, 'celle d''avant l''import, non');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-ancien') is null, 'ni celle passée au vrai prix, saisie au téléphone');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-annulee') is null, 'ni l''annulée');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-rien') is null, 'une commande inconnue : rien');
reset role; select tests.connecte('prepa_a');
select ok(public.gestion_commande_prix(tests.id('A'), 'ESS-casse') is not null, 'qui prépare le voit aussi');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_commande_prix(tests.id('A'), 'ESS-casse') $$, '42501', null, 'une autre boutique, non');
reset role;

-- ---------------------------------------------------------------------
-- À la console, une fois corrigé
-- ---------------------------------------------------------------------
select tests.service();
select is(pg_temp.diag() -> 'chute', 'null', 'les prix sont revenus : plus de chute');
select is(pg_temp.diag() #>> '{casses,n}', '3', 'mais trois commandes encore à traiter sont à un prix corrigé (l''expédiée est partie)');
select is(pg_temp.diag() #>> '{casses,manque}', (220800 + 110400 + 1000)::text, 'et ce qu''elles perdraient, au millime');
select is((select x #>> '{prix_casses,n}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'id' = tests.id('A')::text), '3', 'l''accueil de la console le sait aussi');
reset role;
-- Le prix de la commande corrigé à la main : elle n'y est plus.
update public.commande_lignes set prix_unitaire_millimes = 120000, total_ligne_millimes = 240000 where commande_id = tests.id('casse');
select is(private.prix_casses(tests.id('A')) ->> 'n', '2', 'corrigée, la commande n''est plus signalée');

-- ---------------------------------------------------------------------
-- Un prix tapé de travers puis corrigé ; et une vraie promotion
-- ---------------------------------------------------------------------
delete from public.commandes where boutique_id = tests.id('A');
delete from public.prix_historique where boutique_id = tests.id('A');
insert into public.prix_historique (boutique_id, variante_id, prix_avant, prix_apres, barre_avant, barre_apres, created_at) values
  (tests.id('A'), tests.id('v1'), 120000, 12000, null, null, now() - interval '3 hours'), (tests.id('A'), tests.id('v1'), 12000, 120000, null, null, now() - interval '1 hour'),
  (tests.id('A'), tests.id('v2'), 120000, 48000, null, 120000, now() - interval '3 hours'), (tests.id('A'), tests.id('v2'), 48000, 120000, 120000, null, now() - interval '1 hour'),
  (tests.id('A'), tests.id('v3'), 120000, 48000, null, null, now() - interval '20 days'), (tests.id('A'), tests.id('v3'), 48000, 120000, null, null, now() - interval '1 hour');
select pg_temp.commande('main', 'v1', 12000, now() - interval '2 hours');
select pg_temp.commande('soldes', 'v2', 48000, now() - interval '2 hours');
select pg_temp.commande('longue', 'v3', 48000, now() - interval '2 hours');
select is(private.prix_casses(tests.id('A')) -> 'numeros', '["ESS-main"]', 'un prix tapé dix fois trop bas, corrigé dans l''heure : dit ; des soldes au prix barré, ou un prix tenu vingt jours : non');
update public.variantes set prix_millimes = 48000, prix_barre_millimes = 120000 where id = tests.id('v2');
select ok(private.chute_de_prix(tests.id('A')) is null, 'lancer des soldes, prix barré compris, n''est pas une chute');
-- (déjà soldé, puis un zéro oublié : l'ancien prix barré ne l'excuse pas ; vu à l'écran, 14 prix changés et 10 comptés)
savepoint barre;
update public.variantes set prix_millimes = 4800 where id = tests.id('v2');
select is(private.chute_de_prix(tests.id('A')) ->> 'n', '1', 'un article déjà soldé qui tombe à 4 % de son prix barré : si');
rollback to barre;
update public.variantes set prix_millimes = 12000 where id = tests.id('v3');
select is(private.chute_de_prix(tests.id('A')) ->> 'n', '1', 'un prix cassé sans un mot, oui');
select ok(private.chute_de_prix(tests.id('A')) -> 'import' = 'null', 'tapé à la main : aucun import à montrer');

-- ---------------------------------------------------------------------
-- Les portes
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.console_imports(uuid,uuid)', 'execute'), 'console_imports : le service seul');
select ok(not has_function_privilege('anon', 'public.gestion_commande_prix(uuid,text)', 'execute'), 'gestion_commande_prix : pas les visiteurs');
select ok(not has_function_privilege('service_role', 'private.lignes_prix_casse(uuid,uuid)', 'execute'), 'les fonctions privées le restent');

select * from finish();
rollback;
