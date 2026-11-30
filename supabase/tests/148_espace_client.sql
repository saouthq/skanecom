-- =====================================================================
-- 148 · L'espace client de la vitrine : mon profil, mon carnet d'adresses
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

-- Client A : sa fiche, son adresse (posée par le jeu d'essai).
select tests.connecte('client_a');
create temp table p as select public.mon_profil(tests.id('A')) as j;
grant select on p to authenticated;
select is((select j -> 'client' ->> 'nom' from p), 'Client A', 'mon profil : ma fiche dans la boutique');
select is((select jsonb_array_length(j -> 'adresses') from p), 1, 'mon carnet : mon adresse');

-- Mon nom et mon e-mail de contact.
select is(public.modifier_mon_profil(tests.id('A'), 'Amira Ben Salah', 'amira@exemple.tn') -> 'client' ->> 'nom', 'Amira Ben Salah',
  'mon nom se corrige');
select throws_ok(format($$ select public.modifier_mon_profil(%L, 'Amira', 'pas-une-adresse') $$, tests.id('A')),
  '23514', null, 'un e-mail illisible : refusé');

-- Une deuxième adresse, par défaut : l'ancienne ne l'est plus.
select is((select count(*)::int from jsonb_array_elements(public.enregistrer_mon_adresse(tests.id('A'), null,
  '{"nom_destinataire": "Amira Ben Salah", "telephone": "22 123 456", "ligne1": "12 avenue de Carthage", "ville": "La Marsa",
    "gouvernorat_code": "tunis", "code_postal": "2070", "par_defaut": true}'::jsonb) -> 'adresses') a where (a ->> 'par_defaut')::boolean), 1,
  'une seule adresse par défaut');
select is((select a ->> 'ligne1' from jsonb_array_elements(public.mon_profil(tests.id('A')) -> 'adresses') a where (a ->> 'par_defaut')::boolean),
  '12 avenue de Carthage', 'la nouvelle est celle par défaut (le tunnel la propose)');
select is((select a ->> 'telephone' from jsonb_array_elements(public.mon_profil(tests.id('A')) -> 'adresses') a where (a ->> 'par_defaut')::boolean),
  '+21622123456', 'le numéro est rangé au format international');

select throws_ok(format($$ select public.enregistrer_mon_adresse(%L, null, %L) $$, tests.id('A'),
  '{"nom_destinataire": "Amira", "telephone": "22123456", "ligne1": "12 avenue", "ville": "Tunis", "gouvernorat_code": "atlantide"}'),
  '23514', null, 'un gouvernorat inconnu : refusé');
select throws_ok(format($$ select public.enregistrer_mon_adresse(%L, null, %L) $$, tests.id('A'),
  '{"nom_destinataire": "Amira", "telephone": "123", "ligne1": "12 avenue", "ville": "Tunis", "gouvernorat_code": "tunis"}'),
  '23514', null, 'un numéro illisible : refusé');

-- Retirer celle par défaut : la plus récente qui reste prend sa place.
select is((select jsonb_array_length(public.supprimer_mon_adresse(tests.id('A'),
  (select (a ->> 'id')::uuid from jsonb_array_elements(public.mon_profil(tests.id('A')) -> 'adresses') a where (a ->> 'par_defaut')::boolean)) -> 'adresses')), 1,
  'l''adresse par défaut retirée');
select ok((select (a ->> 'par_defaut')::boolean from jsonb_array_elements(public.mon_profil(tests.id('A')) -> 'adresses') a), 'celle qui reste devient celle par défaut');

-- Une autre cliente ne touche pas au carnet de A.
reset role; select tests.connecte('client_ab');
select throws_ok(format($$ select public.supprimer_mon_adresse(%L, %L) $$, tests.id('A'),
  (select a.id from public.adresses a where a.client_id = tests.id('fiche_client_a') limit 1)),
  'P0002', null, 'l''adresse d''une autre : introuvable');

-- Une personne connectée sans fiche dans la boutique : sa première adresse la crée, à ce numéro.
reset role; select tests.connecte('inconnu');
select is((public.enregistrer_mon_adresse(tests.id('A'), null,
  '{"nom_destinataire": "Nouvelle Cliente", "telephone": "98 765 432", "ligne1": "5 rue de Marseille", "ville": "Tunis", "gouvernorat_code": "tunis"}'::jsonb)
  -> 'client' ->> 'telephone'), '+21698765432', 'sans fiche : la première adresse en ouvre une, à ce numéro');

-- Un visiteur n'a pas de profil.
reset role; select tests.anonyme();
select throws_ok(format($$ select public.mon_profil(%L) $$, tests.id('A')), '42501', null, 'sans compte : refusé');

select * from finish();
rollback;
