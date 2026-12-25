-- =====================================================================
-- 406 · Un import de prix annulé : ce que chacun aurait payé sans lui. Le
--       client pro, le prix par quantité et le devis ne s'accusent pas ;
--       une commande modifiée pendant ce temps, si ; et les prix payés en
--       trop se disent aussi (relecture de console N110, N111)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

delete from public.commandes where boutique_id = tests.id('A');
delete from plateforme.imports where boutique_id = tests.id('A');
update plateforme.boutiques set statut = 'active', demonstration = false where id = tests.id('A');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, demande_le)
values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', now() - interval '30 days') on conflict (boutique_id, client_id) do update set statut = 'valide', demande_le = excluded.demande_le, decide_le = null;

-- Cinq articles à 120,000, à 100,000 pour les pros (le cinquième : 45,000, depuis dix jours) ; deux pièces de « p1 » ou de « p2 » font 200,000.
insert into public.produits (id, boutique_id, slug, nom_fr, publie) select tests.nouvel_id('p' || i), tests.id('A'), 'art-406-' || i, 'Article ' || i, true from generate_series(1, 5) i;
insert into public.variantes (id, boutique_id, produit_id, sku, prix_millimes, stock)
select tests.nouvel_id('v' || i), tests.id('A'), tests.id('p' || i), 'L406-' || i, 120000, 50 from generate_series(1, 5) i;
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) select tests.id('A'), tests.id('v' || i), 100000 from generate_series(1, 4) i;
insert into public.prix_pro (boutique_id, variante_id, prix_millimes, updated_at) values (tests.id('A'), tests.id('v5'), 45000, now() - interval '10 days');
insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) select tests.id('A'), tests.id('p' || i), 2, 200000 from generate_series(1, 2) i;
delete from public.prix_historique where boutique_id = tests.id('A');

create function pg_temp.commande(p_cle text, p_variante text, p_paye bigint, p_le timestamptz, p_quantite integer default 1, p_pro boolean default false, p_ligne_le timestamptz default null) returns void language plpgsql as $$
declare v uuid := tests.nouvel_id(p_cle);
begin
  insert into public.commandes (id, boutique_id, client_id, numero, statut, contact_nom, contact_telephone, mode_livraison, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at)
  values (v, tests.id('A'), case when p_pro then tests.id('fiche_client_a') end, 'ESS-' || p_cle, 'recue', 'Amel', '+21620123456', 'retrait', p_paye * p_quantite, 0, p_paye * p_quantite, p_le);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes, created_at)
  values (tests.id('A'), v, tests.id(p_variante), 'Article', p_paye, p_quantite, p_paye * p_quantite, coalesce(p_ligne_le, p_le));
end $$;
create function pg_temp.dite(p_cle text) returns jsonb language sql as $$ select public.gestion_commande_prix(tests.id('A'), 'ESS-' || p_cle) -> 0 $$;

-- Le fichier : v1 dix fois trop bas ; v2 un peu moins cher ; v3 et son prix pro dix fois trop bas ; v4 trop cher ; v5 à moins de la moitié.
select tests.connecte('proprio_a');
create temporary table i406 as select public.gestion_import_deposer(tests.id('A'), 'prix.csv', '[["Référence"]]', 0) as id;
select public.gestion_import_verifier(tests.id('A'), (select id from i406), 0, '[]', '[]',
  jsonb_build_array('{"ligne": 2, "reference": "L406-1", "prix_millimes": 9600}'::jsonb, '{"ligne": 3, "reference": "L406-2", "prix_millimes": 110000}'::jsonb,
                    '{"ligne": 4, "reference": "L406-3", "prix_millimes": 12000, "prix_pro_millimes": 10000}'::jsonb, '{"ligne": 5, "reference": "L406-4", "prix_millimes": 150000}'::jsonb,
                    '{"ligne": 6, "reference": "L406-5", "prix_millimes": 55000}'::jsonb), '{}');
