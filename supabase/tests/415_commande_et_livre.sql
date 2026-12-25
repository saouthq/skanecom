-- =====================================================================
-- 415 · Ce qu'une promotion a vendu : commandé, et livré ; et son prix
--       s'arrête à l'heure dite, à la caisse aussi
--       (…_commandees_et_livrees, …_prix_a_l_heure_dite ; alpha, Nadia N100, N111)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_numero text) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero returning numero $$;
create function tests.vend(p_qui text, p_article text, p_quantite integer, p_total bigint, p_ajust jsonb default '{}', p_mode text default 'comptoir') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-415-' || rpad(p_qui, 14, '0'), case when p_mode = 'comptoir' then 'magasin' else 'telephone' end, '{"nom": "Salma", "telephone": "20777666"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_article), 'quantite', p_quantite)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else '{"mode": "comptoir"}'::jsonb end, p_ajust, true, null, p_total) ->> 'numero') $$;
create function tests.lignes(p_qui text, p_quantite integer) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', p_quantite, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = p_qui) $$;
create function tests.rend(p_qui text, p_quantite integer, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), tests.lignes(p_qui, p_quantite), 'taille', null, p_montant, p_mode) $$;
create function tests.echange(p_qui text, p_sur text, p_contre text, p_encaisser bigint, p_rendre bigint, p_ecart jsonb default '{}') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_echanger(tests.id('A'), tests.n(p_sur), 'cle-415-' || rpad(p_qui, 14, '0'), tests.lignes(p_sur, 1),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, '{"mode": "place"}', p_ecart, false, p_encaisser, p_rendre) ->> 'numero') $$;
-- Le test tient en une transaction : ses commandes y sont datées de son début, avant le lancement.
create function tests.maintenant() returns void language sql security definer as $$
  update public.commandes set created_at = clock_timestamp() where id in (select id from n) $$;
-- « commandées montant | livrées montant »
create function tests.soldes() returns text language plpgsql volatile as $$
begin
  perform tests.maintenant();
  return (select concat_ws(' ', s ->> 'vendues', s ->> 'ventes_millimes', '|', s ->> 'livrees', s ->> 'livrees_millimes')
            from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s where s ->> 'nom' = 'Promotion d''hiver');
end $$;
create function tests.code() returns text language sql stable as $$
  select concat_ws(' ', c ->> 'utilisations', '|', c ->> 'commandees', c ->> 'ventes_millimes', c ->> 'remises_millimes', '|', c ->> 'livrees', c ->> 'encaisse_millimes')
    from jsonb_array_elements(public.gestion_codes_promo(tests.id('A')) -> 'codes') c where c ->> 'code' = 'HIVER10' $$;
create function tests.pack() returns text language sql stable as $$
  select concat_ws(' ', l ->> 'commandes', l ->> 'ventes_millimes', l ->> 'remises_millimes', '|', l ->> 'livrees', l ->> 'livrees_millimes')
    from jsonb_array_elements(public.gestion_lots(tests.id('A')) -> 'lots') l where l ->> 'nom' = 'Pack hiver' $$;
create function tests.part(p_qui text) returns numeric language sql stable security definer as $$ select round(private.part_gardee(tests.id('A'), (select id from n where qui = p_qui)), 4) $$;

-- Minuit vient de passer, la tâche pas encore.
create function tests.minuit(p_nom text) returns void language sql volatile security definer set search_path = '' as $$
  update public.soldes set lancees_le = now() - interval '1 day', fin = now() - interval '10 seconds' where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.relance(p_nom text) returns void language plpgsql volatile as $$
begin
  perform public.gestion_lancer_soldes(tests.id('A'), p_nom, tests.id('hiver'), 20, (now() at time zone 'Africa/Tunis')::date);
  perform tests.minuit(p_nom);
