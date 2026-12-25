-- =====================================================================
-- 382 · Les horaires d'une période (…_horaires_d_une_periode) : écrits une
--       fois, montrés partout, repartis seuls ; et « ouvrir le colis »
--       (…_ouvrir_le_colis). Alpha, Mourad N095, clients N077 et N078.
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.regle(p_cle text, p_valeur text) returns void language sql security definer set search_path = '' as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, to_jsonb(p_valeur))
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function tests.jour(p_ecart integer) returns date language sql as $$ select (now() at time zone 'Africa/Tunis')::date + p_ecart $$;
create function tests.en_clair(p_jour date) returns text language sql as $$
  select case when extract(day from p_jour) = 1 then '1er' else extract(day from p_jour)::text end || ' '
      || (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from p_jour)::integer] $$;
create function tests.horaires(p_nom text) returns text language sql stable security definer set search_path = '' as $$
  select m ->> 'horaires' from jsonb_array_elements(private.magasins_ouverts(tests.id('A'))) m where m ->> 'nom' = p_nom $$;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
select tests.regle('retrait.adresse', 'Route de Tunis, km 3');
select tests.regle('retrait.ville', 'Sfax');
select tests.regle('retrait.horaires', 'De 7 h 30 à 18 h');
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Sans période : ce que la boutique a écrit.
select is(private.periode_horaires(tests.id('A')), null, 'aucune période d''office');
select is(private.retrait_propose(tests.id('A')) ->> 'horaires', 'De 7 h 30 à 18 h', 'le retrait dit ses horaires de tous les jours');

-- Ce qui se refuse.
select throws_ok($$ select tests.regle('contact.periode_du', '08/02/2027') $$, '23514', null, 'un jour mal écrit : refusé');
select throws_ok($$ select tests.regle('contact.periode_au', '2027-02-30') $$, '23514', null, 'un 30 février : refusé');
select throws_ok($$ select tests.regle('contact.periode_horaires', repeat('x', 161)) $$, '23514', null, 'un roman : refusé');

-- En cours : partout, avec son dernier jour.
select tests.regle('contact.periode_du', tests.jour(-3)::text);
select tests.regle('contact.periode_horaires', 'Ramadan : de 8 h à 15 h');
select is(private.periode_horaires(tests.id('A')), null, 'une période sans dernier jour ne compte pas');
select tests.regle('contact.periode_au', tests.jour(0)::text);
select is(private.retrait_propose(tests.id('A')) ->> 'horaires', 'Ramadan : de 8 h à 15 h, jusqu''au ' || tests.en_clair(tests.jour(0)), 'son dernier jour compris, elle remplace les horaires du retrait');
select is(private.magasin(tests.id('A')) ->> 'horaires', 'De 7 h 30 à 18 h', 'ce que la boutique a écrit ne bouge pas');
select ok(public.boutique_publique('essai-a') #>> '{configuration,reglages,contact.periode_horaires}' = 'Ramadan : de 8 h à 15 h', 'la vitrine la connaît (page Contact, pied de page)');
select tests.regle('contact.periode_au', tests.jour(-1)::text);
select is(private.retrait_propose(tests.id('A')) ->> 'horaires', 'De 7 h 30 à 18 h', 'le lendemain, les horaires de tous les jours reviennent seuls');
select tests.regle('contact.periode_du', tests.jour(1)::text);
select tests.regle('contact.periode_au', tests.jour(20)::text);
select is(private.retrait_propose(tests.id('A')) ->> 'horaires', 'De 7 h 30 à 18 h', 'avant son premier jour, rien ne change');
select is(private.periode_horaires(tests.id('A')) ->> 'au', tests.jour(20)::text, 'mais elle est connue, à venir');
select tests.regle('contact.periode_au', tests.jour(-5)::text);
select is(private.periode_horaires(tests.id('A')), null, 'un dernier jour avant le premier ne fait pas une période');

-- Deux magasins, deux horaires, une période.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.regle('contact.periode_du', tests.jour(-3)::text);
select tests.regle('contact.periode_au', tests.jour(10)::text);
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Sfax'), true, '{"adresse": "Route de Tunis", "ville": "Sfax", "horaires": "De 7 h 30 à 18 h", "garder": "aucun"}');
select lives_ok($$ select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Hached", "ville": "Gabès", "horaires": "De 8 h à 17 h 30", "horaires_periode": "De 9 h à 14 h"}') $$, 'Gabès a les siens pendant la période');
select throws_like($$ select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, jsonb_build_object('adresse', 'Avenue Hached', 'ville', 'Gabès', 'horaires_periode', repeat('x', 161))) $$, '%160 caractères%', 'trop longs : refusés, et dit');
select is((select x ->> 'horaires_periode' from jsonb_array_elements(public.gestion_lieux(tests.id('A')) -> 'lieux') x where x ->> 'nom' = 'Gabès'), 'De 9 h à 14 h', 'l''écran des lieux les relit');
select is(public.gestion_lieux(tests.id('A')) #>> '{periode,texte}', 'Ramadan : de 8 h à 15 h', 'et connaît la période de la boutique');
reset role;
select is(tests.horaires('Sfax'), 'Ramadan : de 8 h à 15 h, jusqu''au ' || tests.en_clair(tests.jour(10)), 'Sfax suit la boutique : plus deux horaires contraires');
select is(tests.horaires('Gabès'), 'De 9 h à 14 h, jusqu''au ' || tests.en_clair(tests.jour(10)), 'Gabès dit les siens');
-- Un écran ouvert avant ne connaît pas le champ : il ne l'efface pas.
select tests.connecte('proprio_a');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Hached", "ville": "Gabès", "horaires": "De 8 h à 17 h 30"}');
reset role;
select is((select horaires_periode from public.lieux_stock where id = tests.lieu('Gabès')), 'De 9 h à 14 h', 'un enregistrement sans ce champ n''y touche pas');

-- La commande garde les horaires de tous les jours, pas ceux d'une période qui finira.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create temp table cde on commit drop as select public.passer_commande(tests.id('A'), 'cle-382-periode-0001', jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
  '{"nom": "Amel Ben Salah", "telephone": "20123456", "accepte_conditions": true}'::jsonb, jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu('Gabès')), 189000) ->> 'numero' as numero;
