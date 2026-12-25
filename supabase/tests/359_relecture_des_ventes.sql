-- =====================================================================
-- 359 · Relecture des corrections de vente (alpha) :
--       1. une pièce échangée, puis rendue contre de l'argent, n'est plus
--          vendue ; ce qui est encore en route se dit à part (Nadia N100) ;
--       2. une carte rendue se compte au magasin qui l'a rendue, comme les
--          espèces (Mourad N086, à plusieurs magasins) ;
--       3. le numéro écrit dans une commande de Sfax ne se lit pas depuis
--          Gabès (Nadia N097, à plusieurs magasins).
--       Une robe à 68, un pull à 76, une écharpe à 40 une fois remisés.
-- =====================================================================
begin;
\ir outils.psql

select plan(29);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_numero text) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero returning numero $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.vend(p_qui text, p_article text, p_quantite integer, p_total bigint, p_ajust jsonb default '{}', p_mode text default 'comptoir') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-359-' || rpad(p_qui, 14, '0'), case when p_mode = 'comptoir' then 'magasin' else 'telephone' end, '{"nom": "Salma", "telephone": "20777666"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_article), 'quantite', p_quantite)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else '{"mode": "comptoir"}'::jsonb end, p_ajust, true, null, p_total) ->> 'numero') $$;
create function tests.lignes(p_qui text, p_quantite integer) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', p_quantite, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = p_qui) $$;
create function tests.rend(p_qui text, p_quantite integer, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), tests.lignes(p_qui, p_quantite), 'taille', null, p_montant, p_mode) $$;
create function tests.echange(p_qui text, p_sur text, p_q integer, p_contre text, p_qc integer, p_encaisser bigint, p_rendre bigint, p_ecart jsonb default '{}', p_remise jsonb default '{"mode": "place"}') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_echanger(tests.id('A'), tests.n(p_sur), 'cle-359-' || rpad(p_qui, 14, '0'), tests.lignes(p_sur, p_q),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', p_qc)), 'taille', null, p_remise, p_ecart, false, p_encaisser, p_rendre) ->> 'numero') $$;
-- Le test tient en une transaction : ses commandes y sont datées de son début, avant le lancement.
create function tests.maintenant() returns void language sql security definer as $$
  update public.commandes set created_at = clock_timestamp() where id in (select id from n) $$;
create function tests.bilan() returns text language plpgsql volatile as $$
begin
  perform tests.maintenant();
  return (select concat_ws(' ', s ->> 'vendues', s ->> 'ventes_millimes') from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s);
end $$;
create function tests.route() returns text language sql stable as $$
  select concat_ws(' ', s ->> 'en_route', s ->> 'en_route_millimes') from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s $$;
create function tests.code() returns text language sql stable as $$
  select concat_ws(' ', c ->> 'utilisations', c ->> 'ventes_millimes') from jsonb_array_elements(public.gestion_codes_promo(tests.id('A')) -> 'codes') c where c ->> 'code' = 'HIVER10' $$;
-- Ce que le terminal d'un magasin a rendu aujourd'hui.
create function tests.carte_rendue(p_lieu text) returns bigint language sql stable security definer as $$
  select coalesce((private.caisse_du_jour(tests.id('A'), tests.lieu(p_lieu), (now() at time zone 'Africa/Tunis')::date) ->> 'carte_rendue')::bigint, 0) $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.categories (id, boutique_id, slug, nom_fr, actif) values (tests.nouvel_id('hiver'), tests.id('A'), 'hiver-359', 'Hiver', true);
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p1'), tests.id('A'), tests.id('hiver'), 'robe-359', 'Robe', true), (tests.nouvel_id('p2'), tests.id('A'), tests.id('hiver'), 'pull-359', 'Pull', true),
  (tests.nouvel_id('p3'), tests.id('A'), tests.id('hiver'), 'echarpe-359', 'Écharpe', true), (tests.nouvel_id('p4'), tests.id('A'), null, 'gilet-359', 'Gilet', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('robe'), tests.id('A'), tests.id('p1'), 'ROB-359', '{}', 85000, 50), (tests.nouvel_id('pull'), tests.id('A'), tests.id('p2'), 'PUL-359', '{}', 95000, 50),
  (tests.nouvel_id('echarpe'), tests.id('A'), tests.id('p3'), 'ECH-359', '{}', 50000, 50), (tests.nouvel_id('gilet'), tests.id('A'), tests.id('p4'), 'GIL-359', '{}', 65000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '0'), (tests.id('A'), 'livraison.mode_frais', '"fixe"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Échangée, puis rendue contre de l'argent
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Promotion d''hiver', tests.id('hiver'), 20);

select tests.vend('robe', 'robe', 1, 68000);
select tests.echange('pull', 'robe', 1, 'pull', 1, 8000, 0);
select is(tests.bilan(), '1 68000', 'une robe échangée contre un pull : la vente reste');
select tests.rend('pull', 1, 76000, 'especes');
select is(tests.bilan(), '0 0', 'le pull rendu et remboursé : le client n''a plus rien, rien n''est vendu');

-- L'échange d'un échange : le dernier compte.
select tests.vend('longue', 'robe', 1, 68000);
select tests.echange('longue1', 'longue', 1, 'pull', 1, 8000, 0);
select tests.echange('longue2', 'longue1', 1, 'robe', 1, 0, 8000, '{"mode": "especes"}');
select is(tests.bilan(), '1 68000', 'échangée deux fois : toujours une vente');
select tests.rend('longue2', 1, 68000, 'avoir');
select is(tests.bilan(), '0 0', 'la dernière rendue contre un avoir : plus de vente');

-- Deux pièces : seule celle qui revient s'en va.
select tests.vend('paire', 'robe', 2, 136000);
select tests.echange('paire1', 'paire', 2, 'pull', 2, 16000, 0);
select tests.rend('paire1', 1, 76000, 'especes');
select is(tests.bilan(), '1 68000', 'deux robes contre deux pulls, un pull rendu : une vente reste');
-- Une robe contre deux écharpes, dont une revient : il en garde une, la vente reste.
select tests.vend('une', 'robe', 1, 68000);
select tests.echange('une1', 'une', 1, 'echarpe', 2, 12000, 0);
select tests.rend('une1', 1, 40000, 'especes');
select is(tests.bilan(), '2 136000', 'une robe contre deux écharpes, une rendue : la vente reste');

-- En route : vendu, et dit à part. Livrée, elle n'y est plus.
select is(tests.route(), '0 0', 'tout est livré');
select tests.vend('colis', 'robe', 2, 136000, '{}', 'domicile');
select is(tests.bilan(), '4 272000', 'un colis de deux robes : dans les ventes');
select is(tests.route(), '2 136000', 'et dit en route');
select public.gestion_expedier(tests.id('A'), tests.n('colis'), 'confirmee', 'Aramex', null);
select is(tests.route(), '2 136000', 'parti : toujours en route');
select public.gestion_livrer(tests.id('A'), tests.n('colis'), 'expediee');
select is(tests.bilan() || ' / ' || tests.route(), '4 272000 / 0 0', 'livré : une vente comme les autres');

-- La même chose pour un code promo.
select public.gestion_enregistrer_code(tests.id('A'), null, 'HIVER10', 'montant', 5000, null, null, null, null, false, null);
select tests.vend('code1', 'gilet', 1, 60000, '{"code": "HIVER10"}');
select tests.vend('code2', 'gilet', 1, 60000, '{"code": "HIVER10"}');
select tests.echange('code1e', 'code1', 1, 'pull', 1, 16000, 0);
select is(tests.code(), '2 120000', 'échangé contre plus cher : la vente du code ne bouge pas');
select tests.rend('code1e', 1, 76000, 'especes');
select is(tests.code(), '2 60000', 'le pull rendu : 60 en moins, pas 76');
select tests.echange('code2e', 'code2', 1, 'echarpe', 1, 0, 20000, '{"mode": "especes"}');
select is(tests.code(), '2 40000', 'échangé contre moins cher : l''écart rendu ne compte plus');
select tests.rend('code2e', 1, 40000, 'especes');
select is(tests.code(), '2 0', 'l''écharpe rendue aussi : plus rien de vendu');
reset role;
select ok(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('service_role', p.oid, 'execute'), p.proname || ' ne s''appelle pas du dehors')
  from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'private' and p.proname in ('pieces_rendues', 'rendu_apres_echange') order by p.proname;

-- ---------------------------------------------------------------------
-- 2. La carte rendue, au magasin qui la rend
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('robe'), tests.lieu('Sfax'), tests.lieu('Gabès'), 10);
select public.gestion_transferer_stock(tests.id('A'), tests.id('echarpe'), tests.lieu('Sfax'), tests.lieu('Gabès'), 10);
select tests.vend('sfax1', 'robe', 1, 68000, '{"paye_par": "carte"}');
select tests.vend('sfax2', 'robe', 1, 68000, '{"paye_par": "carte"}');
select is((select string_agg(distinct x.nom, ', ') from public.commandes c join public.lieux_stock x on x.id = c.lieu_id where c.numero in (tests.n('sfax1'), tests.n('sfax2')) and c.boutique_id = tests.id('A')), 'Sfax', 'deux robes vendues à Sfax, par carte');
-- Échangée à Gabès contre moins cher : c'est le terminal de Gabès qui rend.
select tests.echange('gabes1', 'sfax1', 1, 'echarpe', 1, 0, 28000, '{"mode": "carte"}', jsonb_build_object('mode', 'place', 'lieu', tests.lieu('Gabès')));
select is(tests.carte_rendue('Sfax') || ' ' || tests.carte_rendue('Gabès'), '0 28000', 'l''écart est rendu à Gabès, pas à Sfax');
-- Rapportée au magasin de la vente.
select tests.rend('sfax2', 1, 68000, 'carte');
select is(tests.carte_rendue('Sfax') || ' ' || tests.carte_rendue('Gabès'), '68000 28000', 'rapportée sans rien dire du lieu : celui de la vente');
reset role;
select is((select (private.caisse_du_jour(tests.id('A'), null, (now() at time zone 'Africa/Tunis')::date) ->> 'carte_rendue')::bigint), 96000::bigint, 'en tout : 28 et 68');
select is((select count(*)::integer from public.commande_remboursements where boutique_id = tests.id('A') and mode = 'carte' and de_la_caisse), 0, 'aucune ne sort du tiroir');
select is((private.caisse_du_jour(tests.id('A'), tests.lieu('Gabès'), (now() at time zone 'Africa/Tunis')::date) ->> 'rendu')::bigint, 0::bigint, 'le tiroir de Gabès n''a rien rendu');

-- ---------------------------------------------------------------------
-- 3. Le numéro d'une commande, à qui peut la lire
-- ---------------------------------------------------------------------
select tests.cree_utilisateur('tarek');
-- Rania a un compte au 20 666 555 ; sa commande, à Sfax, est corrigée au 56 973 743.
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('rania'), tests.id('A'), 'Rania Sfar', '+21620666555');
update public.commandes set client_id = tests.id('rania'), contact_telephone = '+21656973743' where id = (select id from n where qui = 'sfax2');
create function tests.trouve() returns text language sql stable as $$
  select concat_ws(' / ', coalesce((select x ->> 'nom' || ' ' || (x ->> 'autre_telephone') from jsonb_array_elements(public.gestion_liste_clients(tests.id('A'), 'tous', '973') -> 'clients') x), 'personne'),
                          coalesce(public.gestion_client(tests.id('A'), '56973743') ->> 'nom', 'pas de fiche')) $$;
