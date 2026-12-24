-- =====================================================================
-- 242 · Le site public de SkanEcom (…_site_public) : les démonstrations
--       que la console y met, ce que la page lit, la demande qui devient
--       un prospect
-- =====================================================================
begin;
\ir outils.psql

select plan(33);

reset role;
update plateforme.boutiques set demonstration = true, statut = 'active' where id = tests.id('A');
update plateforme.boutiques set demonstration = false where id = tests.id('B');
delete from plateforme.prospects;
delete from private.demandes_site;

-- ---------------------------------------------------------------------
-- La console met une démonstration sur le site
-- ---------------------------------------------------------------------
select is((select sur_le_site from plateforme.boutiques where id = tests.id('A')), false,
  'une démonstration n''est pas sur le site par défaut (réglage éteint)');

select tests.anonyme();
select throws_ok(format($$ select public.console_montrer_sur_le_site(%L, %L, true) $$, tests.id('admin_plateforme'), tests.id('A')),
  '42501', null, 'un visiteur n''appelle pas la fonction');
reset role; select tests.service();
select throws_ok(format($$ select public.console_montrer_sur_le_site(%L, %L, true) $$, tests.id('proprio_a'), tests.id('A')),
  '42501', null, 'un propriétaire de boutique ne met rien sur le site de SkanEcom');
select throws_ok(format($$ select public.console_montrer_sur_le_site(%L, %L, true) $$, tests.id('admin_plateforme'), tests.id('B')),
  '23514', null, 'une boutique cliente ne se montre pas sur le site');
select throws_ok(format($$ select public.console_montrer_sur_le_site(%L, gen_random_uuid(), true) $$, tests.id('admin_plateforme')),
  'P0002', null, 'une boutique inconnue est refusée');

select public.console_montrer_sur_le_site(tests.id('admin_plateforme'), tests.id('A'), true);
select is(public.console_sur_le_site(tests.id('admin_plateforme'), tests.id('A')), true, 'l''administrateur la met sur le site');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'boutique.sur_le_site'), 1,
  'le geste est au journal');

-- ---------------------------------------------------------------------
-- Ce que la page lit
-- ---------------------------------------------------------------------
select tests.anonyme();
select throws_ok($$ select public.site_contenu() $$, '42501', null, 'un visiteur ne lit pas la base : le serveur seul');
reset role; select tests.service();
select is((select count(*)::int from jsonb_array_elements(public.site_contenu()->'demonstrations') d where d->>'slug' = (select slug from plateforme.boutiques where id = tests.id('A'))),
  (select count(*)::int from plateforme.domaines where boutique_id = tests.id('A') and principal),
  'la démonstration mise sur le site y paraît (avec son domaine principal)');
select is((select count(*)::int from jsonb_array_elements(public.site_contenu()->'demonstrations') d where d->>'slug' = (select slug from plateforme.boutiques where id = tests.id('B'))),
  0, 'une boutique cliente n''y paraît jamais');
-- Le comparatif parle au commerçant (…_comparatif_en_clair) : « au tunnel » est un mot à nous, et la facture est partout.
select is((select count(*)::int from jsonb_array_elements(public.site_contenu()->'droits') d where d::text ~* 'tunnel'), 0, 'aucune fonction ne se dit avec « tunnel »');
select ok((select d->>'description' like '%dans toutes les formules.' from jsonb_array_elements(public.site_contenu()->'droits') d where d->>'code' = 'commande.facture_societe'),
  'la facture de société demandée en ligne : la facture, elle, est dans toutes les formules');

-- Son apparence (…_site_habille) : ce que sa vitrine publie déjà, trois photos au plus, rien d'autre du thème.
reset role;
update public.themes set polices = '{"titres": "dm-sans", "texte": "dm-sans"}',
  textes = '{"seo_titre_fr": "Une — valises, à Tunis", "resume_fr": "Des valises.", "politique_retour_fr": "Sept jours."}',
  sections = '[{"type": "hero", "image": {"chemin": "essai-a/1-1000.webp", "chemin_portrait": "essai-a/1p-800.webp"}, "textes": {"image_alt_fr": "Une valise"}}, {"type": "selection"},
               {"type": "editorial", "image": {"chemin": "essai-a/2-1000.webp"}}, {"type": "editorial", "image": {"chemin": "essai-a/3-1000.webp"}}, {"type": "editorial", "image": {"chemin": "essai-a/4-1000.webp"}}]'
 where boutique_id = tests.id('A');
select is(private.apparence_demonstration(tests.id('A')) -> 'photos',
  '[{"chemin": "essai-a/1-1000.webp", "portrait": "essai-a/1p-800.webp", "alt": "Une valise"}, {"chemin": "essai-a/2-1000.webp"}, {"chemin": "essai-a/3-1000.webp"}]'::jsonb,
  'ses trois premières photos d''accueil, dans l''ordre');
select is(private.apparence_demonstration(tests.id('A')) - 'photos' - 'code',
  '{"polices": {"titres": "dm-sans", "texte": "dm-sans"}, "textes": {"seo_titre_fr": "Une — valises, à Tunis", "resume_fr": "Des valises."}}'::jsonb,
  'sa lettre, son titre et son résumé : rien d''autre du thème');
