-- =====================================================================
-- 259 · Une demande de compte pro ou de devis prévient l'équipe, et
--       « vu à » suit l'activité (…_equipe_prevenue)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

insert into public.clients (id, boutique_id, nom, telephone) values
  ('00000000-0000-4000-8000-0000002590a1', tests.id('A'), 'Walid Hamdi', '+21698330412');
create function tests.file() returns jsonb language sql security definer set search_path = '' as $$
  select public.courriels_equipe_file(tests.id('A'), 10)
$$;
create function tests.reveille() returns void language sql security definer set search_path = '' as $$
  update public.courriels_equipe set prochain_essai = now() where boutique_id = tests.id('A')
$$;

-- ---------------------------------------------------------------------
-- Le réglage : éteint, rien ; allumé, une demande, un e-mail
-- ---------------------------------------------------------------------
insert into public.comptes_pro (id, boutique_id, client_id, raison_sociale) values
  ('00000000-0000-4000-8000-0000002590b1', tests.id('A'), '00000000-0000-4000-8000-0000002590a1', 'Bâtiplus SARL');
select is(tests.file(), '[]'::jsonb, 'commande.courriel_equipe coupé : la demande attend dans le backoffice, aucun e-mail');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.comptes_pro set statut = 'refuse', decide_le = now(), motif = 'Papiers' where id = '00000000-0000-4000-8000-0000002590b1';
select is(tests.file(), '[]'::jsonb, 'un refus de la boutique ne la prévient pas elle-même');
update public.comptes_pro set statut = 'demande', matricule_fiscal = '1234567A/M/000', metier = 'Entreprise générale' where id = '00000000-0000-4000-8000-0000002590b1';
update public.comptes_pro set message = 'Compte à 30 jours ?' where id = '00000000-0000-4000-8000-0000002590b1';
select is((select count(*)::int from public.courriels_equipe where boutique_id = tests.id('A')), 1, 'redemandé après un refus : un e-mail ; complété ensuite : toujours un seul');
create temp table f1 on commit drop as select tests.file() as j;
select is((select j -> 0 ->> 'genre' from f1), 'compte_pro', 'une demande de compte pro');
select is((select (j -> 0 -> 'demande') - 'client_id' from f1),
  '{"nom": "Bâtiplus SARL", "contact": "Walid Hamdi", "telephone": "+21698330412", "metier": "Entreprise générale", "matricule": "1234567A/M/000", "message": "Compte à 30 jours ?"}'::jsonb,
  'avec de quoi rappeler, relu au moment d''écrire');
select is((select array_agg(x order by x) from f1, jsonb_array_elements_text(j -> 0 -> 'a') x), array['multi@tests.skanecom.local', 'proprio_a@tests.skanecom.local'],
  'au propriétaire et à l''administrateur, pas au préparateur');
select is(tests.file(), '[]'::jsonb, 'pris : il ne repart pas dans la minute');

-- ---------------------------------------------------------------------
-- Le devis
-- ---------------------------------------------------------------------
insert into public.devis (id, boutique_id, rang, numero, client_id, message) values
  ('00000000-0000-4000-8000-0000002590c1', tests.id('A'), 1, 'DEV-259', '00000000-0000-4000-8000-0000002590a1', 'Chantier de Gabès');
insert into public.devis_lignes (boutique_id, devis_id, variante_id, position, quantite, produit_nom, variante_libelle, prix_catalogue_millimes) values
  (tests.id('A'), '00000000-0000-4000-8000-0000002590c1', tests.id('variante_a'), 0, 60, 'Gaine ICTA 25 mm', 'Couronne 100 m', 62000);
create temp table f2 on commit drop as select tests.file() as j;
select is((select j -> 0 ->> 'genre' from f2), 'devis', 'une demande de devis');
select is((select j -> 0 -> 'demande' ->> 'numero' from f2), 'DEV-259', 'son numéro');
select is((select j -> 0 -> 'demande' ->> 'nom' from f2), 'Bâtiplus SARL', 'au nom de la société quand elle en a une');
select is((select j -> 0 -> 'demande' -> 'lignes' -> 0 ->> 'quantite' from f2), '60', 'et ce qui est demandé');