select is((select c.magasin ->> 'horaires' from public.commandes c, cde where c.boutique_id = tests.id('A') and c.numero = cde.numero), 'De 8 h à 17 h 30', 'sa copie du magasin : ses horaires de tous les jours');
select matches((select private.magasin_de_commande(c) ->> 'horaires' from public.commandes c, cde where c.boutique_id = tests.id('A') and c.numero = cde.numero), '^De 9 h à 14 h, jusqu', 'le client lit ceux d''aujourd''hui');

-- La période suivante : ceux de Gabès étaient pour l'autre.
select tests.regle('contact.periode_du', tests.jour(-3)::text);
update public.lieux_stock set horaires_periode_jusquau = tests.jour(-200) where id = tests.lieu('Gabès');
select matches(tests.horaires('Gabès'), '^Ramadan', 'une nouvelle période : ses horaires d''une autre fois ne reviennent pas');

-- À minuit, la vitrine change.
select tests.regle('contact.periode_du', '2027-02-08');
select tests.regle('contact.periode_au', '2027-03-09');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(public.vitrines_du_jour('2027-02-07 23:30+00') ? 'essai-a', true, 'minuit et demi le 8 février : la période commence, la vitrine se renouvelle');
select is(public.vitrines_du_jour('2027-02-08 23:30+00') ? 'essai-a', false, 'le lendemain : rien à faire');
select is(public.vitrines_du_jour('2027-03-09 23:30+00') ? 'essai-a', true, 'le 10 mars : elle a fini la veille');

-- Ouvrir le colis avant de payer.
select is((select r.defaut #>> '{}' from plateforme.reglages_catalogue r where r.cle = 'livraison.ouvrir_colis'), 'non_precise', 'ouvrir le colis : non précisé d''office');
select tests.regle('livraison.ouvrir_colis', 'oui');
select is(public.boutique_publique('essai-a') #>> '{configuration,reglages,livraison.ouvrir_colis}', 'oui', 'la réponse de la boutique arrive à la vitrine');
select throws_ok($$ select tests.regle('livraison.ouvrir_colis', 'peut-être') $$, '23514', null, 'trois réponses, pas une autre');
select tests.anonyme();
select throws_ok($$ select private.periode_horaires(tests.id('A')) $$, '42501', null, 'un visiteur n''appelle pas les fonctions privées');

select * from finish();
rollback;
