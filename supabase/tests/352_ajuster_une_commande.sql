-- =====================================================================
-- 352 · « Je vous offre la livraison », sur une commande déjà passée
--       (alpha, Nadia N099 ; …_ajuster_une_commande). Une robe à 90 pendant
--       les soldes, 100 depuis ; la livraison à 8.
-- =====================================================================
begin;
\ir outils.psql

select plan(35);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.no(p_qui text, p_numero text) returns text language sql security definer as $$
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero returning numero $$;
create function tests.vend(p_qui text, p_total bigint, p_ajust jsonb default '{}', p_livraison jsonb default '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', p_confirmee boolean default true) returns text language sql volatile as $$
  select tests.no(p_qui, public.gestion_saisir_commande(tests.id('A'), 'cle-352-' || rpad(p_qui, 14, '0'), 'telephone', '{"nom": "Amira", "telephone": "20777666", "email": "amira@essai.tn"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('robe'), 'quantite', 1)), p_livraison, p_ajust, p_confirmee, null, p_total) ->> 'numero') $$;
-- Simulé (p_total null) ou enregistré. Rend « raison », ou « enregistrée sous-total frais remise total ».
create function tests.change(p_qui text, p_ajust jsonb, p_total bigint default null, p_quantite integer default 1, p_article text default 'robe') returns text language sql volatile as $$
  select case when (r ->> 'ok')::boolean then concat_ws(' ', case when (r ->> 'enregistree')::boolean then 'fait' when (r ->> 'total_change')::boolean then 'relire' else 'vu' end,
                                                        r ->> 'sous_total_millimes', r ->> 'frais_livraison_millimes', r ->> 'remise_millimes', r ->> 'total_millimes') else r ->> 'raison' end
    from (select public.gestion_modifier_commande(tests.id('A'), tests.n(p_qui), jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_article), 'quantite', p_quantite)), p_total is null, p_total, p_ajust) as r) x $$;
create function tests.etat(p_qui text) returns text language sql stable security definer as $$
  select concat_ws(' ', sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes) from public.commandes where id = (select id from n where qui = p_qui) $$;
create function tests.stock() returns integer language sql stable security definer as $$ select stock from public.variantes where id = tests.id('robe') $$;
create function tests.dit(p_qui text) returns text language sql stable security definer as $$
  select string_agg(commentaire, ' | ' order by created_at, id) from public.commande_evenements where commande_id = (select id from n where qui = p_qui) and statut_avant = statut_apres $$;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p1'), tests.id('A'), 'robe-352', 'Robe', true), (tests.nouvel_id('p2'), tests.id('A'), 'gilet-352', 'Gilet', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('robe'), tests.id('A'), tests.id('p1'), 'ROB-352', '{}', 90000, 50), (tests.nouvel_id('gilet'), tests.id('A'), tests.id('p2'), 'GIL-352', '{}', 15000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '8000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '250000'),
  (tests.id('A'), 'commande.courriels_client', 'true'), (tests.id('A'), 'retrait.adresse', '"1 rue"'), (tests.id('A'), 'retrait.ville', '"Sfax"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select tests.vend('amira', 98000);
select tests.vend('offerte', 80000, '{"remise_millimes": "10000", "livraison_offerte": true}');
reset role;
update public.variantes set prix_millimes = 100000 where id = tests.id('robe');

-- Ce que voit l'écran.
select tests.connecte('proprio_a');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('amira')) -> 'ajustements', '{"remise_millimes": 0, "livraison_offerte": false}'::jsonb, 'la direction voit la remise et la livraison, telles qu''elles sont');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('offerte')) -> 'ajustements', '{"remise_millimes": 10000, "livraison_offerte": true}'::jsonb, 'celles de la saisie aussi');
select tests.connecte('confirm_a');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('amira')) -> 'ajustements', 'null'::jsonb, 'qui confirme ne les règle pas');
select throws_ok($$ select tests.change('amira', '{"livraison_offerte": true}') $$, '42501', 'Seule la direction accorde une remise ou offre la livraison', 'et la base le refuse');
select throws_ok($$ select tests.change('amira', '{"remise_millimes": "0"}') $$, '42501', null, 'même une remise de zéro');
select is(tests.change('offerte', null, null, 2), 'vu 180000 0 10000 170000', 'il change les articles comme avant : la remise et la livraison offerte restent, la robe à son prix (…_prix_convenu)');

