-- =====================================================================
-- 390 · Un inventaire garde ce qui a été compté, même juste, et la feuille
--       d'inventaire le rend au comptable (alpha, Mourad N091 ; …_comptages)
-- =====================================================================
begin;
\ir outils.psql

select plan(42);

insert into public.produits (id, boutique_id, slug, nom_fr) values ('00000000-0000-4000-8000-0000003900a1', tests.id('A'), 'peinture-390', 'Peinture blanche');
insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position) values (tests.id('A'), '00000000-0000-4000-8000-0000003900a1', 'pot', 'Pot', 0);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, position) values
  ('00000000-0000-4000-8000-0000003900b1', tests.id('A'), '00000000-0000-4000-8000-0000003900a1', 'P390-1', '{"pot":"1 L"}', 25000, 0),
  ('00000000-0000-4000-8000-0000003900b2', tests.id('A'), '00000000-0000-4000-8000-0000003900a1', 'P390-5', '{"pot":"5 L"}', 90000, 1);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), '00000000-0000-4000-8000-0000003900b1', 14500);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.cree_utilisateur('compta_390');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_390'), 'comptable');

create function pg_temp.ligne(p_sku text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_inventaire_liste(tests.id('A'))) x where x ->> 'sku' = p_sku;
$$;
create function pg_temp.feuille(p_sku text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_feuille_inventaire(tests.id('A')) -> 'lignes') x where x ->> 'reference' = p_sku;
$$;

-- Avant tout comptage
select tests.connecte('proprio_a');
select is(pg_temp.ligne('P390-1') -> 'compte_le', null, 'jamais comptée : la ligne ne dit rien');
select is(public.gestion_dernier_comptage(tests.id('A')), null, 'aucun comptage');
select is(public.gestion_feuille_inventaire(tests.id('A')) -> 'lignes', '[]'::jsonb, 'une feuille vide');

