-- =====================================================================
-- 185 · Écrire à ses inscrits : le brouillon, l'envoi (quota, une lettre
--       par jour), la file par lots, le lien de désinscription de chaque
--       inscrit, l'arrêt, ce que le journal et la consommation en gardent.
-- =====================================================================
begin;
\ir outils.psql

select plan(38);

-- (une base locale peut déjà en avoir : on part de rien ; tout est défait à la fin)
delete from public.lettre_campagnes;
delete from public.lettre_abonnes where boutique_id in (tests.id('A'), tests.id('B'));
delete from plateforme.consommations where boutique_id = tests.id('A');
delete from plateforme.quotas_boutique where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- Le brouillon
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Les nouveautés', 'Bonjour, voici les nouveautés de la semaine.') $$,
  null, null, 'écrire la lettre : pas la confirmation');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_lettre_campagnes(tests.id('A')) $$, null, null, 'pas l''équipe d''une autre boutique');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Ok', 'Bonjour, voici les nouveautés de la semaine.') $$,
  'Le sujet%', 'un sujet de deux lettres est refusé');
select throws_like($$ select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Les nouveautés', 'Bonjour.') $$,
  'Écrivez votre lettre%', 'une lettre d''un mot est refusée');
select throws_like($$ select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Les nouveautés', 'Bonjour, voici les nouveautés de la semaine.', 'https://ailleurs.example/promo', 'Voir') $$,
  'Le bouton mène à une page de votre vitrine%', 'le bouton ne mène pas à un autre site');
select throws_like($$ select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Les nouveautés', 'Bonjour, voici les nouveautés de la semaine.', '//ailleurs.example', 'Voir') $$,
  'Le bouton mène à une page de votre vitrine%', 'ni par une adresse à deux barres');
create temp table lt on commit drop as
  select public.gestion_enregistrer_campagne(tests.id('A'), null, '  Les   nouveautés ',
    E'  Bonjour,\n\n\n\nvoici les nouveautés de la semaine.  ', '/categorie/nouveautes', null) as id;
grant select on lt to service_role;
reset role;
select is((select array[c.sujet, c.texte, c.lien, c.lien_libelle, c.statut] from public.lettre_campagnes c where c.id = (select id from lt)),
  array['Les nouveautés', E'Bonjour,\n\nvoici les nouveautés de la semaine.', '/categorie/nouveautes', 'Voir sur la boutique', 'brouillon'],
  'le brouillon est rangé : sujet, paragraphes, le bouton avec son texte par défaut');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_campagne(tests.id('A'), %L, 'Les nouveautés de décembre', 'Bonjour, voici les nouveautés de la semaine.') $$, (select id from lt)),
  'un brouillon se reprend');
select is((public.gestion_lettre_campagnes(tests.id('A')) -> 'campagnes' -> 0 ->> 'lien'), null, 'le bouton ôté, il n''y en a plus');

-- ---------------------------------------------------------------------
-- L'envoi : des inscrits, le quota du mois
-- ---------------------------------------------------------------------
select throws_like(format($$ select public.gestion_lancer_campagne(tests.id('A'), %L) $$, (select id from lt)),
  'Personne n''est encore inscrit%', 'sans inscrit, rien ne part');
reset role;
insert into public.lettre_abonnes (id, boutique_id, email, statut, consentement, inscrit_le)
select tests.nouvel_id('abonne_' || n), tests.id('A'), 'inscrit' || n || '@exemple.tn', 'inscrit', 'J''accepte de recevoir la lettre de la boutique.', now()
  from generate_series(1, 4) n;
insert into public.lettre_abonnes (boutique_id, email, statut, consentement, jeton_hash)
values (tests.id('A'), 'pasconfirme@exemple.tn', 'a_confirmer', 'J''accepte de recevoir la lettre de la boutique.', sha256('x'));
insert into plateforme.quotas_boutique (boutique_id, emails_mois) values (tests.id('A'), 3);
select tests.connecte('proprio_a');
select is((public.gestion_lettre_campagnes(tests.id('A')) ->> 'inscrits')::int, 4, 'quatre inscrits confirmés (celui qui n''a pas confirmé ne compte pas)');
select throws_like(format($$ select public.gestion_lancer_campagne(tests.id('A'), %L) $$, (select id from lt)),
  'Votre formule comprend 3 e-mails ce mois-ci%', 'au-delà du quota du mois : refusé, les chiffres dits');