grant execute on function tests.trouve() to authenticated;
select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'confirmateur', tests.lieu('Gabès')::text);
select is(tests.trouve(), 'Rania Sfar +21656973743 / Rania Sfar', 'la direction la retrouve par le numéro de sa commande');
select is((select string_agg((x ->> 'nom') || ' ' || (x ->> 'telephone') || ' ' || (x ->> 'autre_telephone'), ', ') from jsonb_array_elements(public.gestion_chercher_client(tests.id('A'), '973 743')) x), 'Rania Sfar +21620666555 +21656973743', 'en faisant un devis, on lit les deux numéros');
select is((select x -> 'autre_telephone' from jsonb_array_elements(public.gestion_chercher_client(tests.id('A'), '20666555')) x), 'null'::jsonb, 'par le numéro de sa fiche : rien de plus à dire');
select tests.connecte('tarek');
select is(tests.trouve(), 'personne / pas de fiche', 'à Gabès, Tarek n''ouvre pas cette commande : il n''en lit pas le numéro');
select is(public.gestion_chercher_client(tests.id('A'), '973 743'), '[]'::jsonb, 'ni en faisant un devis');
select is((select count(*)::integer from jsonb_array_elements(public.gestion_liste_clients(tests.id('A'), 'tous', '20666555') -> 'clients')), 1, 'par le numéro de sa fiche, il la trouve, comme avant');
reset role;

select * from finish();
rollback;