end $$;
create function tests.prix(p text) returns bigint language sql stable security definer as $$ select prix_millimes from public.variantes where id = tests.id(p) $$;
create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql; return 'accepté';
exception when others then get stacked diagnostics v = pg_exception_hint; return coalesce(nullif(v, ''), sqlerrm);
end $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.categories (id, boutique_id, slug, nom_fr, actif) values (tests.nouvel_id('hiver'), tests.id('A'), 'hiver-415', 'Hiver', true);
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p1'), tests.id('A'), tests.id('hiver'), 'robe-415', 'Robe', true), (tests.nouvel_id('p2'), tests.id('A'), tests.id('hiver'), 'pull-415', 'Pull', true),
  (tests.nouvel_id('p3'), tests.id('A'), null, 'gilet-415', 'Gilet', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('robe'), tests.id('A'), tests.id('p1'), 'ROB-415', '{}', 85000, 50), (tests.nouvel_id('pull'), tests.id('A'), tests.id('p2'), 'PUL-415', '{}', 95000, 50),
  (tests.nouvel_id('gilet'), tests.id('A'), tests.id('p3'), 'GIL-415', '{}', 65000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '0'), (tests.id('A'), 'livraison.mode_frais', '"fixe"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;


select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Promotion d''hiver', tests.id('hiver'), 20);

-- ---------------------------------------------------------------------
-- Les prix barrés : le compte de Nadia, à la main
-- ---------------------------------------------------------------------
select tests.vend('garde', 'robe', 1, 68000);
select is(tests.soldes(), '1 68000 | 1 68000', 'vendue au comptoir : commandée et livrée du même coup');
select tests.vend('colis1', 'pull', 1, 76000, '{}', 'domicile');
select is(tests.soldes(), '2 144000 | 1 68000', 'un colis à préparer : commandé, pas livré');
select public.gestion_expedier(tests.id('A'), tests.n('colis1'), 'confirmee', 'Aramex', null);
select is(tests.soldes(), '2 144000 | 1 68000', 'parti : toujours pas livré');
select public.gestion_livrer(tests.id('A'), tests.n('colis1'), 'expediee');
select is(tests.soldes(), '2 144000 | 2 144000', 'remis : livré');
select tests.vend('colis2', 'robe', 1, 68000, '{}', 'domicile');
select public.gestion_expedier(tests.id('A'), tests.n('colis2'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), tests.n('colis2'), 'expediee', 'client', 'Absente');
select is(tests.soldes(), '2 144000 | 2 144000', 'refusé : ni l''un ni l''autre');
select tests.echange('remplacee', 'colis1', 'pull', 0, 0);
select is(tests.soldes(), '2 144000 | 2 144000', 'la pièce offerte en remplacement ne vend rien');
select tests.rend('garde', 1, 68000, 'especes');
select is(tests.soldes(), '1 76000 | 1 76000', 'rendue et remboursée : plus livrée non plus');

-- ---------------------------------------------------------------------
-- Un code promo
-- ---------------------------------------------------------------------
select public.gestion_enregistrer_code(tests.id('A'), null, 'HIVER10', 'montant', 5000, null, null, null, null, false, null);
select tests.vend('code1', 'gilet', 2, 125000, '{"code": "HIVER10"}');
select tests.vend('code2', 'gilet', 1, 60000, '{"code": "HIVER10"}', 'domicile');
select is(tests.code(), '2 | 2 185000 10000 | 1 125000', 'deux commandes, une livrée : les deux chiffres');
select tests.rend('code1', 1, 62500, 'especes');
select is(tests.part('code1'), 0.5, 'il a gardé un gilet sur deux');
select is(tests.code(), '2 | 2 122500 7500 | 1 62500', 'un gilet rendu : sa part de la vente et de la remise s''en va, des deux côtés');
select tests.rend('code1', 1, 62500, 'especes');
select is(tests.code(), '2 | 1 60000 5000 | 0 0', 'tout rendu : la commande ne compte plus, le code a quand même servi deux fois');
select is((select concat_ws(' ', c ->> 'commandees', c ->> 'livrees', c ->> 'encaisse_millimes') from (select public.gestion_codes_promo(tests.id('A')) -> 'compteurs' as c) x), '1 0 0', 'la ligne du haut dit la même chose');

-- ---------------------------------------------------------------------
-- Un pack : ni les refus, ni les retours, ni les échanges
-- ---------------------------------------------------------------------
select tests.vend('pack1', 'gilet', 2, 130000);
select tests.vend('pack2', 'gilet', 1, 65000, '{}', 'domicile');
select tests.vend('pack3', 'gilet', 1, 65000, '{}', 'domicile');
reset role;
insert into public.lots (id, boutique_id, nom, prix_millimes) values (tests.nouvel_id('lot'), tests.id('A'), 'Pack hiver', 120000);
update public.commande_lignes set lot_id = tests.id('lot'), remise_lot_millimes = 3000 where commande_id in (select id from n where qui in ('pack1', 'pack2', 'pack3'));
select tests.connecte('proprio_a');
select is(tests.pack(), '3 260000 9000 | 1 130000', 'trois commandes du pack, une livrée');
select public.gestion_expedier(tests.id('A'), tests.n('pack3'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), tests.n('pack3'), 'expediee', 'client', 'Absente');
select is(tests.pack(), '2 195000 6000 | 1 130000', 'le colis refusé n''y est plus');
select tests.rend('pack1', 1, 65000, 'especes');
select is(tests.pack(), '2 130000 4500 | 1 65000', 'une pièce rendue : sa part s''en va');
select tests.echange('packe', 'pack1', 'gilet', 0, 0);
select is(tests.pack(), '2 130000 4500 | 1 65000', 'l''autre échangée : la vente reste, une seule fois');
select tests.rend('packe', 1, 65000, 'especes');
select is(tests.pack(), '1 65000 3000 | 0 0', 'l''échange rendu à son tour : il n''a plus rien du pack');

-- ---------------------------------------------------------------------
-- Minuit : la caisse, le téléphone, l'échange, l'ajout, au prix d'avant
-- ---------------------------------------------------------------------
select public.gestion_terminer_soldes(tests.id('A'), (select (s ->> 'id')::uuid from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s where s ->> 'nom' = 'Promotion d''hiver'));
select is(tests.prix('robe'), 85000::bigint, 'terminée à la main : le prix d''avant');

select tests.relance('Chiffrage');
select is(tests.prix('robe'), 68000::bigint, 'la tâche n''est pas passée : l''étiquette est encore au prix barré');
select is((public.gestion_chiffrer_saisie(tests.id('A'), null, jsonb_build_array(jsonb_build_object('variante_id', tests.id('robe'), 'quantite', 1)), '{"mode": "comptoir"}') ->> 'total_millimes')::bigint, 85000::bigint,
  'à la caisse après minuit : 85, plus 68');
select is(tests.prix('robe'), 85000::bigint, 'et le prix est rendu');
select ok((select (s ->> 'd_office')::boolean and s ->> 'dernier_jour' is not null from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s where s ->> 'nom' = 'Chiffrage'), 'terminée d''elle-même : l''écran a son dernier jour pour dire l''heure promise');

select tests.relance('Saisie');
select isnt(tests.indice($$ select tests.vend('minuit', 'robe', 1, 68000) $$), 'accepté', 'un total lu avant minuit est refusé après');
select lives_ok($$ select tests.vend('minuit', 'robe', 1, 85000) $$, 'au prix d''avant, la vente se fait');

select tests.relance('Échange');
select is((public.gestion_echanger(tests.id('A'), tests.n('minuit'), null, tests.lignes('minuit', 1), jsonb_build_array(jsonb_build_object('variante_id', tests.id('pull'), 'quantite', 1)), 'taille', null, '{"mode": "place"}') ->> 'a_encaisser_millimes')::bigint,
  10000::bigint, 'l''échange contre un pull : 95 moins 85, pas 76');

select tests.vend('ajout', 'gilet', 1, 65000, '{}', 'domicile');
select tests.relance('Ajout');
select is((select (public.gestion_modifier_commande(tests.id('A'), tests.n('ajout'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gilet'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('robe'), 'quantite', 1)), true) #>> '{total_millimes}')::bigint),
  150000::bigint, 'une robe ajoutée après minuit : 65 et 85');

-- Les ventes d'une opération s'arrêtent à son heure, pas à celle de la tâche.
reset role;
update public.soldes set lancees_le = now() - interval '3 hours', fin = now() - interval '2 hours', terminees_le = now() + interval '1 hour' where boutique_id = tests.id('A') and nom = 'Saisie';
select tests.connecte('proprio_a');
select is((select s ->> 'vendues' from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s where s ->> 'nom' = 'Saisie'), '0', 'vendue après la fin promise, avant le passage de la tâche : pas une vente de l''opération');

-- Une commande de la promotion, changée après : l'article ajouté au prix plein n'est pas une vente de la promotion.
reset role;
update public.soldes set lancees_le = now() - interval '3 days', fin = now() - interval '1 day', terminees_le = now() - interval '1 day' where boutique_id = tests.id('A') and nom = 'Échange';
select tests.connecte('proprio_a');
select tests.vend('suivie', 'pull', 1, 95000, '{}', 'domicile');
reset role;
update public.commandes set created_at = now() - interval '2 days' where id = (select id from n where qui = 'suivie');
update public.commande_lignes set created_at = now() - interval '2 days', prix_unitaire_millimes = 76000, total_ligne_millimes = 76000 where commande_id = (select id from n where qui = 'suivie');
update public.commandes set sous_total_millimes = 76000, total_millimes = 76000 where id = (select id from n where qui = 'suivie');
create function tests.apres() returns text language sql stable as $$
  select concat_ws(' ', s ->> 'vendues', s ->> 'ventes_millimes') from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s where s ->> 'nom' = 'Échange' $$;
grant execute on function tests.apres() to authenticated;
select tests.connecte('proprio_a');
select is(tests.apres(), '1 76000', 'un pull vendu pendant la promotion');
select public.gestion_modifier_commande(tests.id('A'), tests.n('suivie'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('pull'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('robe'), 'quantite', 1)), false, 161000);
select is(tests.apres(), '1 76000', 'une robe ajoutée le lendemain de la fin, à 85 : la promotion n''a toujours vendu que le pull');

-- La mécanique reste fermée.
select is((select count(*)::integer from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'private' and p.proname = 'part_gardee'
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), 0, 'la part gardée ne s''appelle pas de dehors');

select * from finish();
rollback;