select public.gestion_import_appliquer(tests.id('A'), (select id from i406), '{}');
reset role;
update plateforme.imports set applique_le = now() - interval '1 hour' where id = (select id from i406);
update public.prix_historique set created_at = now() - interval '1 hour' where boutique_id = tests.id('A');
select is((select prix_millimes from public.prix_pro where variante_id = tests.id('v3')), 10000::bigint, 'le fichier a cassé aussi un prix pro');

select pg_temp.commande('pro', 'v2', 100000, now() - interval '30 minutes', p_pro => true);
select pg_temp.commande('probas', 'v5', 45000, now() - interval '30 minutes', p_pro => true);
select pg_temp.commande('deux', 'v2', 100000, now() - interval '30 minutes', p_quantite => 2);
select pg_temp.commande('entendu', 'v2', 105000, now() - interval '30 minutes');
select pg_temp.commande('leger', 'v2', 110000, now() - interval '30 minutes');
select pg_temp.commande('procasse', 'v1', 9600, now() - interval '29 minutes', p_pro => true);
select pg_temp.commande('deuxcasse', 'v1', 9600, now() - interval '28 minutes', p_quantite => 2);
select pg_temp.commande('propro', 'v3', 10000, now() - interval '27 minutes', p_pro => true);
select pg_temp.commande('cher', 'v4', 150000, now() - interval '26 minutes');
-- Passée la veille, puis modifiée pendant ce temps : ses articles se recomptent au prix du moment.
select pg_temp.commande('modifiee', 'v1', 9600, now() - interval '1 day', p_ligne_le => now() - interval '25 minutes');
-- Un devis accepté pendant ce temps, à 110,000 convenus : par hasard le prix du fichier.
select pg_temp.commande('devis', 'v2', 110000, now() - interval '24 minutes', p_pro => true);
insert into public.devis (boutique_id, client_id, rang, numero, statut, commande_id, envoye_le, valide_jusqu_au) values (tests.id('A'), tests.id('fiche_client_a'), 406, 'DEV-406', 'accepte', tests.id('devis'), now() - interval '2 days', current_date + 10);

