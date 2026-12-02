-- =====================================================================
-- 184 · Ce que voit la préparation : un réglage (éteint) qui lui ferme la
--       liste des clients et les devis, sans rien ôter au reste de l'équipe.
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

-- Éteint (par défaut) : la préparation lit les clients et les devis, comme avant.
select tests.connecte('prepa_a');
select lives_ok($$ select public.gestion_liste_clients(tests.id('A')) $$, 'par défaut, la préparation ouvre la liste des clients');
select lives_ok($$ select public.gestion_liste_devis(tests.id('A')) $$, 'et les devis');
select is(public.gestion_acces_etat(tests.id('A')) ->> 'fichier_clients', 'true', 'le menu le lui montre');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.preparation_restreinte', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

-- Allumé : la base refuse, écran par écran.
select tests.connecte('prepa_a');
select throws_like($$ select public.gestion_liste_clients(tests.id('A')) $$, '%pas ouverts au rôle Préparation%', 'allumé : plus de liste des clients');
select throws_like($$ select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) $$, '%pas ouverts au rôle Préparation%', 'ni de fiche client');
select throws_like($$ select public.gestion_fidelite_client(tests.id('A'), tests.id('fiche_client_a')) $$, '%pas ouverts au rôle Préparation%', 'ni sa fidélité');
select throws_like($$ select public.gestion_comptes_pro(tests.id('A')) $$, '%pas ouverts au rôle Préparation%', 'ni les comptes professionnels');
select throws_like($$ select public.gestion_liste_devis(tests.id('A')) $$, '%pas ouverts au rôle Préparation%', 'ni les devis');
select is(public.gestion_acces_etat(tests.id('A')) ->> 'fichier_clients', 'false', 'le menu ne les lui montre plus');
select lives_ok($$ select public.gestion_liste_commandes(tests.id('A'), 'toutes', null, 5, 0) $$, 'il garde les commandes à préparer');

-- Le reste de l'équipe n'est pas touché.
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_liste_clients(tests.id('A')) $$, 'la confirmation lit toujours les clients');
select tests.connecte('proprio_a');
select is((public.gestion_coquille(tests.id('A')) -> 'gestion_acces_etat' ->> 'fichier_clients'), 'true', 'le propriétaire aussi (lu par la coquille)');

select * from finish();
rollback;