select is(private.apparence_demonstration(gen_random_uuid()), null, 'une boutique inconnue : rien');
select tests.anonyme();
select throws_ok($$ select private.apparence_demonstration(tests.id('A')) $$, '42501', null, 'un visiteur n''appelle pas la fonction');
reset role;
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.service();
select is((select count(*)::int from jsonb_array_elements(public.site_contenu()->'demonstrations') d where d->>'slug' = (select slug from plateforme.boutiques where id = tests.id('A'))),
  0, 'une démonstration fermée ou suspendue n''y paraît plus');
reset role;
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select tests.service();
select is(jsonb_array_length(public.site_contenu()->'formules'), (select count(*)::int from plateforme.formules), 'chaque formule');
select ok((select bool_and((f->'prix_mensuel_millimes') = 'null'::jsonb) from jsonb_array_elements(public.site_contenu()->'formules') f)
          = not exists (select 1 from plateforme.formules where prix_mensuel_millimes is not null),
  'une formule sans prix fixé n''a pas de prix (rien d''inventé)');
select is(jsonb_array_length(public.site_contenu()->'metiers'), (select count(*)::int from plateforme.metiers), 'chaque métier, pour le formulaire');

-- Redevenue cliente : elle quitte le site d'elle-même.
reset role;
update plateforme.boutiques set demonstration = false where id = tests.id('A');
select is((select sur_le_site from plateforme.boutiques where id = tests.id('A')), false,
  'une démonstration redevenue cliente quitte le site');
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is((select sur_le_site from plateforme.boutiques where id = tests.id('A')), false,
  'redevenue démonstration, elle n''y revient pas seule : la console l''y remet');

-- ---------------------------------------------------------------------
-- « Je veux ma boutique » : la demande devient un prospect
-- ---------------------------------------------------------------------
select tests.anonyme();
select throws_ok($$ select public.site_demander('Chaussures Ben Salah', 'Nizar', '20 123 456', null, null, null, null, null, 'x') $$,
  '42501', null, 'un visiteur n''appelle pas la fonction : le serveur seul écrit');
reset role; select tests.service();
select throws_ok($$ select public.site_demander(' ', 'Nizar', '20 123 456', null, null, null, null, null, 'x') $$,
  '23514', null, 'sans nom de commerce : refusé');
select throws_ok($$ select public.site_demander('Chaussures Ben Salah', 'Nizar', '12', null, null, null, null, null, 'x') $$,
  '23514', null, 'un numéro illisible : refusé');
select throws_ok($$ select public.site_demander('Chaussures Ben Salah', 'Nizar', '20 123 456', 'pas-une-adresse', null, null, null, null, 'x') $$,
  '23514', null, 'une adresse e-mail illisible : refusée');
select is(public.site_demander('Chaussures  Ben Salah', 'Nizar', '20 123 456', ' Nizar@Exemple.TN ', 'mode', 'Sfax', 'Je vends des chaussures.', 'Maison Selma', 'x') ->> 'nouveau',
  'true', 'la demande devient un prospect');
reset role;
select results_eq($$ select nom, contact_nom, telephone, email, ville, metier, source, etape from plateforme.prospects where telephone = '+21620123456' $$,
  $$ values ('Chaussures Ben Salah'::text, 'Nizar'::text, '+21620123456'::text, 'nizar@exemple.tn'::text, 'Sfax'::text, 'mode'::text, 'site'::text, 'a_contacter'::text) $$,
  'noté proprement : le commerce, la personne, le numéro, l''e-mail, la ville, le métier, venu du site, à contacter');
select ok((select note like '%site de SkanEcom%' and note like '%Maison Selma%' and note like '%Je vends des chaussures.%'
             and prochaine_le = (now() at time zone 'Africa/Tunis')::date from plateforme.prospects where telephone = '+21620123456'),
  'la note dit d''où il vient, le modèle qui lui plaît, son message ; à rappeler aujourd''hui');

select tests.service();
select is(public.site_demander('Chaussures Ben Salah', null, '20123456', null, 'métier-inconnu', null, 'Et aussi des sacs.', null, 'x') ->> 'nouveau',
  'false', 'le même numéro qui redemande dans la journée : le même prospect');
reset role;
select ok((select count(*) = 1 and bool_and(note like '%Et aussi des sacs.%' and metier = 'mode') from plateforme.prospects where telephone = '+21620123456'),
  'un seul prospect, complété du second message (un métier inconnu ne change rien)');

select tests.service();
select public.site_demander('Essai ' || g, null, '2012345' || g, null, null, null, null, null, 'x') from generate_series(1, 3) g;
select throws_ok($$ select public.site_demander('Encore un', null, '20123459', null, null, null, null, null, 'x') $$,
  '23514', null, 'cinq demandes du même visiteur dans l''heure : la sixième attend');
select is(public.site_demander('Un autre visiteur', null, '20123450', null, null, null, null, null, 'y') ->> 'nouveau', 'true',
  'un autre visiteur, lui, passe');

select * from finish();
rollback;