select tests.service();
select is(public.console_diagnostic(tests.id('admin_plateforme'), tests.id('A')) #>> '{prix,chute,commandes}', '4', 'au Diagnostic, tant que c''est en place : les quatre commandes passées au prix effondré, pas le pro à son prix');
reset role;

-- ---------------------------------------------------------------------
-- L'annulation
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temporary table s406 as select x ->> 'numero' as numero, (x ->> 'manque')::bigint as manque
  from jsonb_array_elements(public.gestion_import_annuler(tests.id('A'), (select id from i406), false) -> 'commandes') x;
reset role;
select is((select string_agg(numero, ' ' order by numero) from s406), 'ESS-cher ESS-deuxcasse ESS-leger ESS-modifiee ESS-procasse ESS-propro', 'seulement celles dont le prix vient du fichier');
select is((select manque from s406 where numero = 'ESS-procasse'), 90400::bigint, 'un pro aurait payé son prix pro, 100,000 : il manque 90,400');
select is((select manque from s406 where numero = 'ESS-deuxcasse'), 180800::bigint, 'deux pièces se vendaient 200,000 : il manque 180,800, pas 220,800');
select is((select manque from s406 where numero = 'ESS-propro'), 90000::bigint, 'un prix pro cassé par le fichier compte aussi');
select is((select manque from s406 where numero = 'ESS-modifiee'), 110400::bigint, 'une commande de la veille, recomptée pendant ce temps, compte aussi');
select is((select manque from s406 where numero = 'ESS-cher'), -30000::bigint, 'un prix trop haut : 30,000 payés en trop');

-- ---------------------------------------------------------------------
-- Sur chaque commande, chez le commerçant
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select ok(pg_temp.dite('pro') is null, 'un pro à son prix habituel : rien à dire');
select ok(pg_temp.dite('deux') is null, 'un prix par quantité : rien à dire');
select ok(pg_temp.dite('entendu') is null, 'un prix entendu, sous celui du fichier : rien à dire');
select ok(pg_temp.dite('devis') is null, 'un devis garde son prix convenu : rien à dire');
select is(pg_temp.dite('procasse') ->> 'normal', '100000', 'pour un pro, le bon prix est son prix pro');
select is(pg_temp.dite('deuxcasse') ->> 'normal', '100000', 'pour deux pièces, le prix par quantité');
select is(pg_temp.dite('propro') - 'corrige_le', '{"article": "Article", "quantite": 1, "paye": 10000, "normal": 100000, "fichier": "prix.csv"}', 'le prix pro cassé se lit sur la commande, avec le fichier');
select is(pg_temp.dite('modifiee') ->> 'normal', '120000', 'la commande modifiée pendant ce temps se dit');
select is(pg_temp.dite('cher') ->> 'normal', '120000', 'la commande payée trop cher aussi');
reset role;

-- ---------------------------------------------------------------------
-- À la console
-- ---------------------------------------------------------------------
select is(private.prix_casses(tests.id('A')) - 'numeros', jsonb_build_object('n', 6, 'manque', 90400 + 180800 + 90000 + 110400 + 10000, 'trop', 30000), 'ce qui manque et ce qui est payé en trop ne se cachent pas l''un l''autre');

-- ---------------------------------------------------------------------
-- La liste des imports : une hausse ordinaire n'est pas une alerte
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temporary table h406 as select public.gestion_import_deposer(tests.id('A'), 'hausse.csv', '[["Référence"]]', 0) as id;
select public.gestion_import_verifier(tests.id('A'), (select id from h406), 0, '[]', '[]', jsonb_build_array('{"ligne": 2, "reference": "L406-4", "prix_millimes": 125000}'::jsonb), '{}');
select public.gestion_import_appliquer(tests.id('A'), (select id from h406), '{}');
reset role;
update plateforme.imports set applique_le = now() - interval '20 minutes', created_at = now() + interval '1 second' where id = (select id from h406);
select pg_temp.commande('hausse', 'v4', 125000, now() - interval '10 minutes');
select is(private.imports_de(tests.id('A')) #>> '{0,fichier}', 'hausse.csv', '(le dernier import de la liste est la hausse)');
select is(private.imports_de(tests.id('A')) #> '{0,commandes}', 'null', 'vendre au nouveau prix est normal : la liste n''alerte pas');
select is(private.imports_de(tests.id('A')) #>> '{1,commandes}', '6', 'l''import annulé, lui, dit ses six commandes');
select tests.connecte('proprio_a');
select is(jsonb_array_length(public.gestion_import_annuler(tests.id('A'), (select id from h406), false) -> 'commandes'), 1, 'annulée, la hausse dit la commande passée à son prix');
reset role;

-- ---------------------------------------------------------------------
-- Un zéro oublié à la main : le pro aussi aurait payé son prix
-- ---------------------------------------------------------------------
delete from public.devis where boutique_id = tests.id('A') and numero = 'DEV-406';
delete from public.commandes where boutique_id = tests.id('A');
delete from plateforme.imports where boutique_id = tests.id('A');
delete from public.prix_historique where boutique_id = tests.id('A');
insert into public.prix_historique (boutique_id, variante_id, prix_avant, prix_apres, created_at) values
  (tests.id('A'), tests.id('v1'), 120000, 12000, now() - interval '3 hours'), (tests.id('A'), tests.id('v1'), 12000, 120000, now() - interval '1 hour');
select pg_temp.commande('mainpro', 'v1', 12000, now() - interval '2 hours', p_pro => true);
select is(private.prix_casses(tests.id('A')), '{"n": 1, "manque": 88000, "trop": 0, "numeros": ["ESS-mainpro"]}', 'tapé à la main : pour un pro, il manque 88,000');
select ok(not has_function_privilege('service_role', 'private.import_lignes(uuid,uuid)', 'execute'), 'les fonctions privées le restent');

select * from finish();
rollback;