-- Nadia offre la livraison : rien d'autre ne bouge, pas même le prix de la robe, passée à 100.
select tests.connecte('proprio_a');
create temp table avant as select tests.stock() as stock;
select is(tests.change('amira', '{"livraison_offerte": true}'), 'vu 90000 0 0 90000', 'simulé : 90 au lieu de 98, la robe à son prix');
select is(tests.etat('amira'), '90000 8000 0 98000', 'simulé : rien n''est écrit');
select is(tests.change('amira', '{"livraison_offerte": true}', 98000), 'relire 90000 0 0 90000', 'enregistrer à un autre total que celui qu''on a vu : relire d''abord');
select is(tests.change('amira', '{"livraison_offerte": true}', 90000), 'fait 90000 0 0 90000', 'enregistré');
select is(tests.etat('amira'), '90000 0 0 90000', 'la commande le porte');
select is(tests.stock(), (select stock from avant), 'le stock n''a pas bougé');
select is(tests.dit('amira'), 'Prix changé : livraison 8,000 TND → livraison offerte', 'l''historique le dit');
reset role;
select results_eq($$ select detail ->> 'quoi', detail ->> 'apres', (detail ->> 'total_avant')::bigint, (detail ->> 'total_apres')::bigint from public.commande_evenements where commande_id = (select id from n where qui = 'amira') and detail is not null $$,
  $$ values ('prix', 'livraison offerte', 98000::bigint, 90000::bigint) $$, 'avec les deux totaux');
select ok(exists (select 1 from public.courriels_commandes where commande_id = (select id from n where qui = 'amira') and evenement = 'modifiee'), 'la cliente est prévenue, comme pour ses articles');
select is((select string_agg(concat_ws(' ', x ->> 'quoi', x ->> 'avant', x ->> 'apres', x ->> 'total_avant', x ->> 'total_apres'), ' | ') from public.commandes c, jsonb_array_elements(private.changements_pour_acheteur(c, false)) x where c.id = (select id from n where qui = 'amira')),
  'prix livraison 8,000 TND livraison offerte 98000 90000', 'et le lit sur sa commande');

-- La remise, seule, puis retirée ; la livraison de nouveau payante.
select tests.connecte('proprio_a');
select is(tests.change('amira', '{"remise_millimes": "10500"}', 79500), 'fait 90000 0 10500 79500', 'une remise de 10,500 ; la livraison reste offerte');
select is(tests.change('amira', '{"remise_millimes": "", "livraison_offerte": false}', 98000), 'fait 90000 8000 0 98000', 'champ vidé, case décochée : tout revient, au tarif de la boutique');
select is(split_part(tests.dit('amira'), ' | ', 3), 'Prix changé : livraison offerte, remise de 10,500 TND → livraison 8,000 TND, sans remise', 'dit d''un trait');
select is(tests.change('amira', '{"remise_millimes": "0", "livraison_offerte": false}', 98000), 'fait 90000 8000 0 98000', 'rien de changé : accepté');
select is(cardinality(string_to_array(tests.dit('amira'), ' | ')), 3, 'sans ligne de plus à l''historique');

-- Une remise impossible.
select is(tests.change('amira', '{"remise_millimes": "90001"}'), 'remise', 'plus que les articles : refusée');
select is(tests.change('amira', '{"remise_millimes": "-5000"}'), 'remise', 'négative : refusée');
select is(tests.change('amira', '{"remise_millimes": "dix"}'), 'remise', 'illisible : refusée');
select is(tests.change('amira', '{"remise_millimes": "15001"}', null, 1, 'gilet'), 'remise', 'plus que les nouveaux articles : refusée aussi');
select is(tests.change('amira', '{"remise_millimes": "90000", "livraison_offerte": true}'), 'vu 90000 0 90000 0', 'tout offert : possible');

-- Les articles et le prix, d'un geste : la robe de plus aussi au prix convenu (le prix du jour se choisit, test 410).
select is(tests.change('amira', '{"remise_millimes": "20000", "livraison_offerte": true}', 160000, 2), 'fait 180000 0 20000 160000', 'deux robes, 20 de remise, la livraison offerte');
select is(split_part(tests.dit('amira'), ' | ', 4), 'Modifiée : 1 × Robe ; livraison 8,000 TND, sans remise → 2 × Robe ; livraison offerte, remise de 20,000 TND', 'l''historique dit les deux');
select is(tests.stock(), (select stock - 1 from avant), 'une robe de plus sortie du stock');
select is(tests.change('amira', '{"remise_millimes": "20000", "livraison_offerte": true}', 250000, 3), 'fait 270000 0 20000 250000', 'encore une : la remise et la livraison gardées');
select is(split_part(tests.dit('amira'), ' | ', 5), 'Modifiée : 2 × Robe → 3 × Robe', 'et on ne les redit pas');
select is(tests.change('amira', '{"livraison_offerte": false}', null, 3), 'vu 270000 0 20000 250000', 'au-dessus du seuil, la boutique l''offre déjà : décocher n''y change rien');

-- À retirer au magasin : pas de livraison à offrir, la remise oui. Partie : plus rien.
select tests.vend('retrait', 100000, '{}', '{"mode": "retrait"}');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('retrait')) -> 'ajustements', '{"remise_millimes": 0, "livraison_offerte": null}'::jsonb, 'au retrait : pas de livraison à offrir');
select is(tests.change('retrait', '{"remise_millimes": "5000", "livraison_offerte": false}', 95000), 'fait 100000 0 5000 95000', 'la remise, elle, s''accorde');
select public.gestion_expedier(tests.id('A'), tests.n('offerte'), 'confirmee', 'Aramex', null);
select is(tests.change('offerte', '{"livraison_offerte": false}'), 'partie', 'partie : le prix ne bouge plus');

select * from finish();
rollback;