reset role;
update plateforme.quotas_boutique set emails_mois = 500 where boutique_id = tests.id('A');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_lancer_campagne(tests.id('A'), %L) $$, (select id from lt)), null, null, 'envoyer : pas la confirmation');
select tests.connecte('proprio_a');
select is((public.gestion_lancer_campagne(tests.id('A'), (select id from lt)) ->> 'destinataires')::int, 4, 'le propriétaire envoie : quatre destinataires');
select throws_like(format($$ select public.gestion_enregistrer_campagne(tests.id('A'), %L, 'Trop tard', 'Bonjour, voici les nouveautés de la semaine.') $$, (select id from lt)),
  'Ce brouillon n''existe plus%', 'une lettre partie ne se réécrit plus');
create temp table lt2 on commit drop as
  select public.gestion_enregistrer_campagne(tests.id('A'), null, 'Une deuxième lettre', 'Bonjour, encore des nouvelles de la boutique.') as id;
grant select on lt2 to service_role;
select throws_like(format($$ select public.gestion_lancer_campagne(tests.id('A'), %L) $$, (select id from lt2)),
  'Une lettre par jour au plus%', 'une lettre par jour au plus');
reset role;
select is((select count(*)::int from public.lettre_envois e where e.campagne_id = (select id from lt) and e.statut = 'a_envoyer'), 4, 'la file porte un e-mail par inscrit');
select ok(exists (select 1 from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'lettre.envoyer'), 'le journal garde l''envoi');

-- ---------------------------------------------------------------------
-- La file : un lot, ses résultats
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select throws_ok($$ select public.lettre_file_prendre(10) $$, '42501', null, 'la file ne se lit pas depuis le backoffice');
select tests.service();
create temp table lot on commit drop as select public.lettre_file_prendre(2, tests.id('A')) as l;
grant select on lot to service_role;
select is((select jsonb_array_length(l) from lot), 2, 'un lot de deux e-mails dus');
select ok((select bool_and(x ->> 'jeton' ~ '^[0-9a-f]{64}$' and x ->> 'a' like 'inscrit%@exemple.tn' and x -> 'campagne' ->> 'sujet' = 'Les nouveautés de décembre')
             from lot, jsonb_array_elements(l) x), 'chacun avec l''adresse, la lettre, et son lien de désinscription');
select is((select jsonb_array_length(public.lettre_file_prendre(1, tests.id('B')))), 0, 'rien pour une boutique qui n''a rien envoyé');
-- Le premier part, le second est refusé (retenté plus tard).
select is(public.lettre_file_noter((select jsonb_build_array(
    jsonb_build_object('boutique', tests.id('A'), 'campagne', l -> 0 -> 'campagne' ->> 'id', 'abonne', l -> 0 ->> 'abonne', 'ok', true),
    jsonb_build_object('boutique', tests.id('A'), 'campagne', l -> 1 -> 'campagne' ->> 'id', 'abonne', l -> 1 ->> 'abonne', 'ok', false, 'raison', 'Boîte pleine')) from lot),
  'essai', 'Boutique A') - 'restants', '{"partis": 1, "refuses": 1}'::jsonb, 'un parti, un refusé');
reset role;
select is((select array[c.partis, c.echecs]::text from public.lettre_campagnes c where c.id = (select id from lt)), '{1,0}', 'la lettre compte un parti ; un refus n''est pas encore un échec');
select is((select (c.envoyes)::int from plateforme.consommations c where c.boutique_id = tests.id('A') and c.canal = 'email' and c.nature = 'lettre'), 1,
  'la consommation du mois compte l''e-mail parti, nature « lettre »');
select tests.service();
select is((select jsonb_array_length(public.lettre_file_prendre(10, tests.id('A')))), 2, 'le lot suivant : les deux jamais pris (le refusé attend dix minutes)');

-- Le lot entier refusé par le fournisseur : l'essai n'est pas compté.
select public.lettre_file_noter((select jsonb_agg(jsonb_build_object('boutique', tests.id('A'), 'campagne', e.campagne_id, 'abonne', e.abonne_id,
    'ok', false, 'raison', 'Resend : HTTP 503', 'lot', true)) from public.lettre_envois e
   where e.campagne_id = (select id from lt) and e.statut = 'a_envoyer' and e.essais = 1 and e.raison is null), 'resend', 'Boutique A');
