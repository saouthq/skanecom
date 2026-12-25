-- =====================================================================
-- 351 · Ce qu'une période de soldes a vendu : ce que les clients ont gardé
--       (alpha, Nadia N100 ; …_ventes_des_soldes). Une robe à 68, un pull à 76
--       une fois remisés ; un gilet hors des soldes.
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_numero text) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero returning numero $$;
create function tests.vend(p_qui text, p_article text, p_quantite integer, p_total bigint, p_ajust jsonb default '{}', p_mode text default 'comptoir') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-351-' || rpad(p_qui, 14, '0'), case when p_mode = 'comptoir' then 'magasin' else 'telephone' end, '{"nom": "Salma", "telephone": "20777666"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_article), 'quantite', p_quantite)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else '{"mode": "comptoir"}'::jsonb end, p_ajust, true, null, p_total) ->> 'numero') $$;
create function tests.lignes(p_qui text, p_quantite integer) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', p_quantite, 'remettre', true)) from public.commande_lignes l where l.commande_id = (select id from n where qui = p_qui) $$;
create function tests.rend(p_qui text, p_quantite integer, p_montant bigint, p_mode text) returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui), tests.lignes(p_qui, p_quantite), 'taille', null, p_montant, p_mode) $$;
create function tests.echange(p_qui text, p_sur text, p_contre text, p_encaisser bigint, p_rendre bigint, p_ecart jsonb default '{}') returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_echanger(tests.id('A'), tests.n(p_sur), 'cle-351-' || rpad(p_qui, 14, '0'), tests.lignes(p_sur, 1),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, '{"mode": "place"}', p_ecart, false, p_encaisser, p_rendre) ->> 'numero') $$;
-- Le test tient en une transaction : ses commandes y sont datées de son début, avant le lancement.
create function tests.maintenant() returns void language sql security definer as $$
  update public.commandes set created_at = clock_timestamp() where id in (select id from n) $$;
create function tests.bilan() returns text language plpgsql volatile as $$
begin
  perform tests.maintenant();
  return (select concat_ws(' ', s ->> 'vendues', s ->> 'ventes_millimes') from jsonb_array_elements(public.gestion_soldes(tests.id('A')) -> 'soldes') s);
end $$;

create function tests.code() returns text language sql stable as $$
  select concat_ws(' ', c ->> 'utilisations', c ->> 'ventes_millimes', c ->> 'remises_millimes') from jsonb_array_elements(public.gestion_codes_promo(tests.id('A')) -> 'codes') c where c ->> 'code' = 'HIVER10' $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.categories (id, boutique_id, slug, nom_fr, actif) values (tests.nouvel_id('hiver'), tests.id('A'), 'hiver-351', 'Hiver', true);
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p1'), tests.id('A'), tests.id('hiver'), 'robe-351', 'Robe', true), (tests.nouvel_id('p2'), tests.id('A'), tests.id('hiver'), 'pull-351', 'Pull', true),
  (tests.nouvel_id('p3'), tests.id('A'), null, 'gilet-351', 'Gilet', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('robe'), tests.id('A'), tests.id('p1'), 'ROB-351', '{}', 85000, 50), (tests.nouvel_id('pull'), tests.id('A'), tests.id('p2'), 'PUL-351', '{}', 95000, 50),
  (tests.nouvel_id('gilet'), tests.id('A'), tests.id('p3'), 'GIL-351', '{}', 65000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '0'), (tests.id('A'), 'livraison.mode_frais', '"fixe"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_lancer_soldes(tests.id('A'), 'Promotion d''hiver', tests.id('hiver'), 20);

select tests.vend('garde', 'robe', 1, 68000);
select is(tests.bilan(), '1 68000', 'une robe vendue');
select tests.vend('gilet', 'gilet', 1, 65000);
select is(tests.bilan(), '1 68000', 'un gilet hors des soldes n''y est pas');

-- Échangée contre plus cher : toujours une vente, celle d'origine.
select tests.vend('origine', 'robe', 1, 68000);
select tests.echange('echange', 'origine', 'pull', 8000, 0);
select is(tests.bilan(), '2 136000', 'une robe échangée contre un pull : deux ventes, pas trois');
-- L'échange de l'échange, la remplacée gratuitement.
select tests.vend('cassee', 'pull', 1, 76000);
select tests.echange('remplacee', 'cassee', 'pull', 0, 0);
select is(tests.bilan(), '3 212000', 'un pull cassé, remplacé gratuitement : une seule vente');

-- Rapportée et remboursée : plus vendue. Une sur deux : l'autre reste.
select tests.vend('deux', 'robe', 2, 136000);
select is(tests.bilan(), '5 348000', 'deux robes de plus');
select tests.rend('deux', 1, 68000, 'especes');
select is(tests.bilan(), '4 280000', 'l''une revient, remboursée : elle n''est plus vendue');
select tests.rend('deux', 1, 68000, 'avoir');
select is(tests.bilan(), '3 212000', 'l''autre aussi, contre un avoir');

-- Refusée à la livraison.
select tests.vend('colis', 'robe', 1, 68000, '{}', 'domicile');
select is(tests.bilan(), '4 280000', 'en route : comptée, comme avant');
select public.gestion_expedier(tests.id('A'), tests.n('colis'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), tests.n('colis'), 'expediee', 'client', 'Absente');
select is(tests.bilan(), '3 212000', 'refusée : pas vendue');

-- ---------------------------------------------------------------------
-- La même règle pour les ventes d'un code promo
-- ---------------------------------------------------------------------
select public.gestion_enregistrer_code(tests.id('A'), null, 'HIVER10', 'montant', 5000, null, null, null, null, false, null);
select tests.vend('code1', 'gilet', 1, 60000, '{"code": "HIVER10"}');
select tests.vend('code2', 'gilet', 1, 60000, '{"code": "HIVER10"}', 'domicile');
select is(tests.code(), '2 120000 10000', 'deux commandes avec le code');
select public.gestion_expedier(tests.id('A'), tests.n('code2'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), tests.n('code2'), 'expediee', 'client', 'Absente');
select is(tests.code(), '2 60000 5000', 'l''une refusée : utilisée, mais ni vendue ni remisée');
select tests.rend('code1', 1, 60000, 'especes');
select is(tests.code(), '2 0 0', 'l''autre remboursée : plus rien de vendu, ni de remisé (…_commandees_et_livrees)');

-- Et pour un pack.
reset role;
insert into public.lots (id, boutique_id, nom, prix_millimes) values (tests.nouvel_id('lot'), tests.id('A'), 'Pack hiver', 120000);
update public.commande_lignes set lot_id = tests.id('lot'), remise_lot_millimes = 3000 where commande_id in (select id from n where qui in ('garde', 'colis'));
select tests.connecte('proprio_a');
select is((select concat_ws(' ', l ->> 'commandes', l ->> 'remises_millimes') from jsonb_array_elements(public.gestion_lots(tests.id('A')) -> 'lots') l), '1 3000', 'un pack : le colis refusé ne compte pas');

select * from finish();
rollback;