-- ---------------------------------------------------------------------
-- Parti, manqué, sans objet
-- ---------------------------------------------------------------------
select public.courriels_equipe_noter((select (j -> 0 ->> 'id')::bigint from f1), true);
select is((select etat from public.courriels_equipe where genre = 'compte_pro' and boutique_id = tests.id('A')), 'fait', 'parti : noté');
select public.courriels_equipe_noter((select (j -> 0 ->> 'id')::bigint from f2), false, 'boîte pleine');
select is((select etat || ' : ' || erreur from public.courriels_equipe where genre = 'devis' and boutique_id = tests.id('A')), 'a_envoyer : boîte pleine', 'manqué : il sera retenté');
update public.courriels_equipe set essais = 5 where genre = 'devis' and boutique_id = tests.id('A');
select public.courriels_equipe_noter((select (j -> 0 ->> 'id')::bigint from f2), false, 'boîte pleine');
select is((select etat from public.courriels_equipe where genre = 'devis' and boutique_id = tests.id('A')), 'refuse', 'cinq fois manqué : on n''insiste plus');
insert into public.devis (id, boutique_id, rang, numero, client_id) values
  ('00000000-0000-4000-8000-0000002590c2', tests.id('A'), 2, 'DEV-260', '00000000-0000-4000-8000-0000002590a1');
update public.devis set statut = 'annule', clos_le = now() where id = '00000000-0000-4000-8000-0000002590c2';
select is(tests.file(), '[]'::jsonb, 'annulé avant que l''e-mail parte : rien à dire');
select is((select etat from public.courriels_equipe where cible = '00000000-0000-4000-8000-0000002590c2'), 'sans_objet', 'et c''est noté');

select tests.connecte('proprio_a');
select throws_ok($$ select public.courriels_equipe_file(null, 10) $$, '42501', null, 'la file n''est qu''au serveur');
select throws_ok($$ select public.courriels_equipe_noter(1, true) $$, '42501', null, 'la noter aussi');
select is_empty($$ select * from public.courriels_equipe $$, 'et la table paraît vide, même au propriétaire');

-- ---------------------------------------------------------------------
-- « Vu à »
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select lives_ok($$ select public.gestion_vu(tests.id('A')) $$, 'le préparateur ouvre une page');
select throws_ok($$ select public.gestion_equipe_vus(tests.id('A')) $$, null, null, 'il ne lit pas l''activité des autres');
select tests.connecte('inconnu');
select public.gestion_vu(tests.id('A'));
select tests.connecte('proprio_a');
select is((select array_agg(k) from jsonb_object_keys(public.gestion_equipe_vus(tests.id('A'))) k), array[tests.id('prepa_a')::text], 'le propriétaire voit le préparateur ; qui n''est pas de l''équipe n''est pas noté');
reset role;
update plateforme.membres_vus set vu_le = now() - interval '10 minutes' where boutique_id = tests.id('A');
select tests.connecte('prepa_a');
select public.gestion_vu(tests.id('A'));
reset role;
select is((select vu_le from plateforme.membres_vus where boutique_id = tests.id('A')), now(), 'dix minutes plus tard, l''heure suit');
update plateforme.membres_vus set vu_le = now() - interval '20 seconds' where boutique_id = tests.id('A');
select tests.connecte('prepa_a');
select public.gestion_vu(tests.id('A'));
reset role;
select is((select vu_le from plateforme.membres_vus where boutique_id = tests.id('A')), now() - interval '20 seconds', 'dans la même minute : pas d''écriture de plus');
update plateforme.membres set actif = false where boutique_id = tests.id('A') and user_id = tests.id('prepa_a');
update plateforme.membres_vus set vu_le = now() - interval '10 minutes' where boutique_id = tests.id('A');
select tests.connecte('prepa_a');
select public.gestion_vu(tests.id('A'));
reset role;
select is((select vu_le from plateforme.membres_vus where boutique_id = tests.id('A')), now() - interval '10 minutes', 'son accès retiré : plus rien n''est noté');
select tests.anonyme();
select throws_ok($$ select public.gestion_vu(tests.id('A')) $$, '42501', null, 'un visiteur ne note rien');
select throws_ok($$ select public.gestion_equipe_vus(tests.id('A')) $$, '42501', null, 'et ne lit rien');

select * from finish();
rollback;