-- Un écart, puis un compte juste : les deux restent.
select public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003900b1":"75"}', 'Fin de mois');
select tests.connecte('prepa_a');
select public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003900b2":"0"}');
select is((public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003900b1":"75"}') ->> 'confirmes'), '1', 'compté juste');
reset role;
select is((select count(*)::int from public.comptages where boutique_id = tests.id('A')), 3, 'trois comptages gardés, les justes aussi');
select is((select string_agg(c.compte || '/' || c.attendu || '/' || c.corrige, ' ' order by c.compte_le) from public.comptages c where c.variante_id = '00000000-0000-4000-8000-0000003900b1'),
  '75/0/75 75/75/0', 'compté, attendu, corrigé');
select is((select string_agg(coalesce(c.note, '-'), ' ' order by c.compte_le) from public.comptages c where c.variante_id = '00000000-0000-4000-8000-0000003900b1'), 'Fin de mois -', 'la note, quand il y en a une');
select is((select c.achat_millimes from public.comptages c where c.variante_id = '00000000-0000-4000-8000-0000003900b1' limit 1), 14500::bigint, 'au prix d''achat de ce jour-là');

-- La liste dit qui a compté, et quand ; l'autre le voit.
select tests.connecte('proprio_a');
select is(pg_temp.ligne('P390-1') ->> 'compte', '75', 'la ligne dit le dernier compte');
select ok(pg_temp.ligne('P390-1') ->> 'compte_par' like 'prepa_a%', 'et qui l''a compté');
select ok((pg_temp.ligne('P390-1') ->> 'compte_le')::timestamptz > now() - interval '1 minute', 'et quand');
select is(public.gestion_dernier_comptage(tests.id('A')), (pg_temp.ligne('P390-1') ->> 'compte_le')::timestamptz, 'le dernier comptage se demande d''un mot');

-- Vendue pendant qu'on comptait : le compte refusé ne s'écrit pas (N081).
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000003900b1', 'perte', 1, 'cassé pendant le comptage');
select is(public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003900b1":"73"}', null, '{"00000000-0000-4000-8000-0000003900b1":75}') -> 'a_recompter',
  '["Peinture blanche 1 L"]'::jsonb, 'le stock a bougé : à recompter');
select is(pg_temp.ligne('P390-1') ->> 'compte', '75', 'et rien n''est écrit');
-- Recompté : 73 pour 74 attendus.
select public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003900b1":"73"}', null, '{"00000000-0000-4000-8000-0000003900b1":74}');

-- Compté sur la fiche d'un article : c'est un comptage aussi, une seule fois.
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000003900b2', 'inventaire', 4);
reset role;
select is((select count(*)::int from public.comptages where variante_id = '00000000-0000-4000-8000-0000003900b2'), 2, 'le compte de la fiche est gardé');

-- La feuille : le dernier compte ; l'écart de tous les comptages du jour ; attendu + écart = compté.
select tests.connecte('proprio_a');
select is(pg_temp.feuille('P390-1') ->> 'compte', '73', 'la direction lit la feuille : 73 comptés');
select is(pg_temp.feuille('P390-1') ->> 'ecart', '74', 'l''écart additionne ce qui a été corrigé : +75, puis −1');
select is(pg_temp.feuille('P390-1') ->> 'attendu', '-1', 'attendu et écart font toujours le compte');
select is(pg_temp.feuille('P390-1') ->> 'valeur_achat', (73 * 14500)::text, 'la valeur, au prix d''achat, au millime');
select is(pg_temp.feuille('P390-1') ->> 'valeur_ecart', (74 * 14500)::text, 'celle de l''écart');
select is(pg_temp.feuille('P390-5') -> 'achat', 'null'::jsonb, 'sans prix d''achat : pas de valeur inventée');
select is(pg_temp.feuille('P390-5') -> 'valeur_achat', 'null'::jsonb, '(ni à zéro)');
select is(public.gestion_feuille_inventaire(tests.id('A')) #>> '{jours,0,versions}', '2', 'le jour, et combien de versions');
select is(jsonb_array_length(public.gestion_export_inventaire(tests.id('A'), (now() at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date)), 2, 'le tableur porte les mêmes lignes');
select throws_ok($$ select public.gestion_feuille_inventaire(tests.id('A'), '2026-02-02', '2026-02-01') $$, '23514', null, 'un premier jour après le dernier : refusé');

-- La comptabilité : les pièces et leur prix de vente ; le prix d'achat, si la boutique le lui ouvre (N084).
select tests.connecte('compta_390');
select is(pg_temp.feuille('P390-1') ->> 'compte', '73', 'la comptabilité lit la feuille');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.feuille('P390-1')) k where k ~ 'achat' or k = 'prix_du_jour'), null, 'sans aucun prix d''achat');
select is(pg_temp.feuille('P390-1') ->> 'valeur_ecart', (74 * 25000)::text, 'l''écart y vaut son prix de vente');
select is(public.gestion_feuille_inventaire(tests.id('A')) - '{jours,lignes,lieux,lieu,du,au}'::text[], '{"achats":false,"achats_reserves":true}'::jsonb, 'et l''écran sait qu''ils sont réservés');
select is((select count(*)::int from jsonb_array_elements(public.gestion_export_inventaire(tests.id('A'), (now() at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date)) x where x ? 'achat' or x ? 'valeur_achat'),
  0, 'le tableur ne les donne pas non plus');
reset role;
insert into plateforme.reglages_catalogue (cle, type_valeur, defaut, groupe, public, libelle_fr) values ('equipe.comptable_achats', 'booleen', 'false', 'commande', false, 'La comptabilité voit les prix d''achat') on conflict (cle) do nothing;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.comptable_achats', 'true');
select tests.connecte('compta_390');
select is(pg_temp.feuille('P390-1') ->> 'valeur_achat', (73 * 14500)::text, 'la boutique les lui ouvre : la valeur au prix d''achat');

-- Le prix d'achat change en mars : la feuille de février ne bouge pas. Un prix ajouté après coup, lui, se dit.
reset role;
update public.couts_variantes set prix_achat_millimes = 20000 where variante_id = '00000000-0000-4000-8000-0000003900b1';
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), '00000000-0000-4000-8000-0000003900b2', 60000);
select tests.connecte('proprio_a');
select is(pg_temp.feuille('P390-1') ->> 'achat', '14500', 'la feuille garde le prix du jour du comptage');
select is(pg_temp.feuille('P390-5') ->> 'prix_du_jour', 'true', 'un prix écrit après : celui d''aujourd''hui, et c''est dit');