reset role;
select is((select count(*)::int from public.lettre_envois e where e.campagne_id = (select id from lt) and e.statut = 'a_envoyer' and e.essais = 0 and e.raison = 'Resend : HTTP 503'), 2,
  'une panne du fournisseur ne brûle pas d''essai');

-- ---------------------------------------------------------------------
-- Se désinscrire par le lien d'une lettre
-- ---------------------------------------------------------------------
select is(public.lettre_desinscrire(tests.id('B'), (select l -> 0 ->> 'jeton' from lot)) ->> 'etat', 'inconnu', 'le lien d''une boutique ne vaut pas dans une autre');
select is(public.lettre_desinscrire(tests.id('A'), repeat('0', 64)) ->> 'etat', 'inconnu', 'un lien inventé ne désinscrit personne');
select is(public.lettre_desinscrire(tests.id('A'), (select l -> 1 ->> 'jeton' from lot)) ->> 'etat', 'desinscrit', 'le lien de la lettre désinscrit');
select is((select array[a.statut, coalesce(a.email, 'effacée')] from public.lettre_abonnes a where a.id = (select (l -> 1 ->> 'abonne')::uuid from lot)),
  array['desinscrit', 'effacée'], 'son adresse est effacée sur-le-champ');
select is(public.lettre_desinscrire(tests.id('A'), (select l -> 1 ->> 'jeton' from lot)) ->> 'etat', 'inconnu', 'le lien ne sert qu''une fois');

-- La suite de la file : le désinscrit en sort ; trois refus font un échec ; tout traité, la lettre est finie.
update public.lettre_envois set pris_le = null where campagne_id = (select id from lt);
select tests.service();
create temp table lot2 on commit drop as select public.lettre_file_prendre(10, tests.id('A')) as l;
grant select on lot2 to service_role;
select is((select jsonb_array_length(l) from lot2), 2, 'le désinscrit n''est plus dans la file');
select public.lettre_file_noter((select jsonb_agg(jsonb_build_object('boutique', tests.id('A'), 'campagne', x -> 'campagne' ->> 'id', 'abonne', x ->> 'abonne', 'ok', false, 'raison', 'Adresse refusée'))
  from lot2, jsonb_array_elements(l) x), 'essai', 'Boutique A');
reset role;
update public.lettre_envois set pris_le = null, essais = 2 where campagne_id = (select id from lt) and statut = 'a_envoyer';
select tests.service();
select public.lettre_file_noter((select jsonb_agg(jsonb_build_object('boutique', tests.id('A'), 'campagne', x -> 'campagne' ->> 'id', 'abonne', x ->> 'abonne', 'ok', false, 'raison', 'Adresse refusée'))
  from jsonb_array_elements(public.lettre_file_prendre(10, tests.id('A'))) x), 'essai', 'Boutique A');
reset role;
select is((select array[c.statut, c.partis::text, c.echecs::text, (c.finie_le is not null)::text] from public.lettre_campagnes c where c.id = (select id from lt)),
  array['envoyee', '1', '2', 'true'], 'au troisième refus : en échec ; plus rien à envoyer : la lettre est finie');

-- ---------------------------------------------------------------------
-- Arrêter un envoi en cours
-- ---------------------------------------------------------------------
update public.lettre_campagnes set lancee_le = now() - interval '2 days' where id = (select id from lt);
select tests.connecte('proprio_a');
select is((public.gestion_lancer_campagne(tests.id('A'), (select id from lt2)) ->> 'destinataires')::int, 3, 'le lendemain, la deuxième lettre part aux trois inscrits restants');
select is((public.gestion_lettre_etat(tests.id('A')) ->> 'envoi_en_cours'), 'true', 'le backoffice sait qu''une lettre s''envoie');
select is((public.gestion_arreter_campagne(tests.id('A'), (select id from lt2)) ->> 'retenus')::int, 3, 'arrêtée : les trois e-mails pas encore partis sont retenus');
reset role;
select is((select array[c.statut, (select count(*) from public.lettre_envois e where e.campagne_id = c.id)::text] from public.lettre_campagnes c where c.id = (select id from lt2)),
  array['arretee', '0'], 'la lettre est arrêtée, sa file vidée');

select * from finish();
rollback;