-- Par lieu
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
create temp table depot on commit drop as select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Dépôt';
select public.gestion_inventaire_lieu(tests.id('A'), (select id from depot), '{"00000000-0000-4000-8000-0000003900b2":"2"}');
select public.gestion_inventaire_lieu(tests.id('A'), (select id from depot), '{"00000000-0000-4000-8000-0000003900b2":"2"}');
select is((select x ->> 'compte' from jsonb_array_elements(public.gestion_inventaire_liste_lieu(tests.id('A'), (select id from depot))) x where x ->> 'sku' = 'P390-5'), '2', 'au dépôt, son compte à lui');
select is((select x ->> 'ecart' from jsonb_array_elements(public.gestion_feuille_inventaire(tests.id('A'), p_lieu => (select id from depot)) -> 'lignes') x), '2', 'la feuille d''un lieu ne dit que ce lieu');
select ok(public.gestion_dernier_comptage(tests.id('A'), (select id from depot)) is not null, 'le dernier comptage du dépôt');
select throws_ok(format($$ select public.gestion_inventaire_lieu(tests.id('A'), %L, '{"00000000-0000-4000-8000-0000003909ff":"2"}') $$, (select id from depot)), 'P0002', null, 'une version inconnue : un refus clair');

-- Deux magasins fermés, comptés à zéro puis retirés : leurs comptages gardent leur nom, sans se mêler ni passer pour ceux de la boutique.
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Kiosque');
create temp table kiosque on commit drop as select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Kiosque';
select public.gestion_inventaire_lieu(tests.id('A'), (select id from kiosque), '{"00000000-0000-4000-8000-0000003900b2":"3"}');
select public.gestion_inventaire_lieu(tests.id('A'), (select id from kiosque), '{"00000000-0000-4000-8000-0000003900b2":"0"}');
select public.gestion_inventaire_lieu(tests.id('A'), (select id from depot), '{"00000000-0000-4000-8000-0000003900b2":"0"}');
select public.gestion_retirer_lieu(tests.id('A'), (select id from kiosque));
select public.gestion_retirer_lieu(tests.id('A'), (select id from depot));
select is((select string_agg(coalesce(x ->> 'lieu', 'boutique') || ' ' || (x ->> 'compte') || '/' || (x ->> 'attendu'), ', ' order by x ->> 'lieu' nulls first)
             from jsonb_array_elements(public.gestion_feuille_inventaire(tests.id('A')) -> 'lignes') x where x ->> 'reference' = 'P390-5'),
  'boutique 4/0, Dépôt 0/0, Kiosque 0/0', 'un lieu retiré garde ses lignes à lui');
select is(pg_temp.ligne('P390-5') ->> 'compte', '4', 'la liste de toute la boutique ne prend pas leur compte');
select is(public.gestion_dernier_comptage(tests.id('A')), (pg_temp.ligne('P390-5') ->> 'compte_le')::timestamptz, 'ni leur heure');

-- Les droits
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_feuille_inventaire(tests.id('A')) $$, '42501', null, 'la préparation compte, elle ne lit pas les prix d''achat');
select tests.connecte('proprio_a');
select is((select count(*) from public.comptages), 0::bigint, 'la table ne se lit pas en direct');

select * from finish();
rollback;
